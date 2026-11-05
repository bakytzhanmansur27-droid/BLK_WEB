import { expect, test } from "@playwright/test";
import { E2E_EMAIL } from "../config";
import { accounts } from "../helpers";

/**
 * Базовый сценарий на казахском: экран входа, вход, Главная, смена языка.
 * Нужна миграция 20261117120000_locale: без неё выбор живёт только в куке.
 */
test.afterEach(async ({ page }) => {
  // Аккаунт общий для сценариев: возвращаем русский
  await page.getByRole("radio", { name: "Русский" }).click().catch(() => {});
});

test("вход и Главная на казахском, смена языка сохраняется", async ({
  page,
  context,
}) => {
  await page.goto("/login");
  await page.getByRole("radio", { name: "Қазақша" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");
  await expect(page.getByRole("button", { name: "Жүйеге кіру" })).toBeVisible();
  expect((await context.cookies()).some((c) => c.name === "blk_locale")).toBe(
    true,
  );

  await page.getByLabel("Логин немесе email").fill(E2E_EMAIL.student);
  await page
    .getByLabel("Құпиясөз", { exact: true })
    .fill(accounts().password);
  await page.getByRole("button", { name: "Жүйеге кіру" }).click();
  await page.waitForURL(/\/m\/student/, { timeout: 45_000 });
  await expect(page.getByRole("button", { name: "Басты бет" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");

  // Перезагрузка: язык не теряется, адрес тот же
  const address = page.url();
  await page.reload();
  await expect(page.getByRole("button", { name: "Басты бет" })).toBeVisible();
  expect(page.url()).toBe(address);

  await page.getByRole("button", { name: "Профиль" }).click();
  await page.getByRole("button", { name: "Баптаулар" }).click();
  await page.getByRole("radio", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
});
