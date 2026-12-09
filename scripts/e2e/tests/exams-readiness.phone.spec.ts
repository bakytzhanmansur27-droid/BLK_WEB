import { expect, test, type Locator } from "@playwright/test";
import { E2E } from "../seed";
import { E2E_EXAMS } from "../seed-exams";
import { E2E_EMAIL } from "../config";
import { accounts, adminDb, login, sessionClient } from "../helpers";

/**
 * Попытки подготовки — в базе, не в браузере: студент проходит «Тренировку»
 * и «Экзамен» на телефоне → строки в exam_practice_attempts → преподаватель в
 * другом контексте браузера видит ненулевую «Готовность группы». Плюс RLS с
 * настоящими сессиями: студент другой группы не видит чужие экзамены и
 * попытки, студент не создаёт / не меняет / не удаляет экзамены.
 */
test.beforeEach(() => {
  test.skip(!accounts().exams, "на стенде нет таблицы exams — миграция 20261128120000 не применена");
});

const cleanup = async () => {
  if (!accounts().exams) return;
  await adminDb()
    .from("exam_practice_attempts")
    .delete()
    .in("student_id", [E2E.students.me, E2E.students.second, E2E_EXAMS.otherStudent]);
};
test.beforeAll(cleanup);
test.afterAll(cleanup);

async function algoExamId(): Promise<string> {
  const { data } = await adminDb()
    .from("exams")
    .select("id")
    .eq("subject", E2E_EXAMS.algoSubject)
    .single();
  return (data as { id: string }).id;
}

/** Ответить на вопрос: правильно или нарочно неверно. */
async function answer(dialog: Locator, right: boolean) {
  const group = dialog.getByRole("radiogroup");
  const text = (await group.getAttribute("aria-label"))!;
  const correct = E2E_EXAMS.answers[text];
  expect(correct, `ответ на «${text}»`).toBeTruthy();
  const options = group.getByRole("radio");
  if (right) await options.filter({ hasText: correct }).first().click();
  else await options.filter({ hasNotText: correct }).first().click();
}

test("студент тренируется → попытки в базе → преподаватель видит готовность группы", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await login(page, "student");
  await page.goto("/m/student#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  await page
    .locator("#m-schedule-panel-exams")
    .getByRole("article", { name: E2E_EXAMS.algoSubject })
    .getByRole("button", { name: "Подготовиться" })
    .click();
  const prep = page.locator("[data-screen]:not([hidden]):not([data-nav-leaving])");
  await expect(prep.locator("[data-readiness]")).toHaveAttribute("data-readiness", "none");

  await test.step("«Тренировка»: 1 верный из 4, ответ видно сразу", async () => {
    await prep.getByRole("button", { name: /^Тренировка/ }).click();
    const dialog = page.getByRole("dialog", { name: "Тренировка" });
    for (let i = 0; i < 4; i++) {
      await answer(dialog, i === 0);
      await dialog.getByRole("button", { name: "Проверить" }).click();
      await expect(dialog.getByRole("status")).toBeVisible();
      if (i < 3) await dialog.getByRole("button", { name: "Далее" }).click();
    }
    await dialog.getByRole("button", { name: /^Завершить/ }).click();
    await expect(dialog.getByText("Верно 1 из 4")).toBeVisible();
    await dialog.getByRole("button", { name: "Готово" }).click();
    await expect(prep.locator("[data-readiness]")).toHaveAttribute("data-readiness", "25");
  });

  await test.step("«Экзамен»: 2 верных из 4, таймер, без подсказок", async () => {
    await prep.getByRole("button", { name: /^Экзамен/ }).click();
    const dialog = page.getByRole("dialog", { name: "Экзамен" });
    await expect(dialog.getByRole("timer")).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await answer(dialog, i < 2);
      if (i < 3) await dialog.getByRole("button", { name: "Далее" }).click();
    }
    await dialog.getByRole("button", { name: /^Завершить/ }).click();
    await expect(dialog.getByText("Верно 2 из 4")).toBeVisible();
    await dialog.getByRole("button", { name: "Готово" }).click();
    await expect(prep.locator("[data-readiness]")).toHaveAttribute("data-readiness", "50");
  });

  await test.step("строки — в exam_practice_attempts (не в браузере)", async () => {
    const { data } = await adminDb()
      .from("exam_practice_attempts")
      .select("mode, correct, total, score")
      .eq("student_id", E2E.students.me)
      .order("finished_at");
    expect(data).toEqual([
      { mode: "training", correct: 1, total: 4, score: 25 },
      { mode: "exam", correct: 2, total: 4, score: 50 },
    ]);
    const demo = await page.evaluate(() => localStorage.getItem("blk-exams-demo"));
    expect(demo).toBeNull();
  });

  await test.step("преподаватель (другой контекст): ненулевая готовность группы", async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const teacher = await context.newPage();
    await login(teacher, "teacher");
    await teacher.goto("/teacher#schedule");
    await teacher.getByRole("tab", { name: "Экзамены" }).click();
    await teacher
      .getByRole("article", { name: E2E_EXAMS.algoSubject })
      .getByRole("button", { name: "Готовность группы" })
      .click();
    const stats = teacher.locator("[data-group-readiness]");
    await expect(stats).toBeVisible();
    await expect(stats.getByText("1 / 3")).toBeVisible();
    await expect(stats.getByText("50", { exact: true })).toBeVisible();
    await expect(stats.getByText("50%", { exact: true })).toBeVisible();
    const dialog = teacher.getByRole("dialog");
    await expect(dialog.getByText(E2E_EXAMS.algoTopic, { exact: true })).toBeVisible();
    await expect(dialog.getByText("слабая у 1")).toBeVisible();
    await expect(dialog.getByText("Не начинали: 2")).toBeVisible();
    await expect(dialog.getByText(E2E.names.second)).toBeVisible();
    await expect(dialog.getByText(E2E.names.third)).toBeVisible();
    await teacher.screenshot({
      path: "docs/design/screens/exams/teacher-readiness-live.png",
    });
    await context.close();
  });
});

test("RLS: чужая группа и запись экзаменов студентом — настоящими сессиями", async () => {
  const examId = await algoExamId();
  // Попытка однокурсника (как от submit_exam_practice) — студенту её не видно
  const db = adminDb();
  const { data: other } = await db
    .from("exams")
    .select("id")
    .eq("group_id", E2E_EXAMS.otherGroup)
    .single();
  await db.from("exam_practice_attempts").insert({
    institution_id: (await db.from("exams").select("institution_id").eq("id", examId).single()).data!.institution_id,
    exam_id: examId,
    student_id: E2E.students.second,
    mode: "exam",
    correct: 3,
    total: 4,
    score: 75,
  });

  const me = await sessionClient(E2E_EMAIL.student);
  const mine = await me.from("exams").select("id, group_id");
  expect(mine.error).toBeNull();
  expect(new Set(mine.data!.map((e) => e.group_id))).toEqual(new Set([E2E.group]));
  expect(mine.data!.some((e) => e.id === (other as { id: string }).id)).toBe(false);
  // Чужая готовность: попытки однокурсника не видны
  const attempts = await me.from("exam_practice_attempts").select("student_id");
  expect(attempts.data!.every((a) => a.student_id === E2E.students.me)).toBe(true);
  // Записи экзаменов студентом — нет
  const ins = await me
    .from("exams")
    .insert({ group_id: E2E.group, subject: "Взлом", date: "2026-12-30", starts_at: "09:00", ends_at: "10:00" })
    .select("id");
  expect(ins.error ?? ins.data?.length === 0).toBeTruthy();
  const upd = await me.from("exams").update({ room: "взлом" }).eq("id", examId).select("id");
  expect(upd.error ? 0 : upd.data!.length).toBe(0);
  const del = await me.from("exams").delete().eq("id", examId).select("id");
  expect(del.error ? 0 : del.data!.length).toBe(0);
  const direct = await me.from("exam_practice_attempts").insert({
    exam_id: examId,
    student_id: E2E.students.me,
    mode: "exam",
    correct: 4,
    total: 4,
    score: 100,
  });
  expect(direct.error).not.toBeNull();

  const far = await sessionClient(E2E_EXAMS.otherEmail);
  const farExams = await far.from("exams").select("id, group_id");
  expect(farExams.data!.map((e) => e.group_id)).toEqual([E2E_EXAMS.otherGroup]);
  const farAttempts = await far.from("exam_practice_attempts").select("id");
  expect(farAttempts.data).toEqual([]);
  const farPool = await far.rpc("exam_practice_pool", { p_exam: examId });
  expect(farPool.error?.message).toMatch(/не найден/);
  const farSubmit = await far.rpc("submit_exam_practice", {
    p_exam: examId,
    p_mode: "exam",
    p_answers: {},
  });
  expect(farSubmit.error?.message).toMatch(/не найден/);
});
