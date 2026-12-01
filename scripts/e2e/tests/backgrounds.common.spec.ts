import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL } from "../config";
import {
  adminDb,
  login,
  openSettingsSection,
  simulatePendingSchema,
} from "../helpers";
import { backgroundById } from "../../../lib/backgrounds";

/**
 * Фоны кабинета студента (миграция 20261203120000_ui_prefs): выбрать фон,
 * поменять ползунки, применить, перезайти — сохранилось; «Сбросить» — «Без
 * фона». Телефон — Настройки мобилки, десктоп — вкладка «Настройки» веба.
 * Пока миграция не применена к TEST, сценарий пропускается с этой причиной.
 */
const PENDING = "миграция 20261203120000_ui_prefs ещё не применена к TEST";
const LAKE = backgroundById("0911")!;

async function migrated() {
  const { error } = await adminDb()
    .from("ui_prefs")
    .select("profile_id")
    .limit(1);
  return !error;
}

async function studentId() {
  const { data, error } = await adminDb()
    .from("profiles")
    .select("id")
    .eq("email", E2E_EMAIL.student)
    .single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

async function savedRow(profileId: string) {
  const { data } = await adminDb()
    .from("ui_prefs")
    .select("background_id, background_blur, background_dim")
    .eq("profile_id", profileId)
    .maybeSingle();
  return data as {
    background_id: string | null;
    background_blur: number;
    background_dim: number;
  } | null;
}

async function openBackgrounds(page: Page, phone: boolean) {
  if (phone) {
    await page.goto("/m/student");
    await page.getByRole("button", { name: "Настройки" }).last().click();
  } else await page.goto("/student#settings");
  await openSettingsSection(page, "Фоны");
}

const layer = (page: Page) => page.locator(".g-bg:not(.g-bg-preview)");

test("студент: фон — выбрать, ползунки, применить, перезайти, сбросить", async ({
  page,
}, info) => {
  test.skip(!(await migrated()), PENDING);
  const phone = info.project.name === "phone";
  const profileId = await studentId();
  await adminDb().from("ui_prefs").delete().eq("profile_id", profileId);
  try {
    await login(page, "student");
    await openBackgrounds(page, phone);
    const scope = page.locator("main, body").first();

    await test.step("по умолчанию — «Без фона», слоя нет", async () => {
      await expect(
        scope
          .getByRole("button", { name: "Без фона" })
          .filter({ visible: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(layer(page)).toHaveCount(0);
    });

    await test.step("Природа → «Озеро под сиянием», ползунки", async () => {
      await scope
        .getByRole("tab", { name: "Природа" })
        .filter({ visible: true })
        .click();
      await scope
        .getByRole("button", { name: LAKE.name.ru })
        .filter({ visible: true })
        .click();
      // Предпросмотр — только в рамке, кабинет ещё без фона
      await expect(
        page
          .locator('.g-bg-preview[data-background="0911"]')
          .filter({ visible: true }),
      ).toHaveCount(1);
      await expect(layer(page)).toHaveCount(0);
      const blur = scope
        .getByRole("slider", { name: /Размытие/ })
        .filter({ visible: true });
      const dim = scope
        .getByRole("slider", { name: /Затемнение/ })
        .filter({ visible: true });
      await expect(dim).toHaveAttribute("min", String(LAKE.minDim));
      await blur.fill("12");
      await dim.fill(String(Math.min(75, LAKE.minDim + 5)));
    });

    await test.step("Применить — слой в кабинете и строка в базе", async () => {
      await scope
        .getByRole("button", { name: "Применить" })
        .filter({ visible: true })
        .click();
      await expect(page.getByText("Фон применён")).toBeVisible();
      await expect(layer(page)).toHaveAttribute("data-background", "0911");
      await expect
        .poll(() => savedRow(profileId))
        .toEqual({
          background_id: "0911",
          background_blur: 12,
          background_dim: Math.min(75, LAKE.minDim + 5),
        });
    });

    await test.step("перезайти (без кеша устройства) — фон с сервера", async () => {
      await page.context().clearCookies();
      await page.evaluate(() => localStorage.clear());
      await login(page, "student");
      await expect(layer(page)).toHaveAttribute("data-background", "0911");
      await expect(
        layer(page).locator('.g-bg-full[data-loaded="true"]'),
      ).toHaveCount(1);
    });

    await test.step("«Сбросить» — «Без фона»", async () => {
      await openBackgrounds(page, phone);
      await scope
        .getByRole("button", { name: "Сбросить" })
        .filter({ visible: true })
        .click();
      await expect(page.getByText("Фон сброшен")).toBeVisible();
      await expect(layer(page)).toHaveCount(0);
      await expect
        .poll(async () => (await savedRow(profileId))?.background_id)
        .toBeNull();
    });
  } finally {
    await adminDb().from("ui_prefs").delete().eq("profile_id", profileId);
  }
});

test("студент: до миграции — «Применить» объясняет, кабинет без фона", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await simulatePendingSchema(page, {
    tables: ["ui_prefs"],
    rpcs: ["set_my_background"],
  });
  await login(page, "student");
  await openBackgrounds(page, phone);
  const scope = page.locator("main, body").first();
  await scope
    .getByRole("tab", { name: "Природа" })
    .filter({ visible: true })
    .click();
  await scope
    .getByRole("button", { name: LAKE.name.ru })
    .filter({ visible: true })
    .click();
  await scope
    .getByRole("button", { name: "Применить" })
    .filter({ visible: true })
    .click();
  await expect(
    page.getByText(/Функция появится после обновления базы данных/),
  ).toBeVisible();
  await expect(layer(page)).toHaveCount(0);
});
