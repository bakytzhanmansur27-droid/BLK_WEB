import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/** Blink веб-кабинета: внутри /student, «Назад» — в Обзор, на /m/* не уводит. */
const composer = (page: Page) =>
  page.getByRole("textbox").filter({ visible: true });

async function expectOverview(page: Page) {
  await expect(page).toHaveURL(/\/student$/);
  await expect(
    page.getByRole("tab", { name: "Обзор", selected: true }),
  ).toBeVisible();
}

test("веб → Обзор → Blink → назад остаётся в /student", async ({ page }) => {
  await login(page, "student");
  await page.goto("/student");
  const tile = page.getByRole("button", { name: /Blink AI/ });
  await expect(tile.getByText("Ваш ассистент")).toBeVisible();
  await tile.click();

  await expect(page).toHaveURL(/\/student#blink$/);
  await expect(composer(page)).toBeVisible();
  // Колонка до 860 px по центру окна
  const column = await composer(page).evaluate((el) => {
    const box = (
      el.closest(".g-transparent") as HTMLElement
    ).getBoundingClientRect();
    return {
      width: box.width,
      left: box.left,
      right: document.documentElement.clientWidth - box.right,
    };
  });
  expect(column.width).toBe(860);
  expect(Math.abs(column.left - column.right)).toBeLessThanOrEqual(1);
  await expect(page.getByRole("tablist")).toBeHidden();

  await composer(page).fill("Какие у меня оценки?");
  await composer(page).press("Enter");
  await expect(page.getByText("Какие у меня оценки?").first()).toBeVisible();

  await page.getByRole("button", { name: "Назад" }).click();
  await expectOverview(page);

  await test.step("прямая ссылка: «Назад» — тоже в Обзор", async () => {
    await page.goto("/student#blink");
    await page.reload();
    await page.getByRole("button", { name: "Назад" }).click();
    await expectOverview(page);
  });
});
