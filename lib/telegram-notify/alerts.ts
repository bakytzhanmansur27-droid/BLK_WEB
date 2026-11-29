import "server-only";

import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import {
  aiAlertText,
  aiRecoveredText,
  loginAlertText,
  loginRecoveredText,
  serverAlertText,
  serverRecoveredText,
} from "./alert-texts";
import {
  AI_COOLDOWN_MS,
  AI_WINDOW_MIN,
  aiWindow,
  LOGIN_COOLDOWN_MS,
  LOGIN_WINDOW_MIN,
  loginWindow,
  SERVER_COOLDOWN_MS,
  SERVER_WINDOW_MIN,
  serverWindow,
  type AiRow,
} from "./rules";
import { checkFirstLogins } from "./digest";
import { dutyEnabled, inBackground, sendTelegram } from "./send";
import { alertTransition, bump, sumCounts, windowCounts } from "./state";

/**
 * Алерты «Telegram-дежурного»: ИИ, ошибки сервера, вход. Проверка —
 * dutyTick(): её зовут события (запись ai_usage, ошибка сервера, вход) и
 * утренний cron; на инстанс каждая проверка — не чаще TICK_MS (кроме force).
 * «Восстановилось» замечается на следующей проверке после нормы — то есть
 * при следующем событии или утром. Критичные алерты тихих часов не знают.
 */

const TICK_MS = 20_000;

async function checkAi(admin: AdminClient, now: Date) {
  const { data, error } = await admin
    .from("ai_usage")
    .select("status, model, fallback_used, input_chars, output_chars")
    .gte("created_at", new Date(now.getTime() - AI_WINDOW_MIN * 60_000).toISOString())
    .limit(5000);
  if (error) throw error;
  const w = aiWindow((data ?? []) as AiRow[]);
  const action = await alertTransition(admin, "ai", w.firing, AI_COOLDOWN_MS, w.errors, now);
  if (action === "alert") await sendTelegram(aiAlertText(w));
  if (action === "recovered") await sendTelegram(aiRecoveredText(w));
}

async function checkServer(admin: AdminClient, now: Date) {
  const w = serverWindow(await windowCounts(admin, "server_5xx", SERVER_WINDOW_MIN, now));
  const action = await alertTransition(admin, "server", w.firing, SERVER_COOLDOWN_MS, w.total, now);
  if (action === "alert") await sendTelegram(serverAlertText(w));
  if (action === "recovered") await sendTelegram(serverRecoveredText(w));
}

async function checkLogin(admin: AdminClient, now: Date) {
  const [ok, fail] = await Promise.all([
    windowCounts(admin, "login_ok", LOGIN_WINDOW_MIN, now),
    windowCounts(admin, "login_fail", LOGIN_WINDOW_MIN, now),
  ]);
  const w = loginWindow(sumCounts(ok), sumCounts(fail));
  const action = await alertTransition(admin, "login", w.firing, LOGIN_COOLDOWN_MS, w.fail, now);
  if (action === "alert") await sendTelegram(loginAlertText(w));
  if (action === "recovered") await sendTelegram(loginRecoveredText(w));
}

type Check = (admin: AdminClient, now: Date) => Promise<void>;
const CHECKS = new Map<string, Check>([
  ["ai", checkAi],
  ["server", checkServer],
  ["login", checkLogin],
  // Дайджест первых входов (тихие часы — внутри)
  ["firstlogin", checkFirstLogins],
]);

const lastRun = new Map<string, number>();

/** Все проверки, которым пора (force — все сразу). Ошибки — в лог. */
export async function dutyTick(admin: AdminClient, opts: { force?: boolean; now?: Date } = {}) {
  if (!dutyEnabled()) return;
  const now = opts.now ?? new Date();
  const due = [...CHECKS].filter(
    ([name]) => opts.force || now.getTime() - (lastRun.get(name) ?? 0) >= TICK_MS,
  );
  for (const [name] of due) lastRun.set(name, now.getTime());
  await Promise.all(
    due.map(([name, check]) =>
      check(admin, now).catch((e) => {
        logError(`telegram: ${name}`, e);
      }),
    ),
  );
}

/** Для тестов: сбросить отметки тика. */
export const resetTick = () => lastRun.clear();

// -----------------------------------------------------------------------------
// События
// -----------------------------------------------------------------------------

/** После записи ai_usage (уже внутри after()). */
export async function afterAiUsage(admin: AdminClient) {
  await dutyTick(admin);
}

/** Вход по ссылке из письма (/auth/confirm) — проверить первые входы. */
export function noteSignIn() {
  if (!dutyEnabled()) return;
  inBackground(() => dutyTick(createAdminClient()));
}

/** Итог входа по паролю: счётчик и проверка — после ответа. */
export function noteLogin(success: boolean) {
  if (!dutyEnabled()) return;
  inBackground(async () => {
    const admin = createAdminClient();
    await bump(admin, success ? "login_ok" : "login_fail");
    await dutyTick(admin);
  });
}

/** Ошибки Next, которые не 5xx: redirect(), notFound(), 4xx-заглушки, пререндер. */
const CONTROL_FLOW = /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING|HANGING_PROMISE_REJECTION)/;

export function isServerFault(err: unknown) {
  const digest =
    typeof err === "object" && err !== null && "digest" in err
      ? String((err as { digest: unknown }).digest)
      : "";
  return !CONTROL_FLOW.test(digest);
}

/** Метка маршрута: файл маршрута Next без параметров запроса. */
export function routeLabel(context: { routePath?: string; routeType?: string }) {
  if (context.routeType === "proxy") return "proxy";
  return (context.routePath || "—").slice(0, 200);
}

const SERVER_ERROR_BUDGET_MS = 2_000;

/**
 * onRequestError: +1 к счётчику маршрута и проверка — без стека, сообщения
 * и данных запроса. Ждём не дольше 2 с (Next ждёт onRequestError).
 */
export async function noteServerError(
  err: unknown,
  context: { routePath?: string; routeType?: string },
) {
  if (!dutyEnabled() || !isServerFault(err)) return;
  const task = (async () => {
    const admin = createAdminClient();
    await bump(admin, "server_5xx", routeLabel(context));
    await dutyTick(admin);
  })().catch((e) => {
    logError("telegram: server error", e);
  });
  await Promise.race([task, new Promise((r) => setTimeout(r, SERVER_ERROR_BUDGET_MS))]);
}
