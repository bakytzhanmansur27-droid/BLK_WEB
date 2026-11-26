/**
 * Blink — учебный ассистент мобилок студента и преподавателя.
 *
 * Экран знает только answer(question, context, history). Гибрид: сначала
 * локальные правила (local.ts → student.ts / teacher.ts по context.role) —
 * вопросы о своих данных без сети; нераспознанное — Gemini (ai.ts →
 * /api/ai/blink, правила — lib/ai/blink-rules.ts). ИИ не подключён —
 * остаётся локальный ответ. Контекст — BlinkContext (types.ts).
 */
import { aiAnswer } from "./ai";
import { localAnswer } from "./local";
import { isMemoryCommand } from "./memory";
import { BLINK_MAX_QUESTION, REFUSALS, detectLanguage } from "./refusals";
import type { BlinkEngine } from "./types";
import { tr } from "@/lib/i18n";

export const answer: BlinkEngine = async (
  question,
  context,
  history,
  shown,
  attachments = [],
  earlier = [],
  onText,
  onMemory,
) => {
  // R6 — без локального разбора и без сети (сервер проверяет так же)
  if (question.trim().length > BLINK_MAX_QUESTION)
    return { text: REFUSALS.R6[detectLanguage(question, "ru")] };
  // Файлы читает только ИИ: локальный разбор их не видит
  if (attachments.length) {
    const ai = await aiAnswer(
      question,
      context,
      history,
      shown,
      attachments,
      [],
      onText,
      onMemory,
    );
    return ai ?? { text: tr("common.blink_attach.ai_unavailable") };
  }
  const local = localAnswer(question, context);
  // «Запомни, что по оценкам…» — команда памяти, не вопрос об оценках
  if (!local.unknown && !isMemoryCommand(question)) return local;
  const ai = await aiAnswer(
    question,
    context,
    history,
    shown,
    [],
    earlier,
    onText,
    onMemory,
  );
  if (!ai) return local;
  return {
    ...ai,
    suggestions: ai.source === "ai" ? undefined : local.suggestions,
  };
};

export { aiHistory, shownCards, type BlinkHistoryTurn } from "./ai";
export { BLINK_CHIPS, contextHint } from "./local";
export { greeting } from "./shared";
export * from "./types";
