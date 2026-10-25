import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE } from "../config";
import { E2E } from "../seed";
import { adminDb, expectDarkAndNotBlank, login } from "../helpers";

/**
 * «Пройденные тесты»: преподаватель создаёт тест → студент сдаёт (с ошибкой) →
 * преподаватель завершает → студент открывает список и разбор с правильными
 * ответами → «К списку тестов»; уведомление открывает разбор своего теста.
 * Телефон — «Мои тесты» мобилки, десктоп — «Пройденные тесты» вкладки
 * «Тестирование».
 */
test("пройденные тесты: создание → сдача → завершение → список → разбор → уведомление", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const phone = info.project.name === "phone";
  const title = `E2E: разбор теста ${Date.now() % 100000}`;
  const question = "Какая нормальная форма устраняет транзитивные зависимости?";

  // Другие активные тесты группы (сид, тест из других сценариев) завершаем:
  // у студента остаётся один несданный — этот
  const db = adminDb();
  const { error } = await db
    .from("tests")
    .update({ status: "finished" })
    .eq("group_id", E2E.group)
    .eq("status", "active");
  if (error) throw new Error(`tests: ${error.message}`);

  const teacherContext = await browser.newContext({
    baseURL: E2E_BASE,
    viewport: { width: 1280, height: 800 },
    // Кабинет преподавателя — веб, даже когда проект — телефон
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    reducedMotion: "reduce",
  });
  const teacher = await teacherContext.newPage();

  await test.step("преподаватель создаёт и запускает тест", async () => {
    await login(teacher, "teacher");
    await expect(teacher).toHaveURL(/\/teacher/);
    await teacher
      .getByRole("tablist", { name: "Разделы кабинета" })
      .getByRole("tab", { name: "Тесты" })
      .click();
    await teacher.getByRole("button", { name: "Создать тест" }).click();
    const dialog = teacher.getByRole("dialog");
    await dialog.getByLabel("Название теста").fill(title);
    await dialog
      .getByLabel("Дисциплина")
      .selectOption({ label: "Базы данных" });
    await dialog.getByLabel("Текст вопроса 1").fill(question);
    await dialog.getByLabel("Вопрос 1, вариант 1").fill("1НФ");
    await dialog.getByLabel("Вопрос 1, вариант 2").fill("3НФ");
    await dialog.getByLabel("Вариант 2 правильный").first().click();
    await dialog
      .getByRole("button", { name: "Опубликовать и запустить сессию" })
      .click();
    await expect(
      teacher
        .locator("[data-sonner-toast]")
        .filter({ hasText: /Тестовая сессия запущена/ })
        .first(),
    ).toBeVisible();
  });

  await test.step("студент сдаёт тест с ошибкой", async () => {
    await login(page, "student");
    await expect(page).toHaveURL(phone ? /\/m\/student/ : /\/student/);
    await expectDarkAndNotBlank(page);
    if (phone) {
      await page.getByRole("button", { name: new RegExp(title) }).click();
    } else {
      await page
        .getByRole("button", { name: "Начать тест" })
        .filter({ visible: true })
        .click();
    }
    await expect(
      page.getByRole("heading", { name: question }).filter({ visible: true }),
    ).toBeVisible();
    await page.getByRole("radio", { name: /1НФ/ }).click();
    await page
      .getByRole("button", { name: "Завершить тест" })
      .filter({ visible: true })
      .first()
      .click();
    // Результат: 0 из 1, ключи закрыты до завершения теста
    await expect(
      page
        .getByText(/верно 0 из 1/i)
        .filter({ visible: true })
        .first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page
        .getByText(
          "Правильные ответы откроются, когда преподаватель завершит тест",
        )
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
  });

  await test.step("преподаватель завершает тест", async () => {
    const card = teacher.locator("li").filter({ hasText: title });
    await card.getByRole("button", { name: "Завершить сессию" }).click();
    await expect(
      card.getByRole("button", { name: "Завершить сессию" }),
    ).toBeHidden();
  });

  const reviewShown = async (p: Page) => {
    await expect(
      p.getByText(question).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      p
        .getByText(/Правильно:/)
        .filter({ visible: true })
        .first(),
    ).toContainText("3НФ");
  };

  await test.step("уведомление «Разбор теста открыт» открывает разбор этого теста", async () => {
    await page.goto(phone ? "/m/student" : "/student");
    await page
      .getByRole("button", { name: /^Уведомления/ })
      .filter({ visible: true })
      .first()
      .click();
    await page
      .getByText(title)
      .filter({ visible: true })
      .first()
      .click({ timeout: 30_000 });
    await reviewShown(page);
    await expect(
      page.getByText(title).filter({ visible: true }).first(),
    ).toBeVisible();
  });

  await test.step("список сдачи: «Мои тесты» / «Пройденные тесты» → разбор → «К списку тестов»", async () => {
    await page.goto(phone ? "/m/student" : "/student");
    if (phone) {
      await page
        .getByRole("navigation", { name: "Навигация" })
        .getByRole("button", { name: "Профиль" })
        .click();
      await page
        .getByRole("button", { name: /Мои тесты/ })
        .filter({ visible: true })
        .click();
    } else {
      await page.getByRole("tab", { name: /Тестирование/ }).click();
      await expect(
        page.getByRole("heading", { name: /Пройденные тесты/ }),
      ).toBeVisible();
    }
    const row = page
      .getByRole("button", { name: new RegExp(title) })
      .filter({ visible: true });
    await expect(row).toBeVisible();
    await expect(row).toContainText("0");
    await row.click();
    await reviewShown(page);

    await page
      .getByRole("button", { name: phone ? "Все мои тесты" : "К списку тестов" })
      .filter({ visible: true })
      .click();
    await expect(
      page
        .getByRole("button", { name: new RegExp(title) })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("button", { name: phone ? "Все мои тесты" : "К списку тестов" })
        .filter({ visible: true }),
    ).toHaveCount(0);
  });

  await teacherContext.close();
});
