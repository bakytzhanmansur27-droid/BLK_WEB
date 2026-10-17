import { expect, test } from "@playwright/test";
import { expectDarkAndNotBlank, login } from "../helpers";

test("офлайн (телефон): плашка «Нет соединения», Blink — понятный ответ, после сети — снова онлайн", async ({
  page,
  context,
}) => {
  await login(page, "student");
  await expect(page.getByText("онлайн")).toBeVisible();

  await context.setOffline(true);
  await expect(
    page.getByText("Нет соединения — показаны последние сохраненные данные"),
  ).toBeVisible();
  await expectDarkAndNotBlank(page);

  // Blink без сети: экран открыт заранее (переход между страницами без
  // сети не работает — сервис-воркера для страниц нет), вопрос к ИИ —
  // «попробуй позже», не белый экран
  await context.setOffline(false);
  await page.goto("/m/student/blink");
  await expect(page.getByLabel("Вопрос для Blink")).toBeVisible();
  await context.setOffline(true);
  await page.getByLabel("Вопрос для Blink").fill("Что такое рекурсия?");
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText(/попробуй позже/).first()).toBeVisible({
    timeout: 40_000,
  });
  await expectDarkAndNotBlank(page);

  await context.setOffline(false);
  await page.goto("/m/student");
  await expect(page.getByText("онлайн")).toBeVisible();
});
