/**
 * Blink — учебный ассистент мобилки студента.
 *
 * Экран знает только answer(question, context): сейчас это локальные
 * правила (local.ts), ИИ-API подключается заменой движка здесь — без
 * переделки экрана. Контекст — BlinkContext (types.ts).
 */
import { localEngine } from "./local";
import type { BlinkEngine } from "./types";

export const answer: BlinkEngine = localEngine;

export { BLINK_CHIPS, contextHint, greeting } from "./local";
export * from "./types";
