import { expect, test } from "@playwright/test";
import { E2E, journalWeekday } from "../seed";
import {
  accounts,
  expectDarkAndNotBlank,
  expectSignedOut,
  login,
} from "../helpers";

test("преподаватель (десктоп): вход → журнал → ведомость → проверка работы → создание теста", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const tabs = page.getByRole("tablist", { name: "Разделы кабинета" });
  const toast = (text: string | RegExp) =>
    page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

  await test.step("вход → /teacher", async () => {
    await login(page, "teacher");
    await expect(page).toHaveURL(/\/teacher/);
    await expectDarkAndNotBlank(page);
  });

  await test.step("часы браузера — будний день", async () => {
    // Журнал открывает пары «сегодня» по часам браузера: в выходные у
    // преподавателя пар нет. Часы — на будний день, согласованный с днём
    // сида (journalWeekday); таймеры идут как обычно, стоит только Date.
    // После входа: со стоящими часами не проходит невидимая проверка
    // Turnstile на форме входа (её iframe тоже получает эти часы).
    await page.clock.setFixedTime(
      journalWeekday(new Date(accounts().seededAt)),
    );
    await page.reload();
    await expect(tabs).toBeVisible();
  });

  await test.step("расписание: неделя по всем группам (/teacher#schedule)", async () => {
    await page.goto("/teacher#schedule");
    await expect(tabs.getByRole("tab", { name: "Расписание" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const panel = page.getByRole("tabpanel", { name: "Расписание" });
    // Сид: «Базы данных» Пн–Сб + «Алгоритмы»; число — не точное: импорт
    // расписания в тесте админа может добавить пары
    await expect(
      panel.getByText(/^\d+ пар\S* в неделю · \d+ групп/),
    ).toBeVisible();
    const monday = panel.getByRole("region", { name: "Понедельник" });
    await expect(monday.getByText(`Группа ${E2E.group}`).first()).toBeVisible();
    await expect(monday.getByText("Аудитория 101").first()).toBeVisible();
  });

  await test.step("журнал: статус и балл за занятие", async () => {
    await tabs.getByRole("tab", { name: "Журнал" }).click();
    const name = E2E.names.third;
    // Сохранить можно, только когда отмечены все
    await page
      .getByRole("button", { name: "Отметить всех присутствующими" })
      .filter({ visible: true })
      .click();
    await page
      .getByRole("radiogroup", { name: `Посещаемость: ${E2E.names.second}` })
      .filter({ visible: true })
      .getByRole("radio", { name: "Опоздал" })
      .click();
    await page
      .getByLabel(`Оценка: ${name}`)
      .filter({ visible: true })
      .fill("75");
    await page
      .getByRole("button", { name: "Сохранить журнал" })
      .filter({ visible: true })
      .click();
    await expect(
      page.getByText(/Сохранено в/).filter({ visible: true }),
    ).toBeVisible();
  });

  await test.step("ведомость: РК2", async () => {
    await tabs.getByRole("tab", { name: "Ведомость" }).click();
    // Такая же подпись — у выбора в «Модулях» (панель под hidden)
    await page
      .getByRole("tabpanel", { name: "Ведомость" })
      .getByLabel("Группа и дисциплина")
      .selectOption({ label: `${E2E.group} · Базы данных` });
    await page.getByLabel(`РК2: ${E2E.names.me}`).fill("81");
    await page.getByRole("button", { name: "Сохранить ведомость" }).click();
    await expect(toast("Ведомость сохранена")).toBeVisible();
  });

  await test.step("проверка работы: оценка и комментарий", async () => {
    await tabs.getByRole("tab", { name: "Модули" }).click();
    // Очередь «На проверке» под модулями
    const row = page.getByRole("row").filter({ hasText: E2E.names.second });
    await row.getByRole("button", { name: "Проверить" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Оценка (0–100)").fill("85");
    await dialog
      .getByLabel("Комментарий студенту")
      .fill("Хорошая структура, добавьте источники.");
    await dialog.getByRole("button", { name: "Принять с оценкой" }).click();
    await expect(dialog).toBeHidden();
    // Проверенная уходит из «На проверке» — в фильтре «Проверено»
    await page.getByRole("button", { name: /^Проверено/ }).click();
    await expect(row.getByRole("button", { name: "Изменить" })).toBeVisible();
    await expect(row).toContainText("85");
  });

  await test.step("создание теста: вопрос → опубликовать", async () => {
    await tabs.getByRole("tab", { name: "Тесты" }).click();
    await page.getByRole("button", { name: "Создать тест" }).click();
    const dialog = page.getByRole("dialog");
    const title = `E2E: нормальные формы ${Date.now() % 100000}`;
    await dialog.getByLabel("Название теста").fill(title);
    await dialog
      .getByLabel("Дисциплина")
      .selectOption({ label: "Базы данных" });
    await dialog
      .getByLabel("Текст вопроса 1")
      .fill("Какая нормальная форма устраняет транзитивные зависимости?");
    await dialog.getByLabel("Вопрос 1, вариант 1").fill("1НФ");
    await dialog.getByLabel("Вопрос 1, вариант 2").fill("3НФ");
    await dialog.getByLabel("Вариант 2 правильный").first().click();
    await dialog
      .getByRole("button", { name: "Опубликовать и запустить сессию" })
      .click();
    await expect(toast(/Тестовая сессия запущена/)).toBeVisible();
    await expect(
      page.getByText(title).filter({ visible: true }).first(),
    ).toBeVisible();
  });

  await test.step("выход", async () => {
    await page.locator("button[aria-haspopup=menu]").click();
    await page.getByRole("menuitem", { name: "Выйти" }).click();
    await expectSignedOut(page);
  });
});
