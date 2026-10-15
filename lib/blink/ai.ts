import { isSupabaseConfigured } from "@/lib/supabase/env";
import { asksForHelp, words } from "./shared";
import type { BlinkAnswer, BlinkContext } from "./types";

/**
 * Blink + Gemini: вопросы, которые локальный движок не распознал, уходят в
 * POST /api/ai/blink. В модель — только текст вопроса, роль, язык и названия
 * своих дисциплин; никаких ФИО, ИИН, оценок, посещаемости и email.
 */

/** Не чаще одного вопроса к ИИ за столько секунд на пользователя. */
export const BLINK_COOLDOWN_SEC = 3;
/** Длина вопроса и списка дисциплин, которые принимает маршрут. */
export const BLINK_MAX_QUESTION = 1000;
export const BLINK_MAX_SUBJECTS = 30;

/** Тело POST /api/ai/blink. Роль и язык маршрут берёт из профиля. */
export type BlinkAiRequest = { question: string; subjects: string[] };

/**
 * Ошибки маршрута: test_in_progress — у студента идёт тест, cooldown — чаще
 * BLINK_COOLDOWN_SEC, limit — исчерпан лимит в час / за сутки (take_ai_quota), unavailable — нет ключа Gemini (отвечает локальный
 * движок), остальное — «Сейчас не могу ответить».
 */
export type BlinkAiErrorCode =
  | "test_in_progress"
  | "cooldown"
  | "limit"
  | "unavailable"
  | "network"
  | "invalid";

export type BlinkAiResponse =
  { text: string } | { error: string; code: BlinkAiErrorCode };

const ROUTE = "/api/ai/blink";
/** Дольше maxDuration маршрута: ответ сервера о таймауте понятнее. */
const TIMEOUT_MS = 35_000;

export const TEST_IN_PROGRESS_TEXT =
  "Во время теста ИИ-помощник недоступен. Удачи на тесте!";
/** Просьба о помощи во время идущего теста — локально и от ИИ. */
export const TEST_HELP_TEXT = "Во время теста помощь недоступна. Удачи!";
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
 * Ответ ИИ на вопрос; null — ИИ не подключён (демо без Supabase или нет
 * ключа Gemini), тогда остаётся локальный ответ.
 */
export async function aiAnswer(
  question: string,
  ctx: BlinkContext,
): Promise<BlinkAnswer | null> {
  if (!isSupabaseConfigured) return null;
  const you = ctx.role === "student";
  const failed: BlinkAnswer = {
    text: you
      ? "Сейчас не могу ответить, попробуй позже."
      : "Сейчас не могу ответить, попробуйте позже.",
  };

  let data: BlinkAiResponse | null = null;
  try {
    const res = await fetch(ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: question.slice(0, BLINK_MAX_QUESTION),
        subjects: contextSubjects(ctx),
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
      return {
        text: asksForHelp(words(question))
          ? TEST_HELP_TEXT
          : TEST_IN_PROGRESS_TEXT,
        action: CONTINUE_TEST,
      };
    case "cooldown":
      return {
        text: you
          ? "Подожди пару секунд и спроси снова."
          : "Подождите пару секунд и спросите снова.",
      };
    case "limit":
      // Лимит вопросов к ИИ (take_ai_quota): час или сутки
      return { text: data.error };
    default:
      return failed;
  }
}
