import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL } from "../config";
import { E2E } from "../seed";
import { adminDb, gotoMobileHome, login } from "../helpers";

/**
 * Снимки исправлений пилота 27.11 (headless, 360 и 390 px; Chromium —
 * проект phone, WebKit — phone-webkit): экран «Память Blink» (включена и
 * выключена учреждением), «Сессия истекла» в чате, «Как видит студент»
 * (телефон и компьютер), карточка задания с кнопками сдачи. Папка —
 * PILOT_SHOTS_DIR, иначе вывод теста.
 *
 *   PILOT_SHOTS_DIR=… npm run test:e2e -- --project=phone --project=phone-webkit -g "снимки пилота"
 */

const WIDTHS = [360, 390];

async function shot(page: Page, name: string) {
  const browser = page.context().browser()?.browserType().name() ?? "browser";
  const dir = process.env.PILOT_SHOTS_DIR;
  const file = `${browser}-${name}.png`;
  await page.screenshot({ path: dir ? `${dir}/${file}` : test.info().outputPath(file) });
}

async function memoryFlags(allowed: boolean) {
  const db = adminDb();
  const { data } = await db
    .from("profiles")
    .select("id, institution_id")
    .eq("email", E2E_EMAIL.student)
    .single();
  const p = data as { id: string; institution_id: string };
  await db.from("profiles").update({ blink_memory_enabled: true }).eq("id", p.id);
  await db
    .from("institution_settings")
    .update({ blink_memory_allowed: allowed })
    .eq("institution_id", p.institution_id);
}

test("снимки пилота: студент — память, «Сессия истекла», кнопки задания", async ({ page }) => {
  test.setTimeout(240_000);
  // /api/ai/blink — всегда 401 auth: refresh проходит (сессия живая), повтор
  // снова 401 → «Сессия истекла» без снятия сессии
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes("/api/ai/blink")) return original(input, init);
      return new Response(JSON.stringify({ error: "Сессия истекла — войди заново.", code: "auth" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    };
  });
  await login(page, "student");
  try {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      for (const allowed of [true, false]) {
        await memoryFlags(allowed);
        await gotoMobileHome(page);
        await page.getByRole("button", { name: /^Профиль/ }).first().click();
        await page.locator('[data-open="memory"]').filter({ visible: true }).click();
        const status = page.locator("[data-blink-memory-status]").filter({ visible: true });
        await expect(status).toHaveText(allowed ? "Включена" : "Выключена учреждением");
        await shot(page, `memory-${allowed ? "on" : "institution-off"}-${width}`);
      }

      await page.goto("/m/student#blink");
      await page.getByLabel("Вопрос для Blink").fill("Почему небо голубое?");
      await page.getByRole("button", { name: "Отправить" }).click();
      await expect(
        page.locator("[data-blink-root]").filter({ visible: true }).getByText("Сессия истекла — войди заново."),
      ).toBeVisible();
      await shot(page, `session-expired-${width}`);

      await gotoMobileHome(page);
      await page.getByRole("button", { name: /^Учёба/ }).click();
      const subject = page.getByRole("button", { name: /Алгоритмы/ }).filter({ visible: true }).last();
      if ((await subject.getAttribute("aria-expanded")) !== "true") await subject.click();
      const row = page.locator("[data-solution-actions]").filter({ visible: true }).first();
      await row.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, 120));
      await shot(page, `assignment-card-${width}`);
    }
  } finally {
    await memoryFlags(true);
  }
});

test("снимки пилота: преподаватель — «Как видит студент» (телефон и компьютер)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await login(page, "teacher");
  const openModules = async () => {
    await page.goto("/teacher#assignments");
    const panel = page.getByRole("tabpanel", { name: "Модули" });
    await panel
      .getByLabel("Группа и дисциплина")
      .selectOption({ label: `${E2E.group} · Алгоритмы` });
    return panel;
  };
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const panel = await openModules();
    await panel.locator("[data-module-preview-open]").first().click();
    await expect(panel.locator('[data-module-preview="phone"]')).toBeVisible();
    await shot(page, `module-preview-phone-${width}`);
    // Тот же адрес с # страницу не перезагружает — назад в редактор
    await panel.getByRole("button", { name: "Вернуться к редактированию" }).click();
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const panel = await openModules();
  await panel.getByRole("button", { name: "Как видит студент", exact: true }).click();
  await panel.getByRole("button", { name: "Компьютер" }).click();
  await expect(panel.locator('[data-module-preview="desktop"]')).toBeVisible();
  await shot(page, "module-preview-desktop-1280");
  await panel.getByRole("button", { name: "Телефон" }).click();
  await expect(panel.locator('[data-module-preview="phone"]')).toBeVisible();
  await shot(page, "module-preview-phone-1280");
});
