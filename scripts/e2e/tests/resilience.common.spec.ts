import { expect, test, type Page } from "@playwright/test";
import {
  expectDarkAndNotBlank,
  login,
  setMaintenance,
  supabaseOrigin,
} from "../helpers";

/**
 * Общее для телефона и десктопа: тёмная тема при светлой ОС, техработы,
 * недоступная база и медленная сеть — понятные сообщения, без белого экрана.
 */
const cabinet = (page: Page) =>
  page.viewportSize()!.width < 500 ? "/m/student" : "/student";

test("тёмная тема: /login при светлой теме ОС", async ({ page }) => {
  await page.goto("/login");
  await expectDarkAndNotBlank(page);
  const scheme = await page.evaluate(
    () => getComputedStyle(document.documentElement).colorScheme,
  );
  expect(scheme).not.toBe("light");
});

test("техработы: кабинет → «Идут технические работы» → обратно", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await login(page, "student");
  try {
    await setMaintenance(true);
    await page.reload();
    await expect(page.getByText("Идут технические работы")).toBeVisible({
      timeout: 45_000,
    });
    await expectDarkAndNotBlank(page);
  } finally {
    await setMaintenance(false);
  }
  // Кеш статуса у proxy — до 15 с: перезагружаем, пока не вернётся кабинет
  await expect(async () => {
    await page.goto(cabinet(page));
    await expect(page.getByText("Идут технические работы")).toBeHidden({
      timeout: 2_000,
    });
    await expect(page.getByText(/GPA|Обзор/).first()).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 60_000 });
});

test("база недоступна: экран ошибки с «Повторить», после восстановления — кабинет", async ({
  page,
}) => {
  await login(page, "student");
  const origin = supabaseOrigin();
  await page.route(`${origin}/rest/**`, (route) =>
    route.abort("internetdisconnected"),
  );
  await page.goto(cabinet(page));
  await expect(page.getByText("Не удалось загрузить данные")).toBeVisible({
    timeout: 45_000,
  });
  await expectDarkAndNotBlank(page);
  await page.unroute(`${origin}/rest/**`);
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByText(/GPA|Обзор/).first()).toBeVisible({
    timeout: 30_000,
  });
});

test("медленная сеть: сразу скелетон, затем данные", async ({ page }) => {
  await login(page, "student");
  const origin = supabaseOrigin();
  await page.route(`${origin}/rest/**`, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  const started = Date.now();
  await page.goto(cabinet(page), { waitUntil: "commit" });
  // Не белый экран: тёмный фон и разметка ещё до ответа базы
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    /^rgb\((10, 10, 12|7, 7, 11)\)$/,
  );
  expect(Date.now() - started).toBeLessThan(10_000);
  await expect(page.getByText(/GPA|Обзор/).first()).toBeVisible({
    timeout: 45_000,
  });
});
