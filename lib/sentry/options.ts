import type { Breadcrumb, ErrorEvent, EventHint } from "@sentry/nextjs";
import { scrubBreadcrumb, scrubEvent, type SentryLikeEvent } from "./scrub";

const scrub = <T>(event: T, hint?: EventHint) =>
  scrubEvent(event as unknown as SentryLikeEvent, hint) as unknown as T | null;

/**
 * Общие настройки Sentry браузера и сервера. Sentry включён, только если
 * задан NEXT_PUBLIC_SENTRY_DSN (instrumentation.ts, instrumentation-client.ts,
 * next.config.ts) — без него приложение работает как раньше и SDK не грузится.
 * Приватность — lib/sentry/scrub.ts.
 */
export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() ?? "";

/** Доля трассировок: 10 % (бесплатный тариф), меньше — через env. */
export function tracesSampleRate(): number {
  const raw = Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE);
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0.1;
}

export function sentryOptions() {
  return {
    dsn: SENTRY_DSN,
    environment:
      process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() ||
      process.env.NEXT_PUBLIC_VERCEL_ENV ||
      process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_APP_VERSION
      ? `blk-web@${process.env.NEXT_PUBLIC_APP_VERSION}`
      : undefined,
    // Без IP, cookies, заголовков и тел запросов
    sendDefaultPii: false,
    tracesSampleRate: tracesSampleRate(),
    // Session Replay выключен: записывал бы экран с ФИО и оценками
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    maxBreadcrumbs: 50,
    beforeSend: (event: ErrorEvent, hint: EventHint) => scrub(event, hint),
    beforeSendTransaction: <T>(event: T) => scrub(event),
    beforeBreadcrumb: (crumb: Breadcrumb) => scrubBreadcrumb(crumb),
  };
}
