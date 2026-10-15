/**
 * Подготовка сценариев перед ступенью (секретным ключом staging; вызывает
 * run.ts). Чистые функции (qrSlots, qrLessonRows, testRows) проверяет
 * load:check на PGlite.
 *
 * S2 «QR-волна»: окно отметки открыто 10 мин до начала и до конца пары по
 * звонкам учреждения (attendance_now(), Алматы). Чтобы волну можно было
 * запустить в любое дневное время, звонки учреждения НАГРУЗКИ сдвигаются:
 * 6-я пара начинается 5 мин назад (отметка — «присутствовал», опоздание —
 * позже 15 мин), у каждой группы в ней пара сегодня. Между ступенями
 * сессии закрываются, а сегодняшние отметки этих пар удаляются.
 * S3 «Тест»: перед ступенью — новые активные тесты групп (сдать можно один
 * раз), список — в .state/s3-tests.json.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Target } from "./config";
import { STATE_DIR } from "./config";
import type { LoadAccounts } from "./seed-core";
import {
  almatyDate,
  LOAD_INSTITUTION,
  SUBJECTS,
  weekday,
  type Row,
} from "./synthetic";

export const QR_SLOT = 5;

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Минуты от полуночи по Алматы. */
function almatyMinutes(d: Date) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Almaty",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(d)
    .split(":")
    .map(Number);
  return h * 60 + m;
}

/** 6 пар по 30 мин с переменами 5 мин; 6-я — с 5 мин назад, 80 мин. */
export function qrSlots(now: Date) {
  const start5 = almatyMinutes(now) - 5;
  const slots: { start: string; end: string }[] = [];
  let start = start5;
  slots.unshift({ start: hhmm(start), end: hhmm(start + 80) });
  for (let k = 4; k >= 0; k--) {
    const end = start - 5;
    start = end - 30;
    slots.unshift({ start: hhmm(start), end: hhmm(end) });
  }
  if (start < 0 || start5 + 80 > 23 * 60 + 59)
    throw new Error(
      "QR-волну запускайте днём (с 03:30 до 22:30 по Алматы): звонки не помещаются в сутки",
    );
  return slots;
}

/** Пары 6-го слота сегодня — по одной на группу, у разных преподавателей. */
export function qrLessonRows(
  acc: Pick<LoadAccounts, "groups" | "teachers">,
  now: Date,
): Row[] {
  const day = weekday(almatyDate(now));
  if (day > 5)
    throw new Error("В воскресенье пар нет — QR-волну запускайте Пн–Сб");
  return acc.groups.map((g, i) => ({
    institution_id: LOAD_INSTITUTION,
    id: randomUUID(),
    day,
    slot: QR_SLOT,
    group_id: g,
    subject_id: `LT-S${String((i % SUBJECTS) + 1).padStart(2, "0")}`,
    teacher_id: acc.teachers[i % acc.teachers.length].id,
    room_id: `LT-R${String(i + 1).padStart(4, "0")}`,
    type: "practice",
  }));
}

/** Новый активный тест группы: 10 вопросов, ключи. */
export function testRows(
  group: string,
  subject: string,
  teacher: string,
  now: Date,
) {
  const id = randomUUID();
  const questions = Array.from({ length: 10 }, (_, q) => ({
    institution_id: LOAD_INSTITUTION,
    id: randomUUID(),
    test_id: id,
    position: q,
    text: `Вопрос ${q + 1} нагрузочного теста`,
    options: ["A", "B", "C", "D"],
  }));
  return {
    test: {
      institution_id: LOAD_INSTITUTION,
      id,
      title: `Нагрузка ${now.toISOString().slice(0, 16)}`,
      subject_id: subject,
      group_id: group,
      teacher_id: teacher,
      time_limit_min: 30,
      status: "active",
      started_at: now.toISOString(),
    },
    questions,
    keys: questions.map((q, i) => ({
      institution_id: LOAD_INSTITUTION,
      question_id: q.id,
      correct_options: [i % 4],
    })),
  };
}

// ─── Staging ───────────────────────────────────────────────────────────────
export const admin = (t: Target): SupabaseClient =>
  createClient(t.supabaseUrl, t.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const must = <T>(
  r: { data: T; error: { message: string } | null },
  what: string,
) => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

export type QrPlan = { group: string; lesson: string; teacher: string }[];

/** Звонки + пары 6-го слота сегодня (существующие — переиспользуются). */
export async function prepareQr(
  t: Target,
  acc: LoadAccounts,
  now = new Date(),
): Promise<QrPlan> {
  const db = admin(t);
  must(
    await db
      .from("institution_settings")
      .update({ slots: qrSlots(now) })
      .eq("institution_id", LOAD_INSTITUTION),
    "звонки",
  );
  const day = weekday(almatyDate(now));
  const existing = must(
    await db
      .from("lessons")
      .select("id, group_id, teacher_id")
      .eq("institution_id", LOAD_INSTITUTION)
      .eq("day", day)
      .eq("slot", QR_SLOT),
    "пары",
  ) as { id: string; group_id: string; teacher_id: string }[];
  const have = new Set(existing.map((l) => l.group_id));
  const fresh = qrLessonRows(acc, now).filter(
    (l) => !have.has(l.group_id as string),
  );
  if (fresh.length) must(await db.from("lessons").insert(fresh), "новые пары");
  const all = [
    ...existing.map((l) => ({
      group: l.group_id,
      lesson: l.id,
      teacher: l.teacher_id,
    })),
    ...fresh.map((l) => ({
      group: l.group_id as string,
      lesson: l.id as string,
      teacher: l.teacher_id as string,
    })),
  ];
  writeFileSync(join(STATE_DIR, "s2-qr.json"), JSON.stringify(all));
  return all;
}

/** Между ступенями: закрыть сессии этих пар и снять сегодняшние отметки. */
export async function resetQr(t: Target, plan: QrPlan, now = new Date()) {
  const db = admin(t);
  const lessons = plan.map((p) => p.lesson);
  for (let i = 0; i < lessons.length; i += 200) {
    const part = lessons.slice(i, i + 200);
    must(
      await db.from("attendance_sessions").delete().in("lesson_id", part),
      "сессии",
    );
    must(
      await db
        .from("attendance")
        .delete()
        .in("lesson_id", part)
        .eq("date", almatyDate(now)),
      "отметки",
    );
  }
}

export type TestPlan = { group: string; test: string; questions: string[] }[];

/** Новые активные тесты групп перед ступенью S3. */
export async function prepareTests(
  t: Target,
  acc: LoadAccounts,
  groups: string[],
  now = new Date(),
): Promise<TestPlan> {
  const db = admin(t);
  const plan: TestPlan = [];
  const tests: Row[] = [];
  const questions: Row[] = [];
  const keys: Row[] = [];
  for (const g of groups) {
    const c = acc.teaching.find((x) => x.group === g)!;
    const r = testRows(g, c.subject, c.teacher, now);
    tests.push(r.test);
    questions.push(...r.questions);
    keys.push(...r.keys);
    plan.push({
      group: g,
      test: r.test.id,
      questions: r.questions.map((q) => q.id),
    });
  }
  must(await db.from("tests").insert(tests), "тесты");
  for (let i = 0; i < questions.length; i += 1000)
    must(
      await db.from("test_questions").insert(questions.slice(i, i + 1000)),
      "вопросы",
    );
  for (let i = 0; i < keys.length; i += 1000)
    must(
      await db.from("test_question_keys").insert(keys.slice(i, i + 1000)),
      "ключи",
    );
  writeFileSync(join(STATE_DIR, "s3-tests.json"), JSON.stringify(plan));
  return plan;
}

/** Учреждение №1 — данные продакшена (миграция 20261025120000_institutions). */
const FIRST_INSTITUTION = "00000000-0000-4000-8000-000000000001";

/**
 * Вторая линия защиты (после сверки адресов): в staging у учреждения №1 нет
 * студентов — миграции его только создают. Есть студенты — похоже на копию
 * продакшена или на сам продакшен: отказ.
 */
export async function assertLooksLikeStaging(t: Target) {
  if (t.kind === "local") return;
  const { count, error } = await admin(t)
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", FIRST_INSTITUTION);
  if (error)
    throw new Error(
      `проверка staging: ${error.message} — применены ли миграции?`,
    );
  if ((count ?? 0) > 0)
    throw new Error(
      `STOP: в базе ${count} студентов учреждения №1 — это похоже на продакшен. Нагрузка — только на пустой staging.`,
    );
}
