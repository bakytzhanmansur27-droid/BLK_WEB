import type { Instrumentation } from "next";

/**
 * Sentry на сервере — только при заданном NEXT_PUBLIC_SENTRY_DSN (без него
 * SDK не загружается). Настройки и очистка личных данных — lib/sentry.
 * «Telegram-дежурный» (lib/telegram-notify) считает ошибки сервера по
 * маршрутам — только при TELEGRAM_BOT_TOKEN, без стека и данных запроса.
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
  const [err, , context] = args;
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.TELEGRAM_BOT_TOKEN
  ) {
    try {
      const { noteServerError } = await import("./lib/telegram-notify/alerts");
      await noteServerError(err, context);
    } catch {
      // Дежурный не должен мешать обработке ошибки
    }
  }
  if (!DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
};
