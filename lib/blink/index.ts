/**
 * Blink — учебный ассистент мобилок студента и преподавателя.
 *
 * Экран знает только answer(question, context): сейчас это локальные
 * правила (local.ts → student.ts / teacher.ts по context.role), ИИ-API
 * подключается заменой движка здесь — один для обеих ролей, без переделки
 * экрана. Контекст — BlinkContext (types.ts).
 */
import { localEngine } from "./local";
import type { BlinkEngine } from "./types";

export const answer: BlinkEngine = localEngine;

export { BLINK_CHIPS, contextHint } from "./local";
export { greeting } from "./shared";
export * from "./types";
