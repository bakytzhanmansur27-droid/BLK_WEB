import { expect, test, type Page } from "@playwright/test";
import { login, teacherClient } from "../helpers";

/**
 * Окно фото (обрезка внутри окна фото в мобильном профиле; в вебе окна одно
 * в другом больше нет — вкладка «Настройки»): после закрытия любым способом
 * страница снова прокручивается колёсиком. Раньше вложенные окна, закрытые
 * разом, оставляли body { overflow: hidden }.
 */
const IMAGE = "public/icons/icon-512.png";

/** Страница заведомо длиннее экрана — прокручивать есть куда. */
async function makeTall(page: Page) {
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.cssText = "height:4000px;pointer-events:none";
    spacer.dataset.testSpacer = "1";
    document.body.appendChild(spacer);
  });
}

async function expectPageScrolls(page: Page) {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(100, 300);
  await page.mouse.wheel(0, 600);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);
}

async function openCropper(page: Page) {
  await page
    .locator(`input[type="file"][aria-label="Фото профиля"]`)
    .first()
    .setInputFiles(IMAGE);
  await expect(page.getByLabel("Масштаб")).toBeVisible();
}

/** Способы закрыть окна: [название, действие над двумя открытыми окнами] */
const WAYS: [string, (page: Page) => Promise<void>][] = [
  [
    "«Отмена», затем «Закрыть»",
    async (page) => {
      await page.getByRole("button", { name: "Отмена" }).click();
      await page
        .getByRole("button", { name: "Закрыть", exact: true })
        .last()
        .click();
    },
  ],
  [
    "крестики",
    async (page) => {
      // окно обрезки лежит внутри «Профиля»: сначала его крестик, затем профиля
      const dialogs = page.getByRole("dialog");
      await dialogs
        .last()
        .getByRole("button", { name: "Закрыть", exact: true })
        .click();
      await dialogs
        .first()
        .getByRole("button", { name: "Закрыть", exact: true })
        .first()
        .click();
    },
  ],
  [
    "Esc дважды",
    async (page) => {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    },
  ],
];

test("преподаватель: фото профиля — после закрытия окон колёсико прокручивает страницу", async ({
  page,
}) => {
  await login(page, "teacher");
  await page.goto("/m/teacher");
  await page.getByRole("navigation").getByRole("button", { name: "Профиль" }).click();
  await makeTall(page);

  const openProfile = async () => {
    await page.getByRole("button", { name: "Изменить фото профиля" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  };

  for (const [, close] of WAYS) {
    await openProfile();
    await openCropper(page);
    await close(page);
    // «крестики»: закрыв верхний крестик, закрыть и оставшееся окно
    if (await page.getByRole("dialog").count())
      await page.keyboard.press("Escape");
    await expectPageScrolls(page);
  }

  // Колёсико над кругом обрезки — зум, страница не прокручивается
  await openProfile();
  await openCropper(page);
  const zoom = page.getByLabel("Масштаб");
  const before = Number(await zoom.inputValue());
  await page.evaluate(() => window.scrollTo(0, 0));
  const circle = page.locator("div.rounded-full.touch-none");
  const box = (await circle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -500);
  await expect
    .poll(async () => Number(await zoom.inputValue()))
    .toBeGreaterThan(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // Сохранение: фото ставится, окно потом закрывается без блокировки
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText(/Фото обновлено/).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  if (await page.getByRole("dialog").count())
    await page.keyboard.press("Escape");
  await expectPageScrolls(page);

  // Не оставляем фото на staging
  const client = await teacherClient();
  const { data: old } = await client.rpc("set_my_teacher_avatar", {
    p_path: null,
  });
  if (old) await client.storage.from("avatars").remove([old as string]);
});

test("студент: фото профиля — после закрытия окна колёсико прокручивает страницу", async ({
  page,
}) => {
  await login(page, "student");
  await page.goto("/m/student");
  await makeTall(page);
  const openEditor = async () => {
    await page
      .getByRole("navigation", { name: "Навигация" })
      .getByRole("button", { name: "Профиль" })
      .click();
    await page
      .getByRole("button", { name: /Фото и ник|Изменить/ })
      .first()
      .click();
    await expect(
      page
        .getByRole("button", { name: /Загрузить фото|Сменить фото/ })
        .filter({ visible: true }),
    ).toBeVisible();
  };

  await openEditor();
  for (const way of ["Отмена", "Esc", "Закрыть"]) {
    await openCropper(page);
    if (way === "Отмена")
      await page.getByRole("button", { name: "Отмена" }).click();
    else if (way === "Esc") await page.keyboard.press("Escape");
    else await page.getByRole("button", { name: "Закрыть" }).click();
    await expectPageScrolls(page);
  }

  // Успешное сохранение, затем удаление фото — блокировки нет
  await openCropper(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await expect(page.getByText("Фото обновлено")).toBeVisible({
    timeout: 30_000,
  });
  await expectPageScrolls(page);
  await page.getByRole("button", { name: "Удалить" }).click();
  await expect(page.getByText(/Фото удалено/)).toBeVisible({ timeout: 30_000 });
  await expectPageScrolls(page);
});
