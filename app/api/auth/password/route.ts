import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { passwordError } from "@/lib/auth/password";
import {
  bodyCaptchaToken,
  CAPTCHA_ERROR,
  CAPTCHA_SETUP_ERROR,
  CAPTCHA_SETUP_LOG,
  captchaNotConfigured,
  isCaptchaFailure,
} from "@/lib/auth/turnstile";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSupabaseEnv } from "@/lib/supabase/env";
import { logError } from "@/lib/supabase/errors";
import { requireSession } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/**
 * POST { currentPassword, password, captchaToken? } — смена пароля вошедшего (настройки и
 * первый вход по временному паролю). Текущий пароль проверяется отдельным
 * входом (сессия браузера не меняется), новый — по passwordError() (не короче
 * 8 символов, не равен email) и не равен текущему; меняет его Supabase Auth
 * под сессией пользователя. Только после этого сервер (секретный ключ)
 * снимает profiles.must_change_password — клиентского RPC для этого нет.
 * Проверочный вход — тоже signInWithPassword, поэтому при включённой CAPTCHA
 * ему нужен токен Turnstile (captchaToken из тела, проверяет Supabase).
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireSession(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    currentPassword?: unknown;
    password?: unknown;
    captchaToken?: unknown;
  } | null;
  if (
    typeof body?.currentPassword !== "string" ||
    typeof body.password !== "string" ||
    !body.currentPassword ||
    body.currentPassword.length > 1000 ||
    body.password.length > 1000
  )
    return fail(400, tr("common.route.ukazhite_tekuschiy_i_novyy_parol"));
  const { currentPassword, password } = body;

  const invalid = passwordError(password, auth.email);
  if (invalid) return fail(400, invalid);
  if (password === currentPassword)
    return fail(400, tr("common.route.novyy_parol_dolzhen_otlichatsya_ot"));

  // Проверка текущего пароля — отдельным клиентом без сохранения сессии
  const { url, key } = requireSupabaseEnv();
  const probe = createSupabaseClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const captchaToken = bodyCaptchaToken(body.captchaToken);
  const check = await probe.auth.signInWithPassword({
    email: auth.email,
    password: currentPassword,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });
  if (isCaptchaFailure(check.error)) {
    if (captchaNotConfigured()) {
      logError("auth/password", CAPTCHA_SETUP_LOG());
      return fail(503, CAPTCHA_SETUP_ERROR());
    }
    return fail(400, CAPTCHA_ERROR());
  }
  if (check.error?.status === 429)
    return fail(429, tr("common.route.slishkom_mnogo_popytok_poprobuyte_pozzhe"));
  if (check.error || !check.data.session)
    return fail(400, tr("common.route.tekuschiy_parol_nevernyy"));
  // Проверочная сессия больше не нужна
  await probe.auth.signOut({ scope: "local" }).catch(() => undefined);

  const { error } = await auth.supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "weak_password")
      return fail(
        400,
        tr("common.route.slishkom_prostoy_parol_dobavte_cifry"),
      );
    if (error.code === "same_password")
      return fail(400, tr("common.route.novyy_parol_dolzhen_otlichatsya_ot"));
    if (error.code === "insufficient_aal")
      return fail(401, tr("common.route.podtverdite_vhod_kodom_dvuhfaktornoy_aut"));
    logError("auth/password", { code: error.code, status: error.status });
    return fail(502, tr("common.route.parol_ne_izmenen_poprobuyte_esche"));
  }

  // Временный пароль сменён по-настоящему — снимаем отметку
  const { error: flagError } = await createAdminClient()
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", auth.userId)
    .eq("must_change_password", true);
  if (flagError) {
    logError("auth/password: flag", flagError);
    return fail(
      502,
      tr("common.route.parol_sohranen_no_ne_udalos"),
    );
  }
  return NextResponse.json({ ok: true });
}
