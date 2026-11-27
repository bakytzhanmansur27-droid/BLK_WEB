/**
 * Экзамены из браузера: список (что видно — решает RLS), добавить / изменить /
 * удалить, пул подготовки и тренировки. Мимо снимка базы (DataApi,
 * cabinet_snapshot): код, выкаченный раньше миграции, не ломает загрузку
 * кабинета — раздел пишет «Функция появится после обновления базы данных».
 *
 * Без Supabase — демо в localStorage (DEMO_KEY, не blk:* — переживает выход):
 * экзамены группы демо-студента и тренировки; пул — демо-банки (bank-client).
 */
import { DataError } from "@/lib/data/api";
import { SchemaPendingError, toDataError } from "@/lib/data/supabase";
import type { Database } from "@/lib/data/types";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";
import {
  cleanExamInput,
  examErrors,
  sortExams,
  type Exam,
  type ExamInput,
} from "./exams";
import { readDemoBanks, setDemoBankSeed } from "./bank-client";
import {
  EMPTY_POOL,
  isCorrect,
  poolFromQuestions,
  practiceScore,
  type ExamPool,
  type PracticeAnswer,
  type PracticeAttempt,
  type PracticeMode,
} from "./readiness";
import { demoBankSeed, demoExams } from "./demo";
import {
  EXAM_COLUMNS,
  examRow,
  mapExam,
  mapPool,
  type ExamRow,
  type PoolJson,
} from "./client-map";

export type PracticeResult = {
  id: string;
  correct: number;
  total: number;
  score: number;
  /** По вопросу: верно ли, правильные варианты и пояснение из банка */
  results: { q: string; a: number[]; ok: boolean; correct: number[]; explanation?: string }[];
};

type AttemptRow = {
  id: string;
  exam_id: string;
  student_id: string;
  mode: PracticeMode;
  answers: PracticeAnswer[];
  correct: number;
  total: number;
  score: number;
  finished_at: string;
};

const mapAttempt = (r: AttemptRow): PracticeAttempt => ({
  id: r.id,
  examId: r.exam_id,
  studentId: r.student_id,
  mode: r.mode,
  answers: Array.isArray(r.answers) ? r.answers : [],
  correct: r.correct,
  total: r.total,
  score: r.score,
  finishedAt: r.finished_at,
});

/** Ошибка базы → DataError: тексты триггеров и функций — как есть (по-русски). */
function dataError(e: unknown) {
  const { message = "", code = "" } =
    (e as { message?: string; code?: string } | null) ?? {};
  if (code === "PGRST202" || code === "42883") return new SchemaPendingError();
  if (code === "23514" && /exams_time_order/.test(message))
    return new DataError(tr("common.exams.err_end_before_start"));
  return /[а-яё]/i.test(message) && !/row-level security/i.test(message)
    ? new DataError(message)
    : toDataError(e);
}

async function run<T>(
  query: PromiseLike<{ data: T | null; error: unknown }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw dataError(error);
  return data as T;
}

function checked(input: ExamInput): ExamInput {
  const clean = cleanExamInput(input);
  const errors = Object.values(examErrors(clean));
  if (errors.length) throw new DataError(errors[0]!);
  return clean;
}

// ─── Демо (localStorage) ────────────────────────────────────────────────────

const DEMO_KEY = "blk-exams-demo";
type DemoState = { exams: Exam[]; attempts: PracticeAttempt[] };

function readDemo(db: Database): DemoState {
  try {
    const raw = window.localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // нет хранилища — демо-набор заново
  }
  return { exams: demoExams(db), attempts: [] };
}

function writeDemo(state: DemoState) {
  try {
    window.localStorage.setItem(DEMO_KEY, JSON.stringify(state));
  } catch {
    // переполнено или закрыто — в памяти до перезагрузки
  }
}

const demoId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `demo-${Date.now()}-${Math.round(Math.random() * 1e9)}`;

/** Банк экзамена в демо: опубликованный — вопросы с ключами (только для проверки здесь). */
function demoBankQuestions(db: Database, exam: Exam) {
  setDemoBankSeed(() => demoBankSeed(db, readDemo(db).exams));
  const bank = readDemoBanks()[exam.id];
  return bank?.status === "published" ? bank.questions.filter((q) => q.correct !== null) : null;
}

/** «Перемешивать варианты» в демо: id экзамена → false (нет записи — да). */
const DEMO_SHUFFLE_KEY = "blk-exam-shuffle-demo";
function demoShuffle(): Record<string, boolean> {
  try {
    return JSON.parse(window.localStorage.getItem(DEMO_SHUFFLE_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Пул демо — как exam_practice_pool: вопросы опубликованного банка без ключей. */
export function demoPool(db: Database, exam: Exam): ExamPool {
  const questions = demoBankQuestions(db, exam);
  if (!questions) return EMPTY_POOL;
  const shuffleOptions = typeof window === "undefined" || demoShuffle()[exam.id] !== false;
  return { ...poolFromQuestions(
    questions.map((q) => ({
      id: q.id,
      topic: q.topic,
      position: q.position,
      text: q.text,
      options: q.options,
      correct: [],
      explanation: "",
    })),
    true,
  ), shuffleOptions };
}

/** Ключ и пояснение вопроса в демо (как check_exam_answer). */
function demoKey(db: Database, exam: Exam, questionId: string) {
  const q = demoBankQuestions(db, exam)?.find((x) => x.id === questionId);
  return q ? { correct: [q.correct!], explanation: q.explanation } : null;
}

// ─── API ────────────────────────────────────────────────────────────────────

const client = () => createClient();

export const examsApi = {
  /** Все видимые экзамены по дате и времени (в демо — все, фильтрует экран). */
  async list(db: Database): Promise<Exam[]> {
    if (!isSupabaseConfigured) {
      const exams = readDemo(db).exams;
      setDemoBankSeed(() => demoBankSeed(db, exams));
      return sortExams(exams);
    }
    const rows = await run<ExamRow[]>(
      client()
        .from("exams")
        .select(EXAM_COLUMNS)
        .order("date")
        .order("starts_at")
        .order("id")
        .limit(1000),
    );
    return rows.map(mapExam);
  },

  async create(db: Database, input: ExamInput): Promise<Exam> {
    const clean = checked(input);
    if (!isSupabaseConfigured) {
      const state = readDemo(db);
      const exam = { ...clean, id: demoId() };
      writeDemo({ ...state, exams: [...state.exams, exam] });
      return exam;
    }
    const row = await run<ExamRow>(
      client().from("exams").insert(examRow(clean)).select(EXAM_COLUMNS).single(),
    );
    return mapExam(row);
  },

  /** Несколько сразу (массовое добавление): все или ни одного. */
  async createMany(db: Database, inputs: ExamInput[]): Promise<Exam[]> {
    const clean = inputs.map(checked);
    if (!clean.length) return [];
    if (!isSupabaseConfigured) {
      const state = readDemo(db);
      const exams = clean.map((e) => ({ ...e, id: demoId() }));
      writeDemo({ ...state, exams: [...state.exams, ...exams] });
      return exams;
    }
    const rows = await run<ExamRow[]>(
      client().from("exams").insert(clean.map(examRow)).select(EXAM_COLUMNS),
    );
    return rows.map(mapExam);
  },

  async update(db: Database, id: string, input: ExamInput): Promise<Exam> {
    const clean = checked(input);
    if (!isSupabaseConfigured) {
      const state = readDemo(db);
      const exam = { ...clean, id };
      writeDemo({
        ...state,
        exams: state.exams.map((e) => (e.id === id ? exam : e)),
      });
      return exam;
    }
    const rows = await run<ExamRow[]>(
      client().from("exams").update(examRow(clean)).eq("id", id).select(EXAM_COLUMNS),
    );
    if (!rows.length)
      throw new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
    return mapExam(rows[0]);
  },

  async remove(db: Database, id: string): Promise<void> {
    if (!isSupabaseConfigured) {
      const state = readDemo(db);
      writeDemo({
        exams: state.exams.filter((e) => e.id !== id),
        attempts: state.attempts.filter((a) => a.examId !== id),
      });
      return;
    }
    const rows = await run<{ id: string }[]>(
      client().from("exams").delete().eq("id", id).select("id"),
    );
    if (!rows.length)
      throw new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
  },

  /** Пул подготовки: вопросы опубликованного банка по темам, без ключей. */
  /** «Перемешивать варианты» экзамена (редактор); колонки нет — да. */
  async shuffleOptions(exam: Exam): Promise<boolean> {
    if (!isSupabaseConfigured) return demoShuffle()[exam.id] !== false;
    const { data, error } = await client()
      .from("exams")
      .select("shuffle_options")
      .eq("id", exam.id)
      .maybeSingle();
    if (error) return true;
    return (data as { shuffle_options?: boolean } | null)?.shuffle_options !== false;
  },

  /** Только админ или назначенный преподаватель (set_exam_shuffle). */
  async setShuffleOptions(exam: Exam, on: boolean): Promise<void> {
    if (!isSupabaseConfigured) {
      window.localStorage.setItem(DEMO_SHUFFLE_KEY, JSON.stringify({ ...demoShuffle(), [exam.id]: on }));
      return;
    }
    await run(client().rpc("set_exam_shuffle", { p_exam: exam.id, p_on: on }));
  },

  async pool(db: Database, exam: Exam): Promise<ExamPool> {
    if (!isSupabaseConfigured) return demoPool(db, exam);
    const data = await run<PoolJson>(
      client().rpc("exam_practice_pool", { p_exam: exam.id }),
    );
    return mapPool(data);
  },

  /**
   * Проверить один ответ («Тренировка», «Работа над ошибками»): верно ли,
   * правильный вариант и пояснение — считает база (check_exam_answer).
   */
  async check(
    db: Database,
    exam: Exam,
    questionId: string,
    answer: number,
  ): Promise<{ ok: boolean; correct: number[]; explanation: string }> {
    if (!isSupabaseConfigured) {
      const key = demoKey(db, exam, questionId);
      if (!key) throw new DataError(tr("common.exams.no_questions"));
      return { ok: isCorrect([answer], key.correct), ...key };
    }
    const data = await run<{ ok: boolean; correct: number[]; explanation: string | null }>(
      client().rpc("check_exam_answer", {
        p_exam: exam.id,
        p_question: questionId,
        p_answer: answer,
      }),
    );
    return {
      ok: !!data.ok,
      correct: (data.correct ?? []).map(Number),
      explanation: data.explanation ?? "",
    };
  },

  /** Тренировки по экзаменам (студенту — свои, преподавателю — группы). */
  async attempts(
    db: Database,
    examIds: string[],
    studentId?: string,
  ): Promise<PracticeAttempt[]> {
    if (!examIds.length) return [];
    if (!isSupabaseConfigured)
      return readDemo(db).attempts.filter(
        (a) =>
          examIds.includes(a.examId) && (!studentId || a.studentId === studentId),
      );
    const rows = await run<AttemptRow[]>(
      client()
        .from("exam_practice_attempts")
        .select("id, exam_id, student_id, mode, answers, correct, total, score, finished_at")
        .in("exam_id", examIds)
        .order("finished_at")
        .limit(1000),
    );
    return rows.map(mapAttempt);
  },

  /** Сдать тренировку: балл считает база (в демо — те же правила здесь). */
  async submit(
    db: Database,
    exam: Exam,
    mode: PracticeMode,
    answers: Record<string, number[]>,
    startedAt: string,
    studentId: string,
  ): Promise<PracticeResult> {
    if (!isSupabaseConfigured) {
      const results = Object.entries(answers)
        .map(([q, a]) => ({ q, a, key: demoKey(db, exam, q) }))
        .filter((r) => r.key)
        .map(({ q, a, key }) => ({
          q,
          a: [...new Set(a)].sort(),
          ok: isCorrect(a, key!.correct),
          correct: key!.correct,
          explanation: key!.explanation,
        }));
      if (!results.length) throw new DataError(tr("common.exams.no_questions"));
      const correct = results.filter((r) => r.ok).length;
      const attempt: PracticeAttempt = {
        id: demoId(),
        examId: exam.id,
        studentId,
        mode,
        answers: results.map(({ q, a, ok }) => ({ q, a, ok })),
        correct,
        total: results.length,
        score: practiceScore(correct, results.length),
        finishedAt: new Date().toISOString(),
      };
      const state = readDemo(db);
      writeDemo({ ...state, attempts: [...state.attempts, attempt] });
      return { id: attempt.id, correct, total: results.length, score: attempt.score, results };
    }
    const data = await run<PracticeResult>(
      client().rpc("submit_exam_practice", {
        p_exam: exam.id,
        p_mode: mode,
        p_answers: answers,
        p_started_at: startedAt,
      }),
    );
    return {
      ...data,
      results: (data.results ?? []).map((r) => ({
        q: r.q,
        a: (r.a ?? []).map(Number),
        ok: !!r.ok,
        correct: (r.correct ?? []).map(Number),
        explanation: r.explanation ?? "",
      })),
    };
  },
};

export const isSchemaPending = (e: unknown) => e instanceof SchemaPendingError;
