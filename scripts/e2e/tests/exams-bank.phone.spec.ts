import { expect, test } from "@playwright/test";
import { E2E } from "../seed";
import { E2E_EXAMS, PHILOSOPHY } from "../seed-exams";
import { E2E_EMAIL } from "../config";
import { accounts, adminDb, login, sessionClient } from "../helpers";

/**
 * Банк вопросов глазами студента (390 px): опубликованная «Философия» — 20
 * вопросов по темам, «Тренировка» проверяет ответ в базе и показывает
 * пояснение; черновик «Цифровых технологий» — «Преподаватель ещё не загрузил
 * материалы», режимов нет; преподаватель видит «Готовность группы». RLS
 * настоящими сессиями: студент не читает банк и ключи, студент другой группы
 * не видит ни опубликованный банк, ни черновик чужой группы.
 */
test.beforeEach(() => {
  test.skip(!accounts().examBank, "на стенде нет таблицы exam_banks — миграция 20261130120000 не применена");
});

const cleanup = async () => {
  if (!accounts().examBank) return;
  await adminDb().from("exam_practice_attempts").delete().eq("student_id", E2E.students.me);
};
test.beforeAll(cleanup);
test.afterAll(cleanup);

async function examId(subject: string) {
  const { data } = await adminDb().from("exams").select("id").eq("subject", subject).single();
  return (data as { id: string }).id;
}

test("студент: тренировка по банку с пояснениями, черновик не виден, преподаватель видит готовность", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await login(page, "student");
  await page.goto("/m/student#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  const panel = page.locator("#m-schedule-panel-exams");

  await test.step("черновик: материалов нет, режимов нет", async () => {
    await panel
      .getByRole("article", { name: E2E_EXAMS.draftSubject })
      .getByRole("button", { name: "Подготовиться" })
      .click();
    const prep = page.locator("[data-screen]:not([hidden]):not([data-nav-leaving])");
    await expect(prep.getByText(/Преподаватель ещё не загрузил материалы/)).toBeVisible();
    await expect(prep.getByRole("button", { name: /^Тренировка/ })).toHaveCount(0);
    await page.screenshot({ path: "docs/design/screens/exams/student-bank-draft-390.png" });
    // Экран подготовки — внутри мобилки, без записи в историю: «Назад» в шапке
    await page.getByRole("button", { name: "Назад" }).filter({ visible: true }).first().click();
  });

  await test.step("опубликовано: темы и «Тренировка» с пояснением", async () => {
    await panel
      .getByRole("article", { name: E2E_EXAMS.philosophySubject })
      .getByRole("button", { name: "Подготовиться" })
      .click();
    const prep = page.locator("[data-screen]:not([hidden]):not([data-nav-leaving])");
    await expect(prep.getByText("Онтология", { exact: true })).toBeVisible();
    await expect(prep.getByText("Этика", { exact: true })).toBeVisible();
    await expect(prep.getByText(/Предложено ИИ/)).toHaveCount(0);
    await page.screenshot({ path: "docs/design/screens/exams/student-bank-published-390.png" });
    await prep.getByRole("button", { name: /^Тренировка/ }).click();
    const dialog = page.getByRole("dialog", { name: "Тренировка" });
    await dialog.getByRole("radio", { name: /^10 вопросов/ }).click();
    await dialog.getByRole("button", { name: "Начать" }).click();
    // Неверный ответ на первый вопрос → правильный зелёным и пояснение, если есть
    const group = dialog.getByRole("radiogroup");
    const text = (await group.getAttribute("aria-label"))!;
    const row = PHILOSOPHY.find((p) => p[1] === text)!;
    expect(row, `вопрос «${text}» из банка`).toBeTruthy();
    const wrong = row[2].findIndex((_, i) => i !== row[3]);
    // Варианты перемешаны (shuffle_options) — неверный ищем по тексту
    await group.getByRole("radio").filter({ hasText: row[2][wrong] }).first().click();
    await dialog.getByRole("button", { name: "Проверить" }).click();
    await expect(dialog.getByText("Неверно — правильный вариант отмечен зелёным")).toBeVisible();
    if (row[4]) await expect(dialog.locator("[data-explanation]")).toHaveText(row[4]);
    await dialog.getByRole("button", { name: /^Завершить/ }).first().click();
    await expect(dialog.getByText(/^Верно 0 из 1$/)).toBeVisible();
    await dialog.getByRole("button", { name: "Готово" }).click();
  });

  await test.step("преподаватель видит «Готовность группы»", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const teacher = await context.newPage();
    await login(teacher, "teacher");
    await teacher.goto("/teacher#schedule");
    await teacher.getByRole("tab", { name: "Экзамены" }).click();
    await teacher
      .getByRole("article", { name: E2E_EXAMS.philosophySubject })
      .getByRole("button", { name: "Готовность группы" })
      .click();
    const stats = teacher.locator("[data-group-readiness]");
    await expect(stats).toBeVisible();
    await expect(stats.getByText("1 / 3")).toBeVisible();
    await context.close();
  });
});

test("RLS: студент не читает банк и ключи; другая группа не видит банк и черновик", async () => {
  const philosophy = await examId(E2E_EXAMS.philosophySubject);
  const draft = await examId(E2E_EXAMS.draftSubject);
  const other = await examId(E2E_EXAMS.otherSubject);

  const me = await sessionClient(E2E_EMAIL.student);
  expect((await me.from("exam_banks").select("id")).data).toEqual([]);
  expect((await me.from("exam_bank_questions").select("id, correct")).data).toEqual([]);
  const pool = await me.rpc("exam_practice_pool", { p_exam: philosophy });
  expect(pool.error).toBeNull();
  const questions = (pool.data as { questions: Record<string, unknown>[] }).questions;
  expect(questions).toHaveLength(E2E_EXAMS.philosophyCount);
  expect(questions.every((q) => !("correct" in q) && !("explanation" in q) && !("answer_source" in q))).toBe(true);
  const draftPool = await me.rpc("exam_practice_pool", { p_exam: draft });
  expect(draftPool.data).toMatchObject({ published: false, questions: [] });
  expect((await me.rpc("exam_practice_pool", { p_exam: other })).error?.message).toMatch(/не найден/);
  expect((await me.rpc("exam_bank_editor", { p_exam: philosophy })).data).toBe(false);

  const far = await sessionClient(E2E_EXAMS.otherEmail);
  expect((await far.rpc("exam_practice_pool", { p_exam: philosophy })).error?.message).toMatch(/не найден/);
  expect((await far.rpc("exam_practice_pool", { p_exam: draft })).error?.message).toMatch(/не найден/);
  const own = await far.rpc("exam_practice_pool", { p_exam: other });
  expect((own.data as { questions: unknown[] }).questions).toHaveLength(1);
  const check = await far.rpc("check_exam_answer", {
    p_exam: philosophy,
    p_question: (questions[0] as { id: string }).id,
    p_answer: 0,
  });
  expect(check.error?.message).toMatch(/не найден/);
});
