/**
 * Банк вопросов к экзамену: типы и правила — общие для браузера, демо и
 * тестов. Правило публикации повторяет триггер exam_banks_guard (миграция
 * 20261130120000_exam_bank): есть вопросы, у каждого ответ, ответы ИИ
 * подтверждены человеком.
 */
import type { BankQuestionDraft } from "./bank-import";

export type BankStatus = "draft" | "published";

export type BankQuestion = BankQuestionDraft & {
  id: string;
  position: number;
  /** Ответ ИИ подтверждён преподавателем (у остальных источников — всегда true) */
  confirmed: boolean;
};

export type Bank = {
  id: string;
  examId: string;
  status: BankStatus;
  publishedAt: string | null;
};

/** Сводка для списков экзаменов (exam_bank_stats). */
export type BankStats = {
  bankId: string;
  status: BankStatus;
  total: number;
  /** Без правильного ответа */
  noAnswer: number;
  /** Ответ ИИ ждёт подтверждения */
  pending: number;
  publishedAt: string | null;
};

/** Ответ ИИ ждёт подтверждения. */
export const isPendingAi = (q: Pick<BankQuestion, "correct" | "answerSource" | "confirmed">) =>
  q.correct !== null && q.answerSource === "ai" && !q.confirmed;

/** Готов к публикации (как exam_bank_question_ready). */
export const isReady = (q: Pick<BankQuestion, "correct" | "answerSource" | "confirmed">) =>
  q.correct !== null && (q.answerSource !== "ai" || q.confirmed);

export function bankCounts(questions: BankQuestion[]): Omit<BankStats, "bankId" | "status" | "publishedAt"> {
  return {
    total: questions.length,
    noAnswer: questions.filter((q) => q.correct === null).length,
    pending: questions.filter(isPendingAi).length,
  };
}

/** Можно ли опубликовать: есть вопросы, все с ответом, ответы ИИ подтверждены. */
export const canPublish = (c: Pick<BankStats, "total" | "noAnswer" | "pending">) =>
  c.total > 0 && c.noAnswer === 0 && c.pending === 0;

/** Ответы ИИ с высокой уверенностью, ждущие подтверждения («Подтвердить все»). */
export const highConfidencePending = (questions: BankQuestion[]) =>
  questions.filter((q) => isPendingAi(q) && q.aiConfidence === "high");
