import type { Instrumentation } from "next";

/**
 * Sentry на сервере — только при заданном NEXT_PUBLIC_SENTRY_DSN (без него
 * SDK не загружается). Настройки и очистка личных данных — lib/sentry.
 */
const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

export async function register() {
  if (!DSN) return;
  if (process.env.NEXT_RUNTIME === "nodejs")
    await import("./sentry.server.config");
  if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
}

export const onRequestError: Instrumentation.onRequestError = async (
  ...args
) => {
  if (!DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
};
