import { useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { isCorrectAnswer } from "@/lib/data";
import type { TestOrder } from "@/lib/data/api";
import { shuffled } from "./test-order";
import { useTestReview } from "./use-test-review";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { useNow } from "@/components/ui/use-now";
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
  /** Проверяем, не начат ли тест раньше (после перезагрузки) — ещё не ясно, «Начать» или «Продолжить». */
  resuming: boolean;
  start: () => void;
  answer: (questionId: string, option: number) => void;
  goTo: (index: number) => void;
  finish: () => void;
};

type RunState = {
  testId: string | null;
  running: boolean;
  deadline: number | null;
  /** Ответы в исходных индексах вариантов (как в базе и черновике) */
  answers: Record<string, number>;
  current: number;
  /** Порядок вопросов и вариантов этого студента (с сервера) */
  order: TestOrder | null;
};

const initial = (testId: string | null): RunState => ({
  testId,
  running: false,
  deadline: null,
  answers: {},
  current: 0,
  order: null,
});

/**
 * Черновик ответов в браузере: переживает перезагрузку, удаляется после
 * сдачи (и при выходе — useSignOut чистит ключи `blk:*`).
 */
type Draft = Pick<RunState, "answers" | "current">;

const draftKey = (testId: string, studentId: string) =>
  `blk:test-draft:${testId}:${studentId}`;

function readDraft(testId: string, studentId: string): Draft {
  try {
    const d = JSON.parse(
      localStorage.getItem(draftKey(testId, studentId)) ?? "null",
    );
    if (d && typeof d.answers === "object")
      return { answers: d.answers, current: Number(d.current) || 0 };
  } catch {
    // Хранилище недоступно или черновик повреждён — начинаем с чистого
  }
  return { answers: {}, current: 0 };
}

function writeDraft(testId: string, studentId: string, draft: Draft) {
  try {
    localStorage.setItem(draftKey(testId, studentId), JSON.stringify(draft));
  } catch {
    // Хранилище недоступно — ответы живут до перезагрузки
  }
}

function removeDraft(testId: string, studentId: string) {
  try {
    localStorage.removeItem(draftKey(testId, studentId));
  } catch {
    // Хранилище недоступно
  }
}

/**
 * Состояние теста живет на уровне кабинета: баннер в «Обзоре» и вкладка
 * «Тестирование» видят одно и то же. Результат — из базы (балл считает
 * сервер по ключам), поэтому сданный тест остаётся сданным после перезагрузки.
 */
export function useTestSession(): TestSession {
  const db = useDatabase();
  const api = useDataApi();
  const studentId = useStudentId();
  const test = activeTest(db, studentId, useNow());
  const testId = test?.id ?? null;
  const stored = db.testResults.find(
    (r) => r.testId === testId && r.studentId === studentId,
  );

  const [run, setRun] = useState<RunState>(() => initial(testId));
  const [now, setNow] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  // Разбор сданного теста (без своего результата — null, запроса нет)
  const review = useTestReview(testId);
  /** Тест, для которого уже спросили сервер, не начат ли он раньше. */
  const [checked, setChecked] = useState<string | null>(null);

  // Сменился активный тест (учитель запустил новый) — начинаем с чистого листа
  if (run.testId !== testId) setRun(initial(testId));

  const status: TestSession["status"] = stored
    ? "finished"
    : run.running
      ? "running"
      : "idle";
  const durationSec = (test?.minutes ?? 0) * 60;
  const resuming = status === "idle" && !!testId && checked !== testId;

  /** Тест идёт: дедлайн — по остатку с сервера, ответы — из черновика. */
  function enterRunning(remainingSec: number, order: TestOrder | null) {
    if (!test) return;
    const t = Date.now();
    const draft = readDraft(test.id, studentId);
    setNow(t);
    setRun((prev) => ({
      ...prev,
      running: true,
      deadline: t + remainingSec * 1000,
      answers: { ...draft.answers, ...prev.answers },
      current: Math.min(draft.current, Math.max(0, test.questions.length - 1)),
      order,
    }));
  }
  const onResumed = useEffectEvent(enterRunning);

  // После перезагрузки: тест уже начат (start_test вызывался) — продолжаем
  // с остатком по часам сервера; время вышло — тик сразу сдаст черновик.
  useEffect(() => {
    if (!testId || status !== "idle" || checked === testId) return;
    let cancelled = false;
    api
      .getTestAttempt(testId)
      .then((attempt) => {
        if (cancelled) return;
        setChecked(testId);
        if (attempt) onResumed(attempt.remainingSec, attempt.order);
      })
      .catch(() => {
        if (!cancelled) setChecked(testId);
      });
    return () => {
      cancelled = true;
    };
  }, [testId, status, checked, api]);

  // Черновик — при каждом ответе и переходе; после сдачи — удаляем
  useEffect(() => {
    if (!testId) return;
    if (status === "running")
      writeDraft(testId, studentId, {
        answers: run.answers,
        current: run.current,
      });
    else if (status === "finished") removeDraft(testId, studentId);
  }, [status, testId, studentId, run]);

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
      removeDraft(test.id, studentId);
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

  // Идёт тест — в порядке этого студента; сданный — в исходном (разбор)
  const layout =
    status === "running" && test ? shuffled(test, run.order) : null;
  // Сданный тест показываем по разбору (useTestReview): вопросы завершённого
  // теста студенту приходят только из test_review (RLS test_questions — активные)
  const shownTest = layout
    ? layout.test
    : test && review
      ? { ...test, questions: review.questions }
      : test;

  // Сданный тест: ответы из разбора (или из базы), если в этой вкладке их нет
  const answers =
    review && Object.keys(run.answers).length === 0
      ? review.answers
      : layout
        ? Object.fromEntries(
            Object.entries(run.answers).map(([q, a]) => [
              q,
              layout.toDisplay(q, a),
            ]),
          )
        : run.answers;

  const remainingSec =
    status === "running" && run.deadline !== null
      ? Math.max(0, Math.ceil((run.deadline - now) / 1000))
      : status === "idle"
        ? durationSec
        : 0;

  return {
    test: shownTest,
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
    review: review?.keys ?? null,
    reviewLocked: review?.locked ?? false,
    resuming,
    start: () => {
      if (!test || status !== "idle" || starting) return;
      setStarting(true);
      // Время начала фиксирует сервер (повторный старт — то же время):
      // таймер — по оставшимся секундам с сервера, лимит проверяет submit_test
      api
        .startTest(test.id)
        .then(({ remainingSec, order }) => {
          enterRunning(remainingSec, order);
          toast.success("Тест начат", {
            description: `${test.questions.length} вопросов · ${Math.ceil(remainingSec / 60)} мин`,
          });
        })
        .catch((e) => toastDataError(e, "Тест не начат"))
        .finally(() => setStarting(false));
    },
    answer: (questionId, option) => {
      if (status !== "running" || submitting) return;
      // На экране — вариант в порядке студента, храним исходный индекс
      const original = layout ? layout.toOriginal(questionId, option) : option;
      setRun((prev) => ({
        ...prev,
        answers: { ...prev.answers, [questionId]: original },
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
