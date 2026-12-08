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
  // Чат на всю ширину справа от панели чатов, поле ввода — не шире 760 px
  const panel = page.getByRole("navigation", { name: "Чаты" });
  await expect(panel).toBeVisible();
  const layout = await composer(page).evaluate((el) => {
    const chat = (el.closest(".g-transparent") as HTMLElement).getBoundingClientRect();
    const field = (el.closest("[data-blink-composer]") as HTMLElement).getBoundingClientRect();
    const side = document.querySelector("[data-blink-panel]")!.getBoundingClientRect();
    return {
      chatLeft: chat.left,
      chatRight: document.documentElement.clientWidth - chat.right,
      panelRight: side.right,
      field: field.width,
    };
  });
  expect(layout.chatLeft).toBe(layout.panelRight);
  expect(layout.chatRight).toBe(0);
  expect(layout.field).toBeLessThanOrEqual(760);
  await expect(page.getByRole("tablist")).toBeHidden();

  await composer(page).fill("Какие у меня оценки?");
  await composer(page).press("Enter");
  await expect(page.getByText("Какие у меня оценки?").first()).toBeVisible();

  await test.step("история чатов: чат в панели, «Новый чат» — пустой, назад к прежнему", async () => {
    const row = panel.getByRole("button", { name: "Какие у меня оценки?" });
    await expect(row).toHaveAttribute("aria-current", "page");
    await panel.getByRole("button", { name: "Новый чат" }).click();
    await expect(row).not.toHaveAttribute("aria-current", "page");
    await expect(page.locator("[data-blink-empty]")).toBeVisible();
    await row.click();
    await expect(page.getByText("Какие у меня оценки?").nth(1)).toBeVisible();
  });

  await page.getByRole("button", { name: "Назад" }).click();
  await expectOverview(page);

  await test.step("прямая ссылка: «Назад» — тоже в Обзор", async () => {
    await page.goto("/student#blink");
    await page.reload();
    await page.getByRole("button", { name: "Назад" }).click();
    await expectOverview(page);
  });
});
