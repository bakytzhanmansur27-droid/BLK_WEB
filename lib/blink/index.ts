/**
 * Blink — учебный ассистент мобилок студента и преподавателя.
 *
 * Экран знает только answer(question, context). Гибрид: сначала локальные
 * правила (local.ts → student.ts / teacher.ts по context.role) — вопросы о
 * своих данных без сети; нераспознанное — Gemini (ai.ts → /api/ai/blink).
 * ИИ не подключён — остаётся локальный ответ. Контекст — BlinkContext (types.ts).
 */
import { aiAnswer } from "./ai";
import { localAnswer } from "./local";
import type { BlinkEngine } from "./types";

export const answer: BlinkEngine = async (question, context) => {
  const local = localAnswer(question, context);
  if (!local.unknown) return local;
  const ai = await aiAnswer(question, context);
  if (!ai) return local;
  return {
    ...ai,
    suggestions: ai.source === "ai" ? undefined : local.suggestions,
  };
};

export { BLINK_CHIPS, contextHint } from "./local";
export { greeting } from "./shared";
export * from "./types";
