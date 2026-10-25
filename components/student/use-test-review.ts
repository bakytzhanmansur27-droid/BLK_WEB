import { useEffect, useState } from "react";
import { isCorrectAnswer, type TestReviewQuestion } from "@/lib/data";
import type { DataApi } from "@/lib/data/api";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  passedTest,
  useStudentId,
  type PassedTest,
  type TestQuestion,
} from "./data";

/** Разбор своего сданного теста. */
export type TestReview = PassedTest & {
  /** Вопросы из разбора; пока он грузится — то, что есть в снимке (активный тест) */
  questions: TestQuestion[];
  /** Ответы студента: id вопроса → вариант (исходный индекс) */
  answers: Record<string, number>;
  /** Правильные варианты: id вопроса → индексы; null — разбор ещё загружается */
  keys: Record<string, number[]> | null;
  /** Разбор пришёл без ключей: откроются, когда преподаватель завершит тест */
  locked: boolean;
};

/**
 * Загруженные разборы — на время жизни страницы («Выйти» её перезагружает):
 * сессия теста и экран разбора спрашивают одно и то же, повторное открытие
 * разбора — без запроса. Ключ включает «завершён ли тест»: завершат — ключи
 * появятся, спросим снова.
 */
const loaded = new Map<string, TestReviewQuestion[]>();
const pending = new Map<string, Promise<TestReviewQuestion[]>>();

function loadReview(api: DataApi, key: string, testId: string) {
  let p = pending.get(key);
  if (!p) {
    p = api.getTestReview(testId).then(
      (questions) => {
        loaded.set(key, questions);
        pending.delete(key);
        return questions;
      },
      (e) => {
        pending.delete(key);
        throw e;
      },
    );
    pending.set(key, p);
  }
  return p;
}

/**
 * Разбор сданного теста по id. Только свой результат: без него — null и
 * запроса нет (test_review() без результата студента тоже ничего не отдаёт).
 * Вопросы завершённого теста студенту приходят только из test_review
 * (RLS test_questions — активные), ключи — только у завершённого теста.
 */
export function useTestReview(testId: string | null): TestReview | null {
  const db = useDatabase();
  const api = useDataApi();
  const studentId = useStudentId();
  const test = testId ? passedTest(db, studentId, testId) : null;
  const key = test ? `${studentId}:${test.testId}:${!!test.finished}` : null;
  // Только чтобы перерисоваться, когда разбор пришёл; данные — в `loaded`
  const [, setReady] = useState<string | null>(null);

  useEffect(() => {
    if (!key || !testId || loaded.has(key)) return;
    let cancelled = false;
    loadReview(api, key, testId)
      .then(() => {
        if (!cancelled) setReady(key);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key, testId, api]);

  if (!test) return null;
  const review = key ? loaded.get(key) : undefined;
  const stored = db.testResults.find(
    (r) => r.testId === test.testId && r.studentId === studentId,
  )!;
  const questions = review?.length
    ? review.map(({ id, text, options }) => ({ id, text, options }))
    : db.testQuestions
        .filter((q) => q.testId === test.testId)
        .sort((a, b) => a.position - b.position)
        .map(({ id, text, options }) => ({ id, text, options }));
  const answers = review
    ? Object.fromEntries(
        review.flatMap((q) => (q.answer?.length ? [[q.id, q.answer[0]]] : [])),
      )
    : Object.fromEntries(
        Object.entries(stored.answers).map(([q, a]) => [q, a[0]]),
      );
  const keys = review
    ? Object.fromEntries(
        review.flatMap((q) => (q.correct ? [[q.id, q.correct]] : [])),
      )
    : null;
  return {
    ...test,
    questions,
    answers,
    keys,
    locked: !!keys && Object.keys(keys).length === 0,
  };
}

/** Верно ли отвечен вопрос (null — ключей нет или разбор ещё не загружен). */
export function isRight(
  review: Pick<TestReview, "keys" | "answers">,
  q: TestQuestion,
) {
  const key = review.keys?.[q.id];
  if (!key) return null;
  const chosen = review.answers[q.id];
  return isCorrectAnswer(chosen === undefined ? [] : [chosen], key);
}

/** Текст правильного ответа для разбора. */
export function correctText(review: Pick<TestReview, "keys">, q: TestQuestion) {
  return (review.keys?.[q.id] ?? []).map((i) => q.options[i]).join(", ");
}
