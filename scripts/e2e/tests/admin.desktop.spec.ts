import { expect, test } from "@playwright/test";
import { buildWorkbook } from "../../../lib/xlsx";
import { IMPORT_COLUMNS } from "../../../lib/data/import";
import { E2E_INSTITUTION } from "../config";
import { E2E } from "../seed";
import {
  accounts,
  adminDb,
  expectDarkAndNotBlank,
  expectSignedOut,
  login,
  openSettingsSection,
} from "../helpers";

test("админ (десктоп): вход с 2FA → расписание → импорт xlsx → журнал входов → выход по неактивности", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const toast = (text: string | RegExp) =>
    page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

  await test.step("вход: пароль → код TOTP → админка", async () => {
    await login(page, "admin");
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/admin$/);
    await expectDarkAndNotBlank(page);
  });

  await test.step("расписание: импорт xlsx", async () => {
    // Суббота, 12-я пара (если она занята парой для QR — 11-я)
    const qr = accounts().qrLesson;
    const pair = qr && qr.slot === 11 ? 11 : 12;
    // Пара прошлого прогона (--repeat-each) — до открытия страницы: предпросмотр
    // сверяет файл со снимком, иначе импорт скажет «без изменений»
    await adminDb()
      .from("lessons")
      .delete()
      .eq("institution_id", E2E_INSTITUTION)
      .eq("group_id", E2E.group)
      .eq("day", 5)
      .eq("slot", pair - 1);
    await page.goto("/schedule");
    await page.getByLabel("Группа").selectOption(E2E.group);
    const header = [...IMPORT_COLUMNS.schedule];
    const row: Record<string, string | number> = {
      Группа: E2E.group,
      "День недели": "Сб",
      "Пара №": pair,
      Начало: "",
      Дисциплина: "Базы данных",
      Преподаватель: E2E.teacher,
      Аудитория: E2E.room,
      "Тип занятия": "Практика",
    };
    const file = buildWorkbook([
      { name: "Расписание", header, rows: [header.map((h) => row[h] ?? "")] },
    ]);
    await page
      .locator('input[type="file"][accept=".xlsx,.csv"]')
      .setInputFiles({
        name: "расписание.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from(file),
      });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Записать расписание" }).click();
    await expect(toast("Расписание загружено")).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  await test.step("настройки → Безопасность → журнал входов", async () => {
    await page.goto("/settings");
    await page.getByRole("tab", { name: "Безопасность" }).click();
    await openSettingsSection(page, "Журнал входов");
    await expect(page.getByText("Загружаем журнал…")).toBeHidden();
    // Только что вошли: запись админа есть
    await expect(
      page.locator("li").filter({ hasText: /админ/ }).first(),
    ).toBeVisible();
  });

  await test.step("30 минут без действий → предупреждение → выход", async () => {
    await page.clock.install();
    await page.reload();
    await expect(page.getByRole("tab", { name: "Безопасность" })).toBeVisible();
    await page.clock.fastForward("29:15");
    await expect(page.getByText("Сессия скоро завершится")).toBeVisible();
    await page.clock.fastForward("01:00");
    await expectSignedOut(page);
  });
});
