/**
 * Связь кода приложения с Sentry браузера без импорта SDK: instrumentation-
 * client.ts (отдельная точка входа Next) ставит window.__blkSentry, когда
 * задан DSN. Нет DSN — вызовы ничего не делают.
 */
export type SentryBridge = {
  report(e: unknown): void;
  setUser(user: { id: string; role: string } | null): void;
};

const bridge = () =>
  typeof window === "undefined"
    ? undefined
    : (window as Window & { __blkSentry?: SentryBridge }).__blkSentry;

/** Ошибка, пойманная экраном ошибки (app/error.tsx, app/global-error.tsx). */
export function reportError(e: unknown) {
  bridge()?.report(e);
}

/** Пользователь событий — только id и роль (components/sentry-user.tsx). */
export function setSentryUser(user: { id: string; role: string } | null) {
  bridge()?.setUser(user);
}
