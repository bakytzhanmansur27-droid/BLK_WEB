import { useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { isCorrectAnswer } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  activeTest,
  useStudentId,
  type ActiveTest,
  type TestQuestion,
} from "./data";

export type TestResult = {
  correct: number;
  total: number;
  score: number;
  timedOut: boolean;
};

export type TestSession = {
  /** Активный тест группы; null — тестов сейчас нет. */
  test: ActiveTest | null;
  status: "idle" | "running" | "finished";
  answers: Record<string, number>;
  current: number;
  remainingSec: number;
  result: TestResult | null;
  /** Отправка ответов на сервер */
  submitting: boolean;
  /** Правильные варианты после сдачи: id вопроса → индексы. */
  review: Record<string, number[]> | null;
  /** Сдан, но ключей пока нет: разбор откроется, когда преподаватель завершит тест. */
  reviewLocked: boolean;
  start: () => void;
  answer: (questionId: string, option: number) => void;
  goTo: (index: number) => void;
  finish: () => void;
};

type RunState = {
  testId: string | null;
  running: boolean;
  deadline: number | null;
  answers: Record<string, number>;
  current: number;
};

const initial = (testId: string | null): RunState => ({
  testId,
  running: false,
  deadline: null,
  answers: {},
  current: 0,
});

/**
 * Состояние теста живет на уровне кабинета: баннер в «Обзоре» и вкладка
 * «Тестирование» видят одно и то же. Результат — из базы (балл считает
 * сервер по ключам), поэтому сданный тест остаётся сданным после перезагрузки.
 */
export function useTestSession(): TestSession {
  const db = useDatabase();
  const api = useDataApi();
  const studentId = useStudentId();
  const test = activeTest(db, studentId);
  const testId = test?.id ?? null;
  const stored = db.testResults.find(
    (r) => r.testId === testId && r.studentId === studentId,
  );

  const [run, setRun] = useState<RunState>(() => initial(testId));
  const [now, setNow] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [review, setReview] = useState<{
    testId: string;
    keys: Record<string, number[]>;
  } | null>(null);

  // Сменился активный тест (учитель запустил новый) — начинаем с чистого листа
  if (run.testId !== testId) setRun(initial(testId));

  const status: TestSession["status"] = stored
    ? "finished"
    : run.running
      ? "running"
      : "idle";
  const durationSec = (test?.minutes ?? 0) * 60;

  async function submit(timedOut: boolean) {
    if (!test || submitting || stored) return;
    setSubmitting(true);
    try {
      const r = await api.submitTest(
        test.id,
        Object.fromEntries(
          Object.entries(run.answers).map(([q, option]) => [q, [option]]),
        ),
        timedOut,
      );
      const message = `${test.subject}: ${r.score}/100 · верно ${r.correct} из ${r.total}`;
      if (timedOut)
        toast.warning("Время вышло — тест завершен автоматически", {
          description: message,
        });
      else toast.success("Тест завершен", { description: message });
      setRun((prev) => ({ ...prev, running: false, deadline: null }));
    } catch (e) {
      toastDataError(e, "Ответы не отправлены");
    } finally {
      setSubmitting(false);
    }
  }

  const onTick = useEffectEvent(() => {
    const t = Date.now();
    setNow(t);
    if (run.deadline !== null && t >= run.deadline) void submit(true);
  });

  // Таймер считается от дедлайна, а не тиками — не «уплывает» при фоновой вкладке
  useEffect(() => {
    if (status !== "running" || submitting) return;
    const id = setInterval(onTick, 250);
    return () => clearInterval(id);
  }, [status, submitting]);

  // Разбор ответов подгружается после сдачи (ключи приходят только тогда)
  useEffect(() => {
    if (status !== "finished" || !testId || review?.testId === testId) return;
    let cancelled = false;
    api
      .getTestReview(testId)
      .then((keys) => {
        if (!cancelled)
          setReview({
            testId,
            keys: Object.fromEntries(
              keys.map((k) => [k.questionId, k.correct]),
            ),
          });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [status, testId, review, api]);

  // Сданный тест: ответы из базы, если в этой вкладке их нет
  const answers =
    stored && Object.keys(run.answers).length === 0
      ? Object.fromEntries(
          Object.entries(stored.answers).map(([q, a]) => [q, a[0]]),
        )
      : run.answers;

  const remainingSec =
    status === "running" && run.deadline !== null
      ? Math.max(0, Math.ceil((run.deadline - now) / 1000))
      : status === "idle"
        ? durationSec
        : 0;

  return {
    test,
    status,
    answers,
    current: run.current,
    remainingSec,
    result: stored
      ? {
          correct: stored.correct,
          total: stored.total,
          score: stored.score,
          timedOut: stored.timedOut,
        }
      : null,
    submitting,
    review: review?.testId === testId ? review.keys : null,
    reviewLocked:
      review?.testId === testId && Object.keys(review.keys).length === 0,
    start: () => {
      if (!test || status !== "idle" || starting) return;
      setStarting(true);
      // Время начала фиксирует сервер (повторный старт — то же время):
      // таймер — по оставшимся секундам с сервера, лимит проверяет submit_test
      api
        .startTest(test.id)
        .then(({ remainingSec }) => {
          const t = Date.now();
          setNow(t);
          setRun((prev) => ({
            ...prev,
            running: true,
            deadline: t + remainingSec * 1000,
            current: 0,
          }));
          toast.success("Тест начат", {
            description: `${test.questions.length} вопросов · ${Math.ceil(remainingSec / 60)} мин`,
          });
        })
        .catch((e) => toastDataError(e, "Тест не начат"))
        .finally(() => setStarting(false));
    },
    answer: (questionId, option) => {
      if (status !== "running" || submitting) return;
      setRun((prev) => ({
        ...prev,
        answers: { ...prev.answers, [questionId]: option },
      }));
    },
    goTo: (index) =>
      setRun((prev) => ({
        ...prev,
        current: Math.max(
          0,
          Math.min((test?.questions.length ?? 1) - 1, index),
        ),
      })),
    finish: () => {
      if (status === "running") void submit(false);
    },
  };
}

/** Верно ли отвечен вопрос (null — разбор ещё не загружен). */
export function isRight(session: TestSession, q: TestQuestion) {
  const key = session.review?.[q.id];
  if (!key) return null;
  const chosen = session.answers[q.id];
  return isCorrectAnswer(chosen === undefined ? [] : [chosen], key);
}

/** Текст правильного ответа для разбора. */
export function correctText(session: TestSession, q: TestQuestion) {
  return (session.review?.[q.id] ?? []).map((i) => q.options[i]).join(", ");
}

export function formatTimer(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
