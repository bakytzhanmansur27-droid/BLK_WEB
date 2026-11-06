import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, requireSupabaseEnv } from "./env";
import { ATTEND_CLAIM_COOKIE } from "@/lib/data/attendance";
import {
  isDevPath,
  MAINTENANCE_PATH,
  MAINTENANCE_TITLE,
  maintenanceOpen,
  MFA_PATH,
  SUSPENDED_PATH,
  SUSPENDED_TITLE,
} from "@/lib/dev/maintenance";
import type { AppStatus } from "@/lib/dev/types";
import {
  accountHome,
  accountRole,
  DEVELOPER_HOME,
  isLandingPath,
  isPhoneUserAgent,
  loginHref,
  safeNext,
  sectionRole,
  type AccountRole,
} from "./home";

/**
 * Обновляет сессию Supabase на каждом запросе (вызывается из proxy.ts).
 * Лендинг («/», «/kk», «/en») открыт всем, вошедшего уводит в его кабинет.
 * Вошедший пользователь на /login уходит в свой кабинет (или на ?next=).
 * Невошедший на странице раздела (sectionRole: админка, кабинеты, /m/*, /dev)
 * — сразу на вход с возвратом, без рендера оболочки; вошедший в чужой раздел
 * — в свой кабинет по роли из profiles. На клиенте то же делает RoleGate
 * (сессия кончилась в открытой вкладке), данные закрывает RLS.
 *
 * Режим обслуживания (app_status()): вошедшим, кроме разработчика, вместо
 * страницы — /maintenance (адрес не меняется), /api/* — 503. Вход остаётся
 * открытым, чтобы разработчик мог войти. /dev — только разработчику.
 * Учреждение приостановлено (institutions.status) — так же /suspended и 403.
 */
export async function updateSession(
  request: NextRequest,
  /** Заголовки для рендера страницы (nonce и CSP из proxy.ts) */
  extraHeaders: Record<string, string> = {},
) {
  /** Запрос к странице: текущие куки (их меняет setAll) + extraHeaders */
  const forward = () => {
    const headers = new Headers(request.headers);
    for (const [name, value] of Object.entries(extraHeaders))
      headers.set(name, value);
    return { request: { headers } };
  };
  if (!isSupabaseConfigured) return NextResponse.next(forward());

  const { url, key } = requireSupabaseEnv();
  let response = NextResponse.next(forward());
  /** Supabase сам обновил токены в этом запросе (куки уже в ответе) */
  let refreshed = false;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        refreshed = true;
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next(forward());
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([header, value]) =>
          response.headers.set(header, value),
        );
      },
    },
  });

  // Между созданием клиента и getClaims() ничего не выполнять —
  // иначе пользователей может случайно разлогинивать (рекомендация Supabase).
  const { data } = await supabase.auth.getClaims();
  const { pathname, search, searchParams } = request.nextUrl;

  // Ссылка из QR посещаемости без входа — на вход и потом обратно.
  // Токен в QR живёт секунды, а вход дольше: пока студент не вошёл, меняем
  // свежий токен на одноразовый пропуск (3 мин, attendance_claim_ttl) в httpOnly-куке браузера.
  if (pathname === "/m/attend" && !data?.claims.sub) {
    const redirect = withCookies(
      NextResponse.redirect(new URL(loginHref(pathname + search), request.url)),
    );
    const token = searchParams.get("t");
    if (token) {
      const { data: claim } = await supabase.rpc("claim_attendance_token", {
        p_token: token,
      });
      if (typeof claim === "string")
        redirect.cookies.set(ATTEND_CLAIM_COOKIE, claim, {
          httpOnly: true,
          sameSite: "lax",
          secure: request.nextUrl.protocol === "https:",
          path: "/m/attend",
          maxAge: 180,
        });
    }
    return redirect;
  }

  const uid = data?.claims.sub;
  const phone = isPhoneUserAgent(request.headers.get("user-agent"));
  const section = sectionRole(pathname);
  /** app_status() вошедшего (null — не вошёл или база не ответила) */
  let status: AppStatus | null = null;
  if (uid) {
    status = await appStatus(supabase, uid, data?.claims.aal);
    if (
      status?.maintenance &&
      !status.developer &&
      !maintenanceOpen(pathname)
    ) {
      if (pathname.startsWith("/api/"))
        return withCookies(
          NextResponse.json(
            { error: MAINTENANCE_TITLE, code: "maintenance" },
            { status: 503, headers: { "Retry-After": "300" } },
          ),
        );
      return withCookies(
        NextResponse.rewrite(new URL(MAINTENANCE_PATH, request.url), forward()),
      );
    }
    if (status?.suspended && !maintenanceOpen(pathname)) {
      if (pathname.startsWith("/api/"))
        return withCookies(
          NextResponse.json(
            { error: SUSPENDED_TITLE, code: "suspended" },
            { status: 403 },
          ),
        );
      return withCookies(
        NextResponse.rewrite(new URL(SUSPENDED_PATH, request.url), forward()),
      );
    }
    // 2FA: аккаунту нужен код, а сессия без него (aal1) — сначала /auth/mfa
    // (база такой сессии и так отвечает только app_status)
    if (
      status &&
      !status.mfa_ok &&
      !maintenanceOpen(pathname) &&
      pathname !== "/login"
    ) {
      if (pathname.startsWith("/api/"))
        return withCookies(
          NextResponse.json(
            {
              error: "Подтвердите вход кодом двухфакторной аутентификации",
              code: "mfa_required",
            },
            { status: 401 },
          ),
        );
      const target = new URL(MFA_PATH, request.url);
      target.searchParams.set("next", pathname + search);
      return withCookies(NextResponse.redirect(target));
    }
    // Разработчик вне учреждения: кабинеты и админка ему не нужны
    if (
      status?.developer &&
      !isDevPath(pathname) &&
      !maintenanceOpen(pathname) &&
      !pathname.startsWith("/api/")
    )
      return withCookies(
        NextResponse.redirect(new URL(DEVELOPER_HOME, request.url)),
      );
    if (isDevPath(pathname) && !status?.developer) {
      if (pathname.startsWith("/api/"))
        return withCookies(
          NextResponse.json({ error: "Нет доступа" }, { status: 403 }),
        );
      const role = await cachedRole(supabase, uid);
      return withCookies(
        NextResponse.redirect(
          new URL(accountHome(role ?? "student", phone), request.url),
        ),
      );
    }
    // Лендинг вошедшему не нужен — сразу в свой кабинет (роль не прочиталась —
    // остаётся лендинг, там есть «Войти»)
    if (isLandingPath(pathname) && status?.mfa_ok) {
      const role = await cachedRole(supabase, uid);
      if (role)
        return withCookies(
          NextResponse.redirect(new URL(accountHome(role, phone), request.url)),
        );
    }
    // Чужой раздел (студент открыл админку по ссылке и т. п.) — в свой кабинет.
    // Роль не прочиталась — пропускаем: RoleGate покажет ошибку или «Нет доступа»
    if (section && status?.mfa_ok) {
      const role = await cachedRole(supabase, uid);
      if (role && role !== section)
        return withCookies(
          NextResponse.redirect(new URL(accountHome(role, phone), request.url)),
        );
    }
  } else if (
    !pathname.startsWith("/api/") &&
    (isDevPath(pathname) || section)
  ) {
    // Без входа — сразу на /login: оболочку раздела (сайдбар админки) не рендерим
    return withCookies(
      NextResponse.redirect(new URL(loginHref(pathname + search), request.url)),
    );
  }

  // Вошёл паролем, но без кода 2FA — на /auth/mfa (кабинет по роли база
  // такой сессии не отдаст)
  if (pathname === "/login" && status && !status.mfa_ok) {
    const target = new URL(MFA_PATH, request.url);
    const next = safeNext(searchParams.get("next"));
    if (next) target.searchParams.set("next", next);
    return withCookies(NextResponse.redirect(target));
  }

  if (pathname === "/login" && uid) {
    const role = await cachedRole(supabase, uid);
    const target =
      safeNext(searchParams.get("next")) ??
      accountHome(role ?? "student", phone);
    return withCookies(NextResponse.redirect(new URL(target, request.url)));
  }

  if (data?.claims.sub && !refreshed)
    renewSessionCookies(request, response, data.claims.exp);

  // Возвращать именно этот response: в нём обновлённые куки сессии.
  return response;

  /** Обновлённые куки сессии переносим в ответ-редирект. */
  function withCookies(redirect: NextResponse) {
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }
}

/** app_status() вошедшего — на STATUS_TTL_MS в памяти инстанса (proxy идёт на каждый запрос). */
const STATUS_TTL_MS = 15_000;
const STATUS_CACHE_MAX = 2_000;
const statusCache = new Map<string, { at: number; status: AppStatus | null }>();

async function appStatus(
  supabase: SupabaseClient,
  uid: string,
  /** aal сессии: после ввода кода 2FA статус другой (mfa_ok) */
  aal: unknown,
): Promise<AppStatus | null> {
  const now = Date.now();
  const cacheKey = `${uid}:${String(aal ?? "")}`;
  const hit = statusCache.get(cacheKey);
  if (hit && now - hit.at < STATUS_TTL_MS) return hit.status;
  const { data, error } = await supabase.rpc("app_status");
  // Нет ответа базы — не блокируем: RoleGate покажет ошибку загрузки
  const status = error ? null : (data as AppStatus | null);
  if (statusCache.size >= STATUS_CACHE_MAX) statusCache.clear();
  statusCache.set(cacheKey, { at: now, status });
  return status;
}

/** Роль из profiles — тоже на STATUS_TTL_MS (меняется редко). */
const roleCache = new Map<string, { at: number; role: AccountRole }>();

async function cachedRole(
  supabase: SupabaseClient,
  uid: string,
): Promise<AccountRole | null> {
  const now = Date.now();
  const hit = roleCache.get(uid);
  if (hit && now - hit.at < STATUS_TTL_MS) return hit.role;
  const role = await accountRole(supabase, uid);
  if (roleCache.size >= STATUS_CACHE_MAX) roleCache.clear();
  // Сбой не кешируем — следующий запрос спросит снова
  if (role) roleCache.set(uid, { at: now, role });
  return role;
}

/** Куки сессии @supabase/ssr: sb-<проект>-auth-token и его части .0, .1… */
const AUTH_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;
/** Отметка «куки уже переписаны сервером сегодня» */
const RENEWED_COOKIE = "blk_auth_renewed";
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

/**
 * Чтобы студент не вылетал из аккаунта (особенно PWA на iPhone): браузерный
 * клиент Supabase пишет куки сессии из JS, а Safari (ITP) живёт такие куки
 * не дольше 7 дней. Раз в сутки при открытии страницы переписываем те же
 * значения из ответа сервера — у таких кук срок полный (400 дней).
 * Только пока access-токен свежий (> 10 мин): тогда клиент его не обновляет
 * параллельно, и мы не вернём старый refresh-токен поверх нового.
 */
function renewSessionCookies(
  request: NextRequest,
  response: NextResponse,
  exp: number | undefined,
) {
  if (request.cookies.has(RENEWED_COOKIE)) return;
  const dest = request.headers.get("sec-fetch-dest");
  if (request.method !== "GET" || (dest && dest !== "document")) return;
  if (!exp || exp * 1000 - Date.now() < 10 * 60_000) return;
  const secure = request.nextUrl.protocol === "https:";
  const auth = request.cookies.getAll().filter((c) => AUTH_COOKIE.test(c.name));
  if (auth.length === 0) return;
  for (const { name, value } of auth)
    response.cookies.set(name, value, {
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      secure,
      maxAge: COOKIE_MAX_AGE,
    });
  response.cookies.set(RENEWED_COOKIE, "1", {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure,
    maxAge: 24 * 60 * 60,
  });
}
