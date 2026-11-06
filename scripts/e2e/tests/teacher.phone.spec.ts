import { expect, test } from "@playwright/test";
import { E2E } from "../seed";
import {
  expectBlinkInApp,
  expectDarkAndNotBlank,
  expectSignedOut,
  login,
} from "../helpers";

test("преподаватель (телефон): вход → Сегодня → Blink → журнал → проверка → выход", async ({
  page,
}) => {
  const nav = page.getByRole("navigation", { name: "Навигация" });
  await login(page, "teacher");
  await expect(page).toHaveURL(/\/m\/teacher/);
  await expectDarkAndNotBlank(page);

  // Остров: те же пять колонок, что у студента
  await expect(
    nav.getByRole("button").evaluateAll((buttons) =>
      buttons.map(
        (b) => b.querySelector("[data-island-label]")?.textContent ?? "",
      ),
    ),
  ).resolves.toEqual(["Главная", "Уведомления", "QR", "Журнал", "Настройки"]);

  await expectBlinkInApp(page, "/m/teacher");

  // «Вся неделя» на «Сегодня» → «Расписание»: свои пары на неделю (число не
  // точное — импорт расписания в тесте админа может добавить пары)
  await page
    .getByRole("button", { name: "Вся неделя", exact: true })
    .filter({ visible: true })
    .click();
  await expect(
    page
      .getByText(/^\d+ пар\S* в неделю · \d+ групп/)
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page
      .getByText(`Группа ${E2E.group}`, { exact: false })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();

  await nav.getByRole("button", { name: "Журнал" }).click();
  await expect(
    page.getByText(E2E.names.third).filter({ visible: true }).first(),
  ).toBeVisible();

  // Проверка и Профиль — плитки на главном экране, не в острове
  await nav.getByRole("button", { name: "Главная" }).click();
  await page.getByRole("button", { name: /^Проверка/ }).click();
  await expect(
    page.getByText(E2E.essayTitle).filter({ visible: true }).first(),
  ).toBeVisible();

  await nav.getByRole("button", { name: "Главная" }).click();
  await page.getByRole("button", { name: /^Профиль/ }).first().click();
  await page
    .getByRole("button", { name: "Выйти" })
    .filter({ visible: true })
    .click();
  await expectSignedOut(page);
});
