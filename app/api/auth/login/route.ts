import { createHmac } from "node:crypto";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { after, NextResponse } from "next/server";
import { recordLogin } from "@/lib/auth/login-events-server";
import { noteLogin } from "@/lib/telegram-notify/alerts";
import type { LoginErrorCode, LoginResponse } from "@/lib/auth/login";
import {
  bodyCaptchaToken,
  CAPTCHA_ERROR,
  CAPTCHA_SETUP_ERROR,
  CAPTCHA_SETUP_LOG,
  captchaNotConfigured,
  isCaptchaFailure,
} from "@/lib/auth/turnstile";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured, requireSupabaseEnv } from "@/lib/supabase/env";
import { logError } from "@/lib/supabase/errors";
import { sameSite } from "@/lib/supabase/route-auth";
import {
  PERF_HEADER,
  stepTimer,
  type StepTimer,
} from "@/lib/perf/server-timing";
import { tr } from "@/lib/i18n";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_PICK_COOKIE,
  readLocale,
} from "@/lib/i18n/config";
import { enterRequestLocale, requestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const fail = (
  status: number,
  error: string,
  code: LoginErrorCode,
  retryAfter?: number,
) =>
  NextResponse.json<LoginResponse>(
    { error, code, retryAfter },
    {
      status,
      headers: retryAfter ? { "Retry-After": String(retryAfter) } : undefined,
    },
  );

/** Одинаковый ответ на «нет такого email» и «неверный пароль». */
const INVALID = () => tr("common.route.nevernyy_email_ili_parol");

/** Адрес клиента: на Vercel первый в x-forwarded-for ставит платформа. */
function clientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/** Ключ лимита: HMAC секретным ключом — сырые IP и email в базе не лежат. */
function throttleKey(secret: string, value: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

const minutes = (sec: number) => Math.max(1, Math.ceil(sec / 60));

/**
 * POST { email, password, captchaToken? } — вход по паролю с лимитом попыток на сервере
 * (login_throttle_*, миграция 20261031120000_mfa_auth): неудачи по паре
 * «IP + email» — 5 за 15 мин, по IP — 30 за 15 мин. Ответ не раскрывает,
 * есть ли такой email. Дальше браузер ставит сессию сам; если аккаунту
 * нужна 2FA — /auth/mfa (сессия пока aal1, база ему закрыта).
 * Секретный ключ — только для закрытых таблиц лимита и журнала входов.
 * captchaToken (Cloudflare Turnstile, lib/auth/turnstile.ts) уходит в
 * signInWithPassword как есть — проверяет его Supabase, если CAPTCHA включена
 * в Attack Protection; иначе он игнорируется.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const timer = stepTimer();
  const response = await login(request, timer);
  // Только по запросу панели #perf (форма входа с #perf в адресе)
  if (request.headers.get(PERF_HEADER) === "1")
    response.headers.set("Server-Timing", timer.header());
  return response;
}

async function login(request: Request, timer: StepTimer) {
  if (!sameSite(request))
    return fail(403, tr("common.route.zapros_s_chuzhogo_sayta_otklonen"), "invalid");
  if (!isSupabaseConfigured)
    return fail(503, tr("common.route.vhod_nedostupen_supabase_ne_nastroen"), "unavailable");

  const body = (await timer.step("parse", () =>
    request.json().catch(() => null),
  )) as {
    email?: unknown;
    password?: unknown;
    captchaToken?: unknown;
  } | null;
  if (
    typeof body?.email !== "string" ||
    typeof body.password !== "string" ||
    !body.email.trim() ||
    !body.password ||
    body.email.length > 320 ||
    body.password.length > 1000
  )
    return fail(400, INVALID(), "invalid");
  const email = body.email.trim().toLowerCase();

  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) {
    logError(
      "auth/login",
      "SUPABASE_SECRET_KEY не задан — вход без лимита попыток",
    );
    return fail(503, tr("common.route.vhod_vremenno_nedostupen"), "unavailable");
  }
  const admin = createAdminClient();
  const ip = clientIp(request);
  const keys = {
    p_ip: throttleKey(secret, `ip:${ip}`),
    p_pair: throttleKey(secret, `pair:${ip}|${email}`),
  };

  const record = (success: boolean) =>
    admin
      .rpc("login_throttle_record", { ...keys, p_success: success })
      .then(({ error }) => {
        if (error) logError("auth/login: record", error);
      });

  const { url, key } = requireSupabaseEnv();
  const auth = createSupabaseClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const captchaToken = bodyCaptchaToken(body.captchaToken);

  // Лимит — первым: пока он исчерпан, пароль в Auth не проверяется вовсе
  // (ни ответом, ни временем нельзя выяснить, верен ли он).
  const { data: wait, error: checkError } = await timer.step("throttle", () =>
    admin.rpc("login_throttle_check", keys),
  );
  if (checkError) logError("auth/login: throttle", checkError);
  else if (typeof wait === "number" && wait > 0) {
    // Попытка, остановленная лимитом, — тоже неудача для дежурного
    noteLogin(false);
    return fail(
      429,
      tr("common.route.slishkom_mnogo_popytok_vhoda_poprobuyte", { minutes: minutes(wait) }),
      "rate_limited",
      wait,
    );
  }

  // Дальше два независимых шага — одновременно (раньше шли подряд, каждый —
  // круг до базы):
  //  1. вход в Supabase Auth (пароль, CAPTCHA);
  //  2. роль и учреждение по email — секретным ключом, без check_request и
  //     RLS (под сессией пользователя это три подзапроса на каждый вызов).
  //     Ответ используется только после верного пароля и только если id
  //     профиля совпал с id вошедшего.
  const signIn = timer.step("auth", () =>
    auth.auth.signInWithPassword({
      email,
      password: body.password as string,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    }),
  );
  const profileByEmail = timer.step("role", () =>
    Promise.resolve(
      admin
        .from("profiles")
        .select("id, role, institution_id")
        .eq("email", email)
        .limit(2),
    ).then(({ data: rows }) => rows ?? []),
  );
  // Не дождавшийся результата запрос не должен падать необработанным
  profileByEmail.catch(() => undefined);
  // Отдельно: до миграции колонки locale роль должна читаться как раньше
  const savedLocale = Promise.resolve(
    admin.from("profiles").select("locale").eq("email", email).limit(2),
  ).then(({ data: rows }) => (rows?.length === 1 ? rows[0].locale : null));
  savedLocale.catch(() => undefined);

  const { data, error } = await signIn;

  if (error || !data.session) {
    // CAPTCHA проверяется до пароля — неудачей входа не считается
    if (isCaptchaFailure(error)) {
      if (captchaNotConfigured()) {
        logError("auth/login", CAPTCHA_SETUP_LOG());
        return fail(503, CAPTCHA_SETUP_ERROR(), "unavailable");
      }
      return fail(400, CAPTCHA_ERROR(), "captcha_failed");
    }
    // Supabase Auth отвечает так только при верном пароле — email не раскрыт
    if (error?.code === "email_not_confirmed")
      return fail(
        400,
        tr("common.route.email_ne_podtverzhden_proverte_pochtu"),
        "email_not_confirmed",
      );
    if (error?.status === 429 || error?.code === "over_request_rate_limit")
      return fail(
        429,
        tr("common.route.slishkom_mnogo_popytok_vhoda_poprobuyte_2"),
        "rate_limited",
        60,
      );
    if (error && error.status && error.status >= 500) {
      logError("auth/login", { code: error.code, status: error.status });
      return fail(
        503,
        tr("common.route.vhod_vremenno_nedostupen_poprobuyte_pozz"),
        "unavailable",
      );
    }
    // Отметка неудачи — после ответа: счётчик обновится за миллисекунды, а
    // ответ не ждёт круга до базы
    after(async () => {
      await record(false);
    });
    noteLogin(false);
    return fail(400, INVALID(), "invalid_credentials");
  }

  const profiles = await profileByEmail;
  // Ровно один профиль с этим email и тот же id, что у вошедшего; иначе роль
  // неизвестна (null) — браузер возьмёт её из профиля сам
  const profile =
    profiles.length === 1 && profiles[0].id === data.user.id
      ? (profiles[0] as {
          role: "admin" | "teacher" | "student" | "developer";
          institution_id: string | null;
        })
      : null;

  // Удача (сброс счётчика) и журнал входов админа учреждения (время и
  // устройство, без IP) — после ответа: вход их не ждёт
  const userAgent = request.headers.get("user-agent");
  const saved = await savedLocale.catch(() => null);
  const chosen = requestLocale(request);
  // Выбор на экране входа у того, кто ещё не выбирал, переносится в профиль;
  // кука без отметки — от прошлого пользователя устройства, главнее профиль
  const picked = /(?:^|;\s*)blk_locale_pick=1/.test(
    request.headers.get("cookie") ?? "",
  );
  const keepChosen =
    picked && saved === DEFAULT_LOCALE && chosen !== DEFAULT_LOCALE;
  const locale = keepChosen ? chosen : readLocale(saved ?? chosen);
  noteLogin(true);
  after(async () => {
    await Promise.all([
      record(true),
      recordLogin(admin, data.user.id, userAgent, profile?.institution_id),
      keepChosen
        ? admin.from("profiles").update({ locale }).eq("id", data.user.id)
        : null,
    ]);
  });
  const response = NextResponse.json<LoginResponse>({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    role: profile?.role ?? null,
    locale,
  });
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax",
  });
  response.cookies.delete(LOCALE_PICK_COOKIE);
  return response;
}
