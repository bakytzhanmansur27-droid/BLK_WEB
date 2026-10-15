import type { SupabaseClient } from "@supabase/supabase-js";

/** Кабинет каждой роли — куда ведём после входа и с /login, если уже вошли. */
export const ROLE_HOME = {
  admin: "/",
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
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", uid)
    .maybeSingle();
  const role = profile?.role as AccountRole | undefined;
  if (role === "developer") return DEVELOPER_HOME;
  return roleHome(role ?? "student", phone);
}

/** Управляющие и пробельные символы и «\»: URL вырезает таб/LF/CR («/\t/evil.com» → «//evil.com»). */
const UNSAFE_PATH_CHARS = /[\x00-\x20\x7f\\]/;
/** Условный origin для проверки: после разбора путь должен остаться на нём. */
const PROBE_ORIGIN = "https://blk.invalid";

/**
 * Путь этого сайта: начинается с одного «/», без управляющих символов,
 * пробелов и «\», и после разбора URL остаётся на том же origin. Иначе null.
 */
export function sameOriginPath(
  path: string | null | undefined,
): string | null {
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  if (UNSAFE_PATH_CHARS.test(path)) return null;
  try {
    // То же после раскодирования: «/%09/evil.com», «/%5cevil.com», «/%2f/evil.com»
    // увели бы с сайта код, который раскодирует путь ещё раз (пробел — можно)
    const decoded = decodeURIComponent(path);
    if (/[\x00-\x1f\x7f\\]/.test(decoded) || decoded.startsWith("//")) return null;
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
