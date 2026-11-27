import type { SupabaseClient } from "@supabase/supabase-js";

/** Кабинет каждой роли — куда ведём после входа и с /login, если уже вошли. */
export const ROLE_HOME = {
  admin: "/admin",
  teacher: "/teacher",
  student: "/student",
} as const;

/** Роли учреждения (кабинеты). */
export type Role = keyof typeof ROLE_HOME;

/**
 * Разработчик платформы — роль вне учреждения (profiles.role = developer,
 * миграция 20261023120100_developer_role_apply): только панель /dev.
 */
export type AccountRole = Role | "developer";
export const DEVELOPER_HOME = "/dev";

/** Мобильные кабинеты — для входа с телефона. */
export const STUDENT_MOBILE_HOME = "/m/student";
export const TEACHER_MOBILE_HOME = "/m/teacher";

const MOBILE_HOME: Partial<Record<Role, string>> = {
  student: STUDENT_MOBILE_HOME,
  teacher: TEACHER_MOBILE_HOME,
};

/**
 * Телефон по User-Agent: iPhone, Android-телефоны (у планшетов Android нет
 * «Mobile»), прочие мобильные браузеры. Планшеты и компьютеры — нет.
 */
export function isPhoneUserAgent(ua: string | null | undefined) {
  const s = ua ?? "";
  return (
    /iPhone|iPod|Windows Phone|\bMobile\b/i.test(s) && !/iPad|Tablet/i.test(s)
  );
}

/** Кабинет роли; студенту и преподавателю с телефона — мобильная версия. */
export function roleHome(role: Role, phone: boolean) {
  return (phone && MOBILE_HOME[role]) || ROLE_HOME[role];
}

/** Кабинет аккаунта: разработчику — /dev, остальным — roleHome. */
export function accountHome(role: AccountRole, phone: boolean) {
  return role === "developer" ? DEVELOPER_HOME : roleHome(role, phone);
}

/** Обзор админки: «/» — публичный лендинг (components/landing). */
export const ADMIN_HOME = ROLE_HOME.admin;

/**
 * Лендинг (ru — «/», kk — «/kk», en — «/en»): публичный, вошедшего proxy
 * уводит в его кабинет. Индексируются только эти страницы (robots,
 * X-Robots-Tag). Язык лендинга — его адрес.
 */
export const LANDING_PATHS = ["/", "/kk", "/en"] as const;
export const isLandingPath = (pathname: string) =>
  (LANDING_PATHS as readonly string[]).includes(pathname);
export const landingLang = (pathname: string) =>
  pathname === "/kk" ? "kk" : pathname === "/en" ? "en" : "ru";

/** Заголовок запроса с языком страницы (proxy.ts → <html lang> в app/layout.tsx). */
export const LANG_HEADER = "x-blk-lang";
/** Заголовок запроса с адресом страницы: какой словарь нужен (app/layout.tsx). */
export const PATH_HEADER = "x-blk-path";

/** Индексируемые адреса: лендинг и файлы для роботов. */
export const isIndexablePath = (pathname: string) =>
  isLandingPath(pathname) ||
  pathname === "/robots.txt" ||
  pathname === "/sitemap.xml";

/** Разделы админки (группа app/(dashboard)). */
export const ADMIN_SECTIONS = [
  ADMIN_HOME,
  "/analytics",
  "/students",
  "/teachers",
  "/specialties",
  "/groups",
  "/rooms",
  "/curriculum",
  "/schedule",
  "/exams",
  "/notifications",
  "/certificates",
  "/payments",
  "/institution",
  "/settings",
];

/** Путь — сам раздел или страница внутри него. */
const within = (pathname: string, section: string) =>
  pathname === section || pathname.startsWith(`${section}/`);

/**
 * Чей это раздел: страница, которую без входа не показываем, а вошедшего
 * с другой ролью уводим в свой кабинет (proxy, RoleGate). null — общая
 * страница (вход, /auth/*, заглушки, API, манифесты) или /dev (своя проверка).
 */
export function sectionRole(pathname: string): Role | null {
  if (pathname.endsWith(".webmanifest")) return null;
  if (ADMIN_SECTIONS.some((s) => within(pathname, s))) return "admin";
  if (within(pathname, "/teacher") || within(pathname, TEACHER_MOBILE_HOME))
    return "teacher";
  if (
    within(pathname, "/student") ||
    within(pathname, STUDENT_MOBILE_HOME) ||
    pathname === "/m/attend"
  )
    return "student";
  return null;
}

/**
 * Кабинет вошедшего пользователя по роли из profiles; null — сессии нет.
 * Работает и с серверным (proxy), и с браузерным клиентом. phone — вход с
 * телефона (студент и преподаватель попадут в /m/*).
 */
export async function signedInHome(
  supabase: SupabaseClient,
  phone = false,
): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims.sub;
  if (!uid) return null;
  return accountHome((await accountRole(supabase, uid)) ?? "student", phone);
}

/** Роль аккаунта из profiles; null — профиль не прочитался (нет сессии, сбой, 2FA). */
export async function accountRole(
  supabase: SupabaseClient,
  uid: string,
): Promise<AccountRole | null> {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", uid)
    .maybeSingle();
  if (error) return null;
  return (profile?.role as AccountRole | undefined) ?? null;
}

/** Управляющие и пробельные символы и «\»: URL вырезает таб/LF/CR («/\t/evil.com» → «//evil.com»). */
const UNSAFE_PATH_CHARS = /[\x00-\x20\x7f\\]/;
/** Условный origin для проверки: после разбора путь должен остаться на нём. */
const PROBE_ORIGIN = "https://blk.invalid";

/**
 * Путь этого сайта: начинается с одного «/», без управляющих символов,
 * пробелов и «\», и после разбора URL остаётся на том же origin. Иначе null.
 */
export function sameOriginPath(path: string | null | undefined): string | null {
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  if (UNSAFE_PATH_CHARS.test(path)) return null;
  try {
    // То же после раскодирования: «/%09/evil.com», «/%5cevil.com», «/%2f/evil.com»
    // увели бы с сайта код, который раскодирует путь ещё раз (пробел — можно)
    const decoded = decodeURIComponent(path);
    if (/[\x00-\x1f\x7f\\]/.test(decoded) || decoded.startsWith("//"))
      return null;
    if (new URL(path, PROBE_ORIGIN).origin !== PROBE_ORIGIN) return null;
  } catch {
    return null;
  }
  return path;
}

/**
 * Куда вернуть после входа (?next=…): только путь этого сайта, не /login.
 * null — параметра нет или он подозрительный (чужой адрес).
 */
export function safeNext(next: string | null | undefined): string | null {
  const path = sameOriginPath(next);
  if (!path || /^\/login(?:[/?#]|$)/i.test(path)) return null;
  return path;
}

/** Ссылка на вход с возвратом на текущую страницу. */
export function loginHref(returnTo: string) {
  return `/login?next=${encodeURIComponent(returnTo)}`;
}
