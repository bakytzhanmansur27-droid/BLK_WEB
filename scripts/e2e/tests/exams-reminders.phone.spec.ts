import { expect, test } from "@playwright/test";
import { E2E } from "../seed";
import { E2E_EXAMS } from "../seed-exams";
import { accounts, adminDb } from "../helpers";

/**
 * Напоминания об экзаменах на TEST (notify_exam_reminders, как pg_cron
 * inbox-maintenance): за 3 дня и за 1 день — только студентам группы
 * экзамена, один раз на экзамен и срок (повторный запуск не дублирует), не
 * за 2 дня, не для прошедших, не преподавателю, не студенту другой группы.
 * Даты экзаменов сдвигаются на время теста и возвращаются.
 */
test.beforeEach(() => {
  test.skip(!accounts().exams, "на стенде нет таблицы exams — миграция 20261128120000 не применена");
});

const almatyDate = (days: number) =>
  new Date(Date.now() + 5 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);

type Row = { id: string; subject: string; date: string; group_id: string };

test("напоминания: 3 дня и 1 день, только своей группе, без дублей", async () => {
  const db = adminDb();
  const { data } = await db.from("exams").select("id, subject, date, group_id");
  const exams = (data ?? []) as Row[];
  const by = (subject: string) => exams.find((e) => e.subject === subject)!;
  const in3 = by("Численные методы");
  const in1 = by("Философия");
  const in2 = by("Цифровые технологии");
  const past = by("Физическая культура");
  const other = by(E2E_EXAMS.otherSubject);
  const moved = [in3, in1, in2, past, other];
  const before = new Map(moved.map((e) => [e.id, e.date]));
  const a = accounts();
  const { data: otherStudent } = await db
    .from("students")
    .select("profile_id")
    .eq("id", E2E_EXAMS.otherStudent)
    .single();
  const otherUid = (otherStudent as { profile_id: string }).profile_id;
  const people = [a.uids.student, a.uids.teacher, otherUid];

  try {
    const set = (e: Row, days: number) =>
      db.from("exams").update({ date: almatyDate(days) }).eq("id", e.id);
    await Promise.all([set(in3, 3), set(in1, 1), set(in2, 2), set(past, -3), set(other, 3)]);
    await db.from("inbox").delete().in("profile_id", people).eq("kind", "exam");

    for (let run = 0; run < 2; run++) {
      const r = await db.rpc("notify_exam_reminders");
      expect(r.error).toBeNull();
    }

    const { data: rows } = await db
      .from("inbox")
      .select("profile_id, title, ref")
      .in("profile_id", people)
      .eq("kind", "exam");
    const list = (rows ?? []) as { profile_id: string; title: string; ref: { examId?: string } }[];
    const of = (uid: string) => list.filter((r) => r.profile_id === uid);

    // Студент E2E-1: ровно два — через 3 дня и завтра, по одному
    expect(of(a.uids.student).map((r) => r.title).sort()).toEqual([
      "Экзамен завтра: Философия",
      "Экзамен через 3 дня: Численные методы",
    ]);
    expect(of(a.uids.student).every((r) => [in3.id, in1.id].includes(r.ref.examId!))).toBe(true);
    // Студент другой группы — только свой экзамен
    expect(of(otherUid).map((r) => r.ref.examId)).toEqual([other.id]);
    // Преподавателю напоминания не идут
    expect(of(a.uids.teacher)).toEqual([]);
    // Однокурсники без аккаунта — не получают (нет профиля); прошедшие и «через 2 дня» — нет
    expect(list.some((r) => [past.id, in2.id].includes(r.ref.examId!))).toBe(false);
  } finally {
    await Promise.all(
      moved.map((e) => db.from("exams").update({ date: before.get(e.id) }).eq("id", e.id)),
    );
    await db.from("inbox").delete().in("profile_id", people).eq("kind", "exam");
  }
  expect(E2E.group).toBe(in3.group_id);
});
