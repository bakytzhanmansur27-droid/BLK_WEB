import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, type E2ERole } from "../config";
import {
  adminDb,
  login,
  openSettingsSection,
  simulatePendingSchema,
  supabaseOrigin,
} from "../helpers";

/**
 * Личный акцент (миграция 20261118120000_personal_accent). Пока миграция не
 * применена к TEST, сценарий сохранения пропускается с этой причиной. Запасной
 * путь (выбор не ломается, остаётся акцент учреждения) проверяется всегда.
 */
const PENDING =
  "миграция 20261118120000_personal_accent ещё не применена к TEST";
const MINT = "#a8dcc4";

async function migrated() {
  const { error } = await adminDb().from("profiles").select("accent").limit(1);
  return !error;
}

const accentVar = (page: Page) =>
  page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--color-blk-accent"),
  );

/** Настройки своей роли: на телефоне — мобилка, на десктопе — веб. */
async function openSettings(page: Page, role: E2ERole, phone: boolean) {
  if (role === "admin") await page.goto("/settings");
  else if (phone) await page.goto(`/m/${role}`);
  else await page.goto(`/${role}#settings`);
  if (phone && role !== "admin")
    await page.getByRole("button", { name: "Настройки" }).last().click();
  await openSettingsSection(page, "Цвет акцента");
  return page
    .getByRole("radiogroup", { name: "Цвет акцента" })
    .filter({ visible: true });
}

async function resetAccent(role: E2ERole) {
  await adminDb()
    .from("profiles")
    .update({ accent: null })
    .eq("email", E2E_EMAIL[role]);
}

for (const role of ["student", "teacher", "admin"] as const)
  test(`${role}: выбор акцента применяется сразу и сохраняется`, async ({
    page,
  }, info) => {
    const phone = info.project.name === "phone";
    test.skip(role === "admin" && phone, "админка — только десктоп");
    test.skip(!(await migrated()), PENDING);
    await resetAccent(role);
    try {
      await login(page, role);
      const picker = await openSettings(page, role, phone);
      // Запись уходит чуть позже клика: networkidle её не ждёт (сеть уже
      // простаивает) — ждём сам ответ, иначе перезагрузка оборвёт запрос
      const saved = page.waitForResponse((r) =>
        r.url().includes("/rpc/set_my_accent"),
      );
      await picker.getByRole("radio", { name: "Мятный" }).click();
      await expect.poll(() => accentVar(page)).toBe(MINT);
      expect((await saved).ok()).toBe(true);
      await page.reload();
      await expect.poll(() => accentVar(page)).toBe(MINT);
      const again = await openSettings(page, role, phone);
      await expect(again.getByRole("radio", { name: "Мятный" })).toBeChecked();
      await again.getByRole("radio", { name: "Как в учреждении" }).click();
      await expect.poll(() => accentVar(page)).not.toBe(MINT);
    } finally {
      await resetAccent(role);
    }
  });

test("до миграции: выбор не ломает кабинет, акцент — учреждения", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await simulatePendingSchema(page, { rpcs: ["set_my_accent"] });
  await page.route(`${supabaseOrigin()}/rest/v1/profiles?*`, (route) =>
    route.request().url().includes("select=accent")
      ? route.fulfill({
          status: 400,
          json: {
            code: "42703",
            message: "column profiles.accent does not exist",
          },
        })
      : route.fallback(),
  );
  await login(page, "student");
  const picker = await openSettings(page, "student", phone);
  // «Как в учреждении» + 7 пресетов (с Чёрным; Серого и Белого нет)
  await expect(picker.getByRole("radio")).toHaveCount(8);
  await expect(picker.getByRole("radio", { name: "Чёрный" })).toHaveCount(1);
  await expect(
    picker.getByRole("radio", { name: /^(Серый|Белый)$/ }),
  ).toHaveCount(0);
  const inherit = picker.getByRole("radio", { name: "Как в учреждении" });
  await expect(inherit).toBeChecked();
  const before = await accentVar(page);
  await picker.getByRole("radio", { name: "Мятный" }).click();
  await expect(page.getByText(/после обновления базы/)).toBeVisible();
  await expect.poll(() => accentVar(page)).toBe(before);
  await expect(inherit).toBeChecked();
});
