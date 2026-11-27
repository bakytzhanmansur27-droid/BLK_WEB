import { expect, test } from "@playwright/test";
import { E2E } from "../seed";
import { E2E_EXAMS } from "../seed-exams";
import { accounts, adminDb, login } from "../helpers";

/**
 * Экзамены (телефон 390 px): студент видит только экзамены своей группы,
 * дни и отсчёт, длинные названия и аудитории целиком, последняя карточка не
 * под островом; режим «Экзамен» с таймером сохраняет попытку и даёт
 * готовность. Преподаватель создаёт экзамен своей группе. Без миграции на
 * стенде (сид не засеял экзамены) — пропуск.
 */
test.beforeEach(() => {
  test.skip(!accounts().exams, "на стенде нет таблицы exams — миграция 20261128120000 не применена");
});

test.afterAll(async () => {
  if (!accounts().exams) return;
  const db = adminDb();
  // Тренировки студента и экзамен преподавателя — убрать
  await db
    .from("exam_practice_attempts")
    .delete()
    .eq("student_id", E2E.students.me);
  await db.from("exams").delete().eq("subject", "E2E: экзамен преподавателя");
});

test("студент: «Расписание → Экзамены» — только своя группа, отсчёт, режим «Экзамен»", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await login(page, "student");
  await page.goto("/m/student#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();

  const panel = page.locator("#m-schedule-panel-exams");
  await test.step("свои экзамены по дням, чужой группы нет", async () => {
    await expect(panel.getByRole("heading", { name: "Понедельник, 14 декабря" })).toBeVisible();
    await expect(panel.getByRole("article", { name: "Численные методы" })).toBeVisible();
    // «**» вычищены при вводе
    await expect(panel.getByRole("article", { name: "Философия" })).toBeVisible();
    await expect(panel.getByText("**")).toHaveCount(0);
    await expect(panel.getByText(E2E_EXAMS.otherSubject)).toHaveCount(0);
  });

  await test.step("отсчёт на карточке", async () => {
    await expect(
      panel.getByRole("article", { name: "Численные методы" }).getByText(/^(через \d+ (день|дня|дней)|завтра \d\d:\d\d|сегодня \d\d:\d\d|идёт сейчас|прошёл)$/),
    ).toBeVisible();
  });

  await test.step("длинные название и аудитория — целиком, в пределах экрана", async () => {
    const card = panel.getByRole("article", { name: E2E_EXAMS.longSubject });
    await expect(card.getByText(E2E_EXAMS.longSubject, { exact: true })).toBeVisible();
    await expect(card.getByText(/Лаборатория мультимедиа и дизайна интерфейсов/)).toBeVisible();
    const box = await card.boundingBox();
    const width = page.viewportSize()!.width;
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  await test.step("последняя карточка не под нижним островом", async () => {
    const last = panel.getByRole("article").last();
    await last.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const card = await last.boundingBox();
    const island = await page.getByRole("navigation", { name: "Навигация" }).boundingBox();
    expect(card!.y + card!.height).toBeLessThanOrEqual(island!.y);
  });

  await test.step("подготовка: нет данных → «Экзамен» с таймером → готовность", async () => {
    await panel
      .getByRole("article", { name: E2E_EXAMS.algoSubject })
      .getByRole("button", { name: "Подготовиться" })
      .click();
    const prep = page.locator("[data-screen]:not([hidden])");
    await expect(prep.getByText("Пока нет данных")).toBeVisible();
    await expect(prep.getByText(E2E_EXAMS.practiceTitle)).toBeVisible();
    await prep.getByRole("button", { name: /^Экзамен/ }).click();
    const dialog = page.getByRole("dialog", { name: "Экзамен" });
    await expect(dialog.getByRole("timer")).toBeVisible();
    // Без подсказок: «Проверить» нет — только «Далее»
    await expect(dialog.getByRole("button", { name: "Проверить" })).toHaveCount(0);
    for (let i = 0; i < 4; i++) {
      await dialog.getByRole("radio").first().click();
      if (i < 3) await dialog.getByRole("button", { name: "Далее" }).click();
    }
    await dialog.getByRole("button", { name: /^Завершить/ }).click();
    await expect(dialog.getByText(/^Верно \d из 4$/)).toBeVisible();
    await dialog.getByRole("button", { name: "Готово" }).click();
    await expect(prep.locator("[data-readiness]")).not.toHaveAttribute("data-readiness", "none");
  });

  await test.step("попытка сохранена в базе", async () => {
    const { data } = await adminDb()
      .from("exam_practice_attempts")
      .select("mode, total")
      .eq("student_id", E2E.students.me);
    expect(data).toEqual(expect.arrayContaining([{ mode: "exam", total: 4 }]));
  });
});

test("преподаватель: добавляет экзамен своей группе", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "teacher");
  await page.goto("/teacher#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  await page.getByRole("button", { name: "Добавить экзамен" }).click();
  const dialog = page.getByRole("dialog", { name: "Добавить экзамен" });
  await dialog.getByLabel("Дисциплина").fill("**E2E: экзамен преподавателя**");
  await dialog.getByLabel("Дата").fill("2026-12-24");
  await dialog.getByLabel("Начало").fill("10:00");
  await dialog.getByLabel("Конец").fill("09:00");
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(dialog.getByText("Конец должен быть позже начала")).toBeVisible();
  await dialog.getByLabel("Конец").fill("11:30");
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("article", { name: "E2E: экзамен преподавателя" }),
  ).toBeVisible();
  const { data } = await adminDb()
    .from("exams")
    .select("subject, group_id, ends_at")
    .eq("subject", "E2E: экзамен преподавателя");
  expect(data).toEqual([
    { subject: "E2E: экзамен преподавателя", group_id: E2E.group, ends_at: "11:30:00" },
  ]);
});
