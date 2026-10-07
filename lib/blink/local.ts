import { studentAnswer, studentHint, STUDENT_CHIPS } from "./student";
import { teacherAnswer, teacherHint, TEACHER_CHIPS } from "./teacher";
import type {
  BlinkAnswer,
  BlinkContext,
  BlinkEngine,
  BlinkHint,
  BlinkRole,
} from "./types";

/**
 * Blink без ИИ: тема вопроса — по ключевым словам (рус/каз), ответ — из
 * данных пользователя теми же селекторами, что и экраны мобилки. Набор
 * ответов выбирает роль контекста.
 */

/** Быстрые вопросы — чипы на экране. Каждый распознаётся ответами роли. */
export const BLINK_CHIPS: Record<BlinkRole, string[]> = {
  student: STUDENT_CHIPS,
  teacher: TEACHER_CHIPS,
};

/** Ответ на вопрос — без сети, по данным пользователя. */
export function localAnswer(question: string, ctx: BlinkContext): BlinkAnswer {
  return ctx.role === "student"
    ? studentAnswer(question, ctx)
    : teacherAnswer(question, ctx);
}

/** Подсказка до первого сообщения; null — подсказать нечего. */
export function contextHint(ctx: BlinkContext): BlinkHint | null {
  return ctx.role === "student" ? studentHint(ctx) : teacherHint(ctx);
}

/** Локальный движок — тот же интерфейс, что будет у ИИ-API. */
export const localEngine: BlinkEngine = async (question, context) =>
  localAnswer(question, context);
