import "server-only";

import { institution, setActiveInstitution } from "@/lib/data/institution";
import { mapDatabase, type Rows } from "@/lib/data/supabase-map";
import { SNAPSHOT_KEYS, type SnapshotKey } from "@/lib/data/snapshot-prefetch";
import { logError } from "@/lib/supabase/errors";
import type { requireRole } from "@/lib/supabase/route-auth";
import {
  studentPlatformContext,
  teacherPlatformContext,
} from "./platform-context";
import { blinkBankSelection, examsContext } from "./exams-context";
import { loadBankKeys } from "@/lib/exams/bank-blink-server";
import { mapExam, mapPool, type ExamRow, type PoolJson } from "@/lib/exams/client-map";
import { daysUntil } from "@/lib/exams/exams";
import type { ExamPool, PracticeAttempt } from "@/lib/exams/readiness";

type Supabase = Extract<
  Awaited<ReturnType<typeof requireRole>>,
  { ok: true }
>["supabase"];

/**
 * Таблицы, которые не нужны контексту Blink или не должны в него попасть:
 * вопросы и ключи тестов, личные данные (ИИН, телефоны, основа обучения),
 * журнал, лента, объявления, заявки. RLS их студенту и так не отдаёт —
 * не просим вовсе.
 */
const SKIP: SnapshotKey[] = [
  "testQuestions",
  "testKeys",
  "studentPrivate",
  "teacherPrivate",
  "studentFunding",
  "audit",
  "inbox",
  "notifications",
  "deanRequests",
  "materials",
  "moduleVideos",
  "curriculum",
  "departments",
];
const KEYS = SNAPSHOT_KEYS.filter((k) => !SKIP.includes(k));

/**
 * Данные платформы для Blink — buildStudentContext / buildTeacherContext:
 * снимок кабинета (RPC cabinet_snapshot) под сессией самого пользователя —
 * RLS отдаёт только его данные, — затем platform-context.ts. Один раз на
 * запрос. null — данных нет (запись не привязана, сбой, функции в базе
 * нет): Blink отвечает без них.
 */
export async function buildPlatformContext(
  supabase: Supabase,
  role: "student" | "teacher",
  profileId: string,
  now = new Date(),
  /** Вопрос про экзамены: добавить блок «Экзамены» (только студенту) */
  exams?: { question: string },
): Promise<string | null> {
  try {
    const [snapshot, person, examsBlock] = await Promise.all([
      supabase.rpc("cabinet_snapshot", { p_keys: KEYS }),
      supabase
        .from(role === "student" ? "students" : "teachers")
        .select("id")
        .eq("profile_id", profileId)
        .maybeSingle(),
      role === "student" && exams
        ? loadExamsBlock(supabase, exams.question, now)
        : Promise.resolve(null),
    ]);
    if (snapshot.error || person.error) {
      logError("blink: platform context", snapshot.error ?? person.error);
      return null;
    }
    const id = (person.data as { id?: string } | null)?.id;
    if (!id) return null;
    const data = (snapshot.data ?? {}) as Partial<Rows>;
    const rows = Object.fromEntries(
      SNAPSHOT_KEYS.map((k) => [k, (data as Record<string, unknown>)[k] ?? []]),
    ) as unknown as Rows;
    const db = mapDatabase(rows);
    // Звонки и шкала учреждения — для slots() и оценок. Настройки — общие на
    // процесс: ставим и возвращаем синхронно, без await между ними
    const before = institution();
    setActiveInstitution(db.institution);
    try {
      const base =
        role === "student"
          ? studentPlatformContext(db, id, now)
          : teacherPlatformContext(db, id, now);
      return examsBlock ? `${base}
${examsBlock}` : base;
    } finally {
      setActiveInstitution(before);
    }
  } catch (e) {
    logError("blink: platform context", e);
    return null;
  }
}

/** Сколько пулов подготовки просить (ближайшие экзамены). */
const POOLS_MAX = 5;

/**
 * Блок «Экзамены» (exams-context.ts): экзамены своей группы, свои
 * тренировки и пулы подготовки ближайших — под сессией студента (RLS и
 * exam_practice_pool: опубликованный банк без ключей). Ключи и пояснения —
 * только выбранных вопросов экзамена в фокусе (blinkBankSelection,
 * loadBankKeys). Таблиц нет (код раньше миграции) или сбой — null.
 */
async function loadExamsBlock(
  supabase: Supabase,
  question: string,
  now: Date,
): Promise<string | null> {
  try {
    const [examRows, attemptRows] = await Promise.all([
      supabase
        .from("exams")
        .select(
          "id, institution_id, group_id, subject, module_id, kind, format, date, starts_at, ends_at, building, room, room_type, teacher_id, teacher_name, note",
        )
        .order("date")
        .order("starts_at")
        .limit(200),
      supabase
        .from("exam_practice_attempts")
        .select("id, exam_id, student_id, mode, answers, correct, total, score, finished_at")
        .order("finished_at")
        .limit(500),
    ]);
    if (examRows.error) {
      logError("blink: exams context", examRows.error);
      return null;
    }
    const rows = (examRows.data ?? []) as (ExamRow & { institution_id: string })[];
    const exams = rows.map(mapExam);
    const attempts: PracticeAttempt[] = (
      (attemptRows.data ?? []) as {
        id: string;
        exam_id: string;
        student_id: string;
        mode: PracticeAttempt["mode"];
        answers: PracticeAttempt["answers"];
        correct: number;
        total: number;
        score: number;
        finished_at: string;
      }[]
    ).map((r) => ({
      id: r.id,
      examId: r.exam_id,
      studentId: r.student_id,
      mode: r.mode,
      answers: Array.isArray(r.answers) ? r.answers : [],
      correct: r.correct,
      total: r.total,
      score: r.score,
      finishedAt: r.finished_at,
    }));
    const withModule = exams
      .filter((e) => daysUntil(e.date, now) >= 0)
      .slice(0, POOLS_MAX);
    const pools: Record<string, ExamPool> = {};
    await Promise.all(
      withModule.map(async (e) => {
        const { data, error } = await supabase.rpc("exam_practice_pool", {
          p_exam: e.id,
        });
        if (!error) pools[e.id] = mapPool(data as PoolJson);
      }),
    );
    const selection = blinkBankSelection({ exams, pools, attempts, question, now });
    const institutionId = rows.find((r) => r.id === selection?.examId)?.institution_id;
    const keys =
      selection && institutionId
        ? await loadBankKeys(institutionId, selection.examId, [
            ...selection.mistakes,
            ...selection.quiz,
          ])
        : {};
    return examsContext({ exams, pools, attempts, question, now, keys });
  } catch (e) {
    logError("blink: exams context", e);
    return null;
  }
}
