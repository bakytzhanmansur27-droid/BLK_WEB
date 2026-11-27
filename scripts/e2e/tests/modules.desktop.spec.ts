import { expect, test, type Page } from "@playwright/test";
import { E2E, tinyPdf } from "../seed";
import { expectSignedOut, login } from "../helpers";

/**
 * Модули курса (миграция 20261108120000_modules): преподаватель создаёт
 * модуль с файлом и заданием → студент видит его и сдаёт текстом →
 * преподаватель открывает работу из списка группы и ставит оценку →
 * студент видит оценку. Последовательно в одной вкладке (без Realtime).
 */
test("модули: преподаватель — модуль с файлом и заданием, студент — сдача текстом, преподаватель — оценка", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const n = Date.now() % 100000;
  const moduleTitle = `E2E модуль ${n}`;
  const taskTitle = `E2E задание ${n}`;
  const fileName = `лекция-${n}.pdf`;
  const answer = `Ответ E2E ${n}: сортировка слиянием — O(n log n).`;
  const toast = (text: string | RegExp) =>
    page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

  const teacherModules = async () => {
    await page
      .getByRole("tablist", { name: "Разделы кабинета" })
      .getByRole("tab", { name: "Модули" })
      .click();
    // Такая же подпись — у выбора в «Ведомости» (панель под hidden)
    await page
      .getByRole("tabpanel", { name: "Модули" })
      .getByLabel("Группа и дисциплина")
      .selectOption({ label: `${E2E.group} · Алгоритмы` });
    return page.getByRole("article", { name: moduleTitle });
  };
  const signOutTeacher = async (p: Page) => {
    await p.locator("button[aria-haspopup=menu]").click();
    await p.getByRole("menuitem", { name: "Выйти" }).click();
    await expectSignedOut(p);
  };

  await test.step("преподаватель: модуль с файлом и заданием", async () => {
    await login(page, "teacher");
    await expect(page).toHaveURL(/\/teacher/);
    await teacherModules();
    await page.getByRole("button", { name: "Модуль", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill(moduleTitle);
    await dialog.getByLabel("Контрольная точка").selectOption("РК1");
    await dialog.getByRole("button", { name: "Создать модуль" }).click();
    await expect(toast("Модуль создан")).toBeVisible();
    const card = page.getByRole("article", { name: moduleTitle });
    await expect(card).toBeVisible();

    const chooser = page.waitForEvent("filechooser");
    await card.getByRole("button", { name: "Файл", exact: true }).click();
    await (
      await chooser
    ).setFiles({
      name: fileName,
      mimeType: "application/pdf",
      buffer: tinyPdf("Module lecture"),
    });
    await expect(toast("Файл загружен")).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText(fileName)).toBeVisible();

    await card.getByRole("button", { name: "Задание", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill(taskTitle);
    await dialog.getByLabel("Макс. балл").fill("20");
    await dialog.getByRole("button", { name: "Создать задание" }).click();
    await expect(toast("Задание создано")).toBeVisible();
    await expect(
      card.getByRole("button", { name: `Работы по заданию: ${taskTitle}` }),
    ).toContainText("Сдали 0");
    await signOutTeacher(page);
  });

  await test.step("студент: модуль виден, сдача текстом", async () => {
    await login(page, "student");
    await expect(page).toHaveURL(/\/student/);
    await page.getByRole("tab", { name: /Модули/ }).click();
    await page
      .getByRole("group", { name: "Дисциплины" })
      .getByRole("button", { name: /Алгоритмы/ })
      .click();
    const mod = page.getByRole("region", { name: moduleTitle });
    await expect(mod).toBeVisible();
    await expect(mod.getByText(fileName)).toBeVisible();
    const form = mod.getByRole("form", { name: `Сдача: ${taskTitle}` });
    await form.getByLabel("Ответ").fill(answer);
    await form.getByRole("button", { name: "Сдать" }).click();
    await expect(toast("Решение отправлено на проверку")).toBeVisible();
    await expect(mod.getByText("На проверке")).toBeVisible();
    await expect(mod.getByText(answer)).toBeVisible();
    await page.getByRole("button", { name: "Выйти" }).first().click();
    await expectSignedOut(page);
  });

  await test.step("преподаватель: работа в списке группы → оценка", async () => {
    await login(page, "teacher");
    const card = await teacherModules();
    await card
      .getByRole("button", { name: `Работы по заданию: ${taskTitle}` })
      .click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/Сдали 1/)).toBeVisible();
    await dialog
      .getByRole("button", { name: `Проверить работу: ${E2E.names.me}` })
      .click();
    dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("group", { name: "Ответ студента" }),
    ).toContainText(answer);
    await dialog.getByLabel("Оценка (0–20)").fill("18");
    await dialog.getByLabel("Комментарий студенту").fill("Хорошо, E2E.");
    await dialog.getByRole("button", { name: "Принять с оценкой" }).click();
    await expect(toast("Работа проверена · 18/20")).toBeVisible();
    // Снова список группы: оценено
    await expect(
      page.getByRole("dialog").getByText("Оценено · 18/20"),
    ).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Закрыть" })
      .click();
    await signOutTeacher(page);
  });

  await test.step("студент: оценка и комментарий", async () => {
    await login(page, "student");
    await page.getByRole("tab", { name: /Модули/ }).click();
    await page
      .getByRole("group", { name: "Дисциплины" })
      .getByRole("button", { name: /Алгоритмы/ })
      .click();
    const mod = page.getByRole("region", { name: moduleTitle });
    await expect(mod.getByText("Оценено 18/20")).toBeVisible();
    await expect(mod.getByText("Хорошо, E2E.")).toBeVisible();
  });
});

/**
 * «Как видит студент»: модули группы × дисциплины теми же компонентами, что у
 * студента, с реальными данными; «Сдать», «Прикрепить файл», «Начать тест»
 * видны, но неактивны; в базе ничего не появляется (сдачи, попытки тестов).
 */
test("модули: «Как видит студент» — только чтение, ширина «Телефон» / «Компьютер»", async ({
  page,
}) => {
  const { adminDb } = await import("../helpers");
  const db = adminDb();
  const counts = async () => {
    const [subs, attempts] = await Promise.all([
      db
        .from("submissions")
        .select("id", { count: "exact", head: true })
        .in("assignment_id", [E2E.assignments.lab, E2E.assignments.essay]),
      db
        .from("test_attempts")
        .select("test_id", { count: "exact", head: true })
        .eq("test_id", E2E.test),
    ]);
    return { subs: subs.count, attempts: attempts.count };
  };
  const before = await counts();

  await login(page, "teacher");
  await expect(page).toHaveURL(/\/teacher/);
  await page
    .getByRole("tablist", { name: "Разделы кабинета" })
    .getByRole("tab", { name: "Модули" })
    .click();
  const panel = page.getByRole("tabpanel", { name: "Модули" });
  await panel
    .getByLabel("Группа и дисциплина")
    .selectOption({ label: `${E2E.group} · Алгоритмы` });

  await panel.getByRole("button", { name: "Как видит студент", exact: true }).click();
  const preview = panel.locator("[data-module-preview]");
  await expect(preview.getByText("Предпросмотр — так модуль видят студенты")).toBeVisible();
  await expect(preview.getByText(E2E.labTitle)).toBeVisible();

  // Кнопки студента видны, но неактивны
  const submit = preview.getByRole("button", { name: "Сдать", exact: true });
  await expect(submit.first()).toBeVisible();
  for (const b of await submit.all()) await expect(b).toBeDisabled();
  for (const b of await preview.getByRole("button", { name: "Прикрепить файл" }).all())
    await expect(b).toBeDisabled();
  await expect(preview.getByRole("textbox").first()).toBeDisabled();
  await expect(preview.getByText(E2E.testTitle)).toBeVisible();
  await expect(preview.getByRole("button", { name: "Начать тест" })).toBeDisabled();
  await submit.first().click({ force: true });

  // Ширина: телефон 390 px и компьютер
  await panel.getByRole("button", { name: "Телефон" }).click();
  await expect(panel.locator('[data-module-preview="phone"]')).toBeVisible();
  const box = await panel.locator('[data-module-preview="phone"] > div').nth(1).boundingBox();
  expect(box!.width).toBeLessThanOrEqual(391);
  await panel.getByRole("button", { name: "Компьютер" }).click();
  await expect(panel.locator('[data-module-preview="desktop"]')).toBeVisible();

  await preview.getByRole("button", { name: "Вернуться к редактированию" }).click();
  await expect(panel.locator("[data-module-preview]")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Модуль", exact: true })).toBeVisible();

  // С карточки модуля — сразу к нему
  await panel.locator("[data-module-preview-open]").first().click();
  await expect(panel.locator("[data-module-preview]")).toBeVisible();

  expect(await counts()).toEqual(before);
});
