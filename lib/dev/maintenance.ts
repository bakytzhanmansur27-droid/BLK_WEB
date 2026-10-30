/** Режим обслуживания (app_settings.maintenance) — общие для proxy и клиента правила. */

export const MAINTENANCE_PATH = "/maintenance";
export const MAINTENANCE_TITLE = "Идут технические работы";

/** Учреждение приостановлено (institutions.status = suspended) — вход его пользователей закрыт. */
export const SUSPENDED_PATH = "/suspended";
export const SUSPENDED_TITLE = "Доступ приостановлен";

/** Временный пароль от «Создать админа» (profiles.must_change_password). */
export const CHANGE_PASSWORD_PATH = "/auth/change-password";

/** Вход кодом 2FA и её настройка (сессия aal1 — база закрыта, кроме app_status). */
export const MFA_PATH = "/auth/mfa";

/** Проверка подлинности справки — публичная, работает и при техработах (секретным ключом). */
export const isVerifyPath = (pathname: string) =>
  pathname === "/verify" ||
  pathname.startsWith("/verify/") ||
  pathname === "/api/verify";

/**
 * Открыто вошедшим и в режиме обслуживания: заглушки, вход, 2FA, приглашения,
 * отправитель push, проверка справки.
 */
export function maintenanceOpen(pathname: string) {
  return (
    pathname === MAINTENANCE_PATH ||
    pathname === SUSPENDED_PATH ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/push/dispatch" ||
    isVerifyPath(pathname)
  );
}

/** Панель разработчика и её API — только с profiles.is_developer. */
export function isDevPath(pathname: string) {
  return (
    pathname === "/dev" ||
    pathname.startsWith("/dev/") ||
    pathname.startsWith("/api/dev/")
  );
}

/** Ошибка PostgREST «технические работы» (check_request → PT503). */
export function isMaintenanceError(e: unknown) {
  const err = e as { code?: unknown; details?: unknown } | null;
  return err?.code === "PT503" || err?.details === "maintenance";
}

/** Ошибка PostgREST «доступ приостановлен» (check_request → PT403). */
export function isSuspendedError(e: unknown) {
  const err = e as { code?: unknown; details?: unknown } | null;
  return err?.code === "PT403" || err?.details === "suspended";
}

/** Ошибка PostgREST «нужен код 2FA» (check_request → PT401). */
export function isMfaError(e: unknown) {
  const err = e as { code?: unknown; details?: unknown } | null;
  return err?.code === "PT401" || err?.details === "mfa_required";
}

/** Событие окна: база ответила «технические работы» или «доступ приостановлен» — AppStatus перечитает статус. */
export const MAINTENANCE_EVENT = "blk:maintenance";
