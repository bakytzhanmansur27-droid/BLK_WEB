import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "./options";

/**
 * Sentry в браузере. Модуль грузится динамически из instrumentation-client.ts,
 * когда браузер свободен после первого экрана, и только при заданном DSN:
 * SDK не входит в JS первого экрана. Ошибки до загрузки буферизует
 * instrumentation-client.ts и передаёт сюда.
 */
export function startSentry(early: unknown[]) {
  Sentry.init({
    ...sentryOptions(),
    // Без Replay, Feedback и пр.: только ошибки и трассировки
    integrations: (defaults) =>
      defaults.filter((i) => !/Replay|Feedback/i.test(i.name)),
    // sentry-trace / baggage — только своему сайту (не Supabase и не Google:
    // их CORS не пропустит чужие заголовки)
    tracePropagationTargets: [/^\/(?!\/)/],
  });
  for (const e of early)
    Sentry.captureException(e, { mechanism: { handled: false } });
}

export function setSentryUser(user: { id: string; role: string } | null) {
  Sentry.setUser(user ? { id: user.id } : null);
  Sentry.setTag("role", user?.role ?? "anonymous");
}

export function captureError(e: unknown) {
  Sentry.captureException(e);
}

export const captureRouterTransitionStart = Sentry.captureRouterTransitionStart;
