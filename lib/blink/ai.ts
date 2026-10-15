import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  BLINK_MAX_HISTORY,
  BLINK_MAX_QUESTION,
  cooldownText,
  detectLanguage,
} from "./refusals";
import type { BlinkAnswer, BlinkContext } from "./types";

/**
 * Blink + Gemini: вопросы, которые локальный движок не распознал, уходят в
 * POST /api/ai/blink. В модель — только текст вопроса, последние сообщения
 * диалога с ИИ, роль, язык и названия своих дисциплин; никаких ФИО, ИИН,
 * оценок, посещаемости и email.
 */

/** Не чаще одного вопроса к ИИ за столько секунд на пользователя. */
export const BLINK_COOLDOWN_SEC = 3;
/** Длина списка дисциплин, которую принимает маршрут. */
export const BLINK_MAX_SUBJECTS = 30;
export { BLINK_MAX_QUESTION };

/** Сообщение диалога с ИИ (в модель — последние BLINK_MAX_HISTORY). */
export type BlinkHistoryTurn = { role: "user" | "assistant"; text: string };

/** Тело POST /api/ai/blink. Роль и язык маршрут берёт из профиля. */
export type BlinkAiRequest = {
  question: string;
  subjects: string[];
  history?: BlinkHistoryTurn[];
};

/**
 * Ошибки маршрута: test_in_progress — у студента идёт тест (R5), cooldown —
 * чаще BLINK_COOLDOWN_SEC, limit — исчерпан лимит в час / за сутки (R4,
 * take_ai_quota), too_long — длиннее BLINK_MAX_QUESTION (R6), overloaded —
 * не ответила ни основная, ни запасная модель (лимит не списан),
 * unavailable — нет ключа Gemini (отвечает локальный движок), остальное —
 * «Сейчас не могу ответить». У test_in_progress / limit / too_long /
 * overloaded / cooldown error — готовый текст для экрана.
 */
export type BlinkAiErrorCode =
  | "test_in_progress"
  | "overloaded"
  | "cooldown"
  | "limit"
  | "too_long"
  | "unavailable"
  | "network"
  | "invalid";

export type BlinkAiResponse =
  { text: string } | { error: string; code: BlinkAiErrorCode };

const ROUTE = "/api/ai/blink";
/** Дольше maxDuration маршрута: ответ сервера о таймауте понятнее. */
const TIMEOUT_MS = 35_000;

/** /m/student#run-test — открыть идущий тест (mobile-app.tsx). */
export const RUN_TEST_HASH = "run-test";
/** Кнопка под ответом, пока тест идёт: /m/student#run-test. */
export const CONTINUE_TEST = {
  label: "Продолжить тест",
  target: "test",
} as const;

/** Названия своих дисциплин — из того же снимка, что и локальные ответы. */
export function contextSubjects(ctx: BlinkContext): string[] {
  const names =
    ctx.role === "student"
      ? ctx.results.map((r) => r.subject)
      : ctx.groups.map((g) => g.subject);
  for (const l of ctx.lessons) names.push(l.subject);
  return [...new Set(names.filter((n) => n && n !== "—"))].slice(
    0,
    BLINK_MAX_SUBJECTS,
  );
}

/**
 * История для модели из диалога на экране: только обмены с ИИ (вопрос и
 * ответ source = "ai") — локальные ответы содержат оценки, посещаемость и
 * ФИО и в модель не уходят. Не больше BLINK_MAX_HISTORY - 1 последних.
 */
export function aiHistory(
  dialog: { question: string; answer: BlinkAnswer }[],
): BlinkHistoryTurn[] {
  const turns: BlinkHistoryTurn[] = [];
  for (const { question, answer } of dialog)
    if (answer.source === "ai")
      turns.push(
        { role: "user", text: question.slice(0, BLINK_MAX_QUESTION) },
        { role: "assistant", text: answer.text },
      );
  return turns.slice(-(BLINK_MAX_HISTORY - 1));
}

/**
 * Ответ ИИ на вопрос; null — ИИ не подключён (демо без Supabase или нет
 * ключа Gemini), тогда остаётся локальный ответ.
 */
export async function aiAnswer(
  question: string,
  ctx: BlinkContext,
  history: BlinkHistoryTurn[] = [],
): Promise<BlinkAnswer | null> {
  if (!isSupabaseConfigured) return null;
  const failed: BlinkAnswer = {
    text: "Сейчас не могу ответить, попробуй позже.",
  };

  let data: BlinkAiResponse | null = null;
  try {
    const res = await fetch(ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        subjects: contextSubjects(ctx),
        history: history.slice(-(BLINK_MAX_HISTORY - 1)),
      } satisfies BlinkAiRequest),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = (await res.json().catch(() => null)) as BlinkAiResponse | null;
  } catch {
    return failed;
  }
  if (!data) return failed;
  if ("text" in data) return { text: data.text, source: "ai" };
  switch (data.code) {
    case "unavailable":
      return null;
    case "test_in_progress":
      // R5 — текст сервера
      return { text: data.error, action: CONTINUE_TEST };
    case "cooldown":
      return {
        text: data.error || cooldownText(detectLanguage(question, "ru")),
      };
    case "limit":
    case "too_long":
    case "overloaded":
      // R4 / R6 / «перегружен» — текст сервера
      return { text: data.error };
    default:
      return failed;
  }
}
