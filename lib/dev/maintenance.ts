/** Режим обслуживания (app_settings.maintenance) — общие для proxy и клиента правила. */

export const MAINTENANCE_PATH = "/maintenance";
export const MAINTENANCE_TITLE = "Идут технические работы";

/** Открыто вошедшим и в режиме обслуживания: сама заглушка, приглашения, отправитель push. */
export function maintenanceOpen(pathname: string) {
  return (
    pathname === MAINTENANCE_PATH ||
    pathname.startsWith("/auth/") ||
    pathname === "/api/push/dispatch"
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

/** Событие окна: база ответила «технические работы» — AppStatus перезагрузит страницу. */
export const MAINTENANCE_EVENT = "blk:maintenance";
