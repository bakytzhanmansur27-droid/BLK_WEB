import { expect, test } from "@playwright/test";
import { buildWorkbook } from "../../../lib/xlsx";
import { IMPORT_COLUMNS } from "../../../lib/data/import";
import { E2E_EMAIL } from "../config";
import { E2E } from "../seed";
import { login } from "../helpers";

test("админ (десктоп): импорт учебного плана → предпросмотр → запись → ИУП студента", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const toast = (text: string | RegExp) =>
    page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

  await test.step("файл: новая дисциплина, обновление, две ошибки", async () => {
    await login(page, "admin");
    await page.goto("/curriculum");
    const header = [...IMPORT_COLUMNS.curriculum];
    const lines: Record<string, string | number>[] = [
      // Нет в справочнике — будет создана; 2 семестр первокурсников (ИУП)
      {
        Группа: E2E.group,
        Семестр: 2,
        Дисциплина: E2E.importSubject,
        Кредиты: 4,
        "Форма контроля": "Экзамен",
        Преподаватель: E2E_EMAIL.teacher,
      },
      // Уже в плане (1 семестр, 5 кредитов) — обновится форма контроля
      {
        Группа: E2E.group,
        Семестр: 1,
        Дисциплина: "Базы данных",
        Кредиты: 5,
        "Форма контроля": "Экзамен",
      },
      { Группа: "НЕТ-ГРУППЫ", Семестр: 1, Дисциплина: "Алгоритмы", Кредиты: 5 },
      {
        Группа: E2E.group,
        Семестр: 2,
        Дисциплина: "Алгоритмы",
        Кредиты: "пять",
      },
    ];
    const file = buildWorkbook([
      {
        name: "Учебный план",
        header,
        rows: lines.map((row) => header.map((h) => row[h] ?? "")),
      },
    ]);
    await page
      .locator('input[type="file"][accept=".xlsx,.csv"]')
      .setInputFiles({
        name: "учебный-план.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from(file),
      });
  });

  const dialog = page.getByRole("dialog");
  await test.step("предпросмотр: добавится, обновится, будет создана, ошибки", async () => {
    await expect(
      dialog.getByRole("heading", { name: "Импорт учебного плана" }),
    ).toBeVisible();
    await expect(dialog.getByText("Добавится: 1")).toBeVisible();
    await expect(dialog.getByText("Обновится: 1")).toBeVisible();
    await expect(dialog.getByText(/С ошибками: 2/)).toBeVisible();
    await expect(dialog.getByText("Будут созданы дисциплины: 1")).toBeVisible();
    await expect(dialog.getByText("будет создана")).toBeVisible();
    await expect(dialog.getByText("контроль — → Экзамен")).toBeVisible();
    await expect(
      dialog.getByText(/Группы «НЕТ-ГРУППЫ» нет в системе/),
    ).toBeVisible();
    await expect(
      dialog.getByText(/Кредиты «пять» — целое число от 1 до 15/),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("curriculum-import-preview.png"),
    });
  });

  await test.step("запись: ошибочные строки пропущены, остальные сохранены", async () => {
    await dialog.getByRole("button", { name: "Сохранить: 2" }).click();
    await expect(toast("Импорт учебного плана завершён")).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "Итоги импорта учебного плана" }),
    ).toBeVisible();
    await expect(
      dialog.getByText(`Созданы дисциплины: ${E2E.importSubject}`),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("curriculum-import-report.png"),
    });
    await dialog.getByRole("button", { name: "Готово" }).click();
    await expect(dialog).toBeHidden();
    await page.getByLabel("Группа").selectOption(E2E.group);
    await expect(
      page.getByRole("cell", { name: E2E.importSubject, exact: true }),
    ).toBeVisible();
  });

  await test.step("студент группы: дисциплина сразу в ИУП", async () => {
    const context = await browser.newContext();
    const student = await context.newPage();
    try {
      await login(student, "student");
      // ИУП — вкладка «Расписания»; старая ссылка #plan ведёт туда же
      await student.goto("/student#plan");
      await expect(student).toHaveURL(/\/student#schedule$/);
      await expect(
        student.getByRole("tab", { name: "ИУП", selected: true }),
      ).toBeVisible();
      const row = student
        .getByRole("row")
        .filter({ hasText: E2E.importSubject })
        .filter({ visible: true });
      await expect(row).toBeVisible();
      await expect(row).toContainText("Экзамен");
      await expect(row).toContainText("4");
      await row.scrollIntoViewIfNeeded();
      await student.screenshot({
        path: testInfo.outputPath("student-study-plan.png"),
        fullPage: true,
      });
    } finally {
      await context.close();
    }
  });
});
