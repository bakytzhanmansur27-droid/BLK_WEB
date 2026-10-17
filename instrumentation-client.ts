/**
 * Sentry в браузере — только при заданном NEXT_PUBLIC_SENTRY_DSN. SDK не
 * входит в JS первого экрана: lib/sentry/client.ts грузится динамически,
 * когда браузер свободен (requestIdleCallback, не позже 4 с после load).
 * Ошибки до этого копятся здесь и уходят после инициализации. Без DSN
 * файл ничего не делает (ветка вырезается при сборке).
 */
import type { SentryBridge } from "@/lib/sentry/bridge";

type SentryClient = typeof import("@/lib/sentry/client");

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;
/** Ошибок до загрузки SDK храним не больше стольких. */
const EARLY_MAX = 10;

let client: SentryClient | null = null;
let pendingUser: { id: string; role: string } | null | undefined;

if (DSN && typeof window !== "undefined") {
  const early: unknown[] = [];
  const onError = (e: ErrorEvent) => {
    if (early.length < EARLY_MAX) early.push(e.error ?? e.message);
  };
  const onRejection = (e: PromiseRejectionEvent) => {
    if (early.length < EARLY_MAX) early.push(e.reason);
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  let starting = false;
  const start = () => {
    if (starting) return;
    starting = true;
    void import("@/lib/sentry/client")
      .then((m) => {
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
        m.startSentry(early.splice(0));
        client = m;
        if (pendingUser !== undefined) m.setSentryUser(pendingUser);
      })
      .catch(() => {
        starting = false;
      });
  };
  const idle = () => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void;
    };
    if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 4000 });
    else setTimeout(start, 1500);
  };
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });

  // Для кода приложения — lib/sentry/bridge.ts
  const bridge: SentryBridge = {
    setUser(user) {
      if (client) client.setSentryUser(user);
      else pendingUser = user;
    },
    // Ошибка экрана ошибки: SDK ещё не загружен — загрузить и отправить
    report(e) {
      if (client) client.captureError(e);
      else if (early.length < EARLY_MAX) {
        early.push(e);
        start();
      }
    },
  };
  (window as Window & { __blkSentry?: SentryBridge }).__blkSentry = bridge;
}

export function onRouterTransitionStart(
  url: string,
  navigationType: "push" | "replace" | "traverse",
) {
  client?.captureRouterTransitionStart(url, navigationType);
}
