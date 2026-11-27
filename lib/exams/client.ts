/**
 * Экзамены из браузера: список (что видно — решает RLS), добавить / изменить /
 * удалить, пул подготовки и тренировки. Мимо снимка базы (DataApi,
 * cabinet_snapshot): код, выкаченный раньше миграции, не ломает загрузку
 * кабинета — раздел пишет «Функция появится после обновления базы данных».
 *
 * Без Supabase — демо в localStorage (DEMO_KEY, не blk:* — переживает выход):
 * экзамены группы демо-студента и тренировки; пул — тесты демо-данных.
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
  type ExamFormat,
  type ExamInput,
  type ExamKind,
} from "./exams";
import {
  isCorrect,
  practiceScore,
  type ExamPool,
  type PoolQuestion,
  type PracticeAnswer,
  type PracticeAttempt,
  type PracticeMode,
} from "./readiness";
import { demoExams } from "./demo";

export type PracticeResult = {
  id: string;
  correct: number;
  total: number;
  score: number;
  /** По вопросу: верно ли и правильные варианты */
  results: { q: string; a: number[]; ok: boolean; correct: number[] }[];
};

type ExamRow = {
  id: string;
  group_id: string;
  subject: string;
  module_id: string | null;
  kind: ExamKind;
  format: ExamFormat;
  date: string;
  starts_at: string;
  ends_at: string;
  building: string;
  room: string;
  room_type: string;
  teacher_id: string | null;
  teacher_name: string;
  note: string;
};

const EXAM_COLUMNS =
  "id, group_id, subject, module_id, kind, format, date, starts_at, ends_at, building, room, room_type, teacher_id, teacher_name, note";

export const mapExam = (r: ExamRow): Exam => ({
  id: r.id,
  group: r.group_id,
  subject: r.subject,
  moduleId: r.module_id,
  kind: r.kind,
  format: r.format,
  date: r.date,
  startsAt: r.starts_at.slice(0, 5),
  endsAt: r.ends_at.slice(0, 5),
  building: r.building ?? "",
  room: r.room ?? "",
  roomType: r.room_type ?? "",
  teacherId: r.teacher_id,
  teacherName: r.teacher_name ?? "",
  note: r.note ?? "",
});

export const examRow = (e: ExamInput) => ({
  group_id: e.group,
  subject: e.subject,
  module_id: e.moduleId,
  kind: e.kind,
  format: e.format,
  date: e.date,
  starts_at: e.startsAt,
  ends_at: e.endsAt,
  building: e.building,
  room: e.room,
  room_type: e.roomType,
  teacher_id: e.teacherId,
  teacher_name: e.teacherId ? "" : e.teacherName,
  note: e.note,
});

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

type PoolJson = {
  tests: {
    id: string;
    title: string;
    questions: {
      id: string;
      position: number;
      text: string;
      options: string[];
      correct: number[];
    }[];
  }[];
  modules: { id: string; title: string; description: string; materials: string[] }[];
};

const mapPool = (p: PoolJson | null): ExamPool => ({
  topics: (p?.tests ?? []).map((t) => ({
    testId: t.id,
    title: t.title,
    questions: t.questions.map((q) => ({
      id: q.id,
      testId: t.id,
      position: q.position,
      text: q.text,
      options: Array.isArray(q.options) ? q.options.map(String) : [],
      correct: (q.correct ?? []).map(Number),
    })),
  })),
  modules: (p?.modules ?? []).map((m) => ({
    id: m.id,
    title: m.title,
    description: m.description ?? "",
    materials: m.materials ?? [],
  })),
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

/** Пул демо — как exam_practice_pool: завершённые тесты группы × дисциплины модуля. */
export function demoPool(db: Database, exam: Exam): ExamPool {
  const base = db.modules.find((m) => m.id === exam.moduleId);
  if (!base) return { topics: [], modules: [] };
  const keys = new Map(db.testKeys.map((k) => [k.questionId, k.correct]));
  const topics = db.tests
    .filter(
      (t) =>
        t.status === "Завершен" &&
        t.group === base.group &&
        t.subjectId === base.subjectId,
    )
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .map((t) => ({
      testId: t.id,
      title: t.title,
      questions: db.testQuestions
        .filter((q) => q.testId === t.id && keys.has(q.id))
        .sort((a, b) => a.position - b.position)
        .map<PoolQuestion>((q) => ({
          id: q.id,
          testId: t.id,
          position: q.position,
          text: q.text,
          options: q.options,
          correct: keys.get(q.id)!,
        })),
    }))
    .filter((t) => t.questions.length);
  const modules = db.modules
    .filter(
      (m) =>
        m.group === base.group && m.subjectId === base.subjectId && !m.hidden,
    )
    .sort((a, b) => a.position - b.position)
    .map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      materials: db.materials
        .filter((x) => x.moduleId === m.id)
        .map((x) => x.name)
        .sort(),
    }));
  return { topics, modules };
}

// ─── API ────────────────────────────────────────────────────────────────────

const client = () => createClient();

export const examsApi = {
  /** Все видимые экзамены по дате и времени (в демо — все, фильтрует экран). */
  async list(db: Database): Promise<Exam[]> {
    if (!isSupabaseConfigured) return sortExams(readDemo(db).exams);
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

  /** Пул подготовки: темы (завершённые тесты модуля) и модули. */
  async pool(db: Database, exam: Exam): Promise<ExamPool> {
    if (!isSupabaseConfigured) return demoPool(db, exam);
    if (!exam.moduleId) return { topics: [], modules: [] };
    const data = await run<PoolJson>(
      client().rpc("exam_practice_pool", { p_exam: exam.id }),
    );
    return mapPool(data);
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
      const questions = new Map(
        demoPool(db, exam)
          .topics.flatMap((t) => t.questions)
          .map((q) => [q.id, q]),
      );
      const results = Object.entries(answers)
        .filter(([q]) => questions.has(q))
        .map(([q, a]) => {
          const correct = questions.get(q)!.correct;
          return { q, a: [...new Set(a)].sort(), ok: isCorrect(a, correct), correct };
        });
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
      })),
    };
  },
};

export const isSchemaPending = (e: unknown) => e instanceof SchemaPendingError;
