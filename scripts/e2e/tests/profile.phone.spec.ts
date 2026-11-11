import { expect, test } from "@playwright/test";
import { login } from "../helpers";
import { E2E } from "../seed";

/** Профиль мобилки без ника: везде ФИО, на «Редактировании» — только фото. */
test("студент: ника нет — в профиле ФИО, на редактировании только фото", async ({
  page,
}) => {
  await login(page, "student");
  await expect(page).toHaveURL(/\/m\/student/);

  await test.step("шапка Главной — ФИО", async () => {
    await expect(
      page.getByText(E2E.names.me, { exact: true }).first(),
    ).toBeVisible();
  });

  await test.step("Профиль: ФИО и «Фото профиля», без ника", async () => {
    await page
      .getByRole("button", { name: /^Профиль/ })
      .first()
      .click();
    const card = page.locator('[data-open="edit"]').filter({ visible: true });
    await expect(card).toContainText(E2E.names.me);
    await expect(card).toContainText("Фото профиля");
    await expect(card).not.toContainText("ник");
  });

  await test.step("Редактировать профиль: фото есть, поля ника нет", async () => {
    await page.locator('[data-open="edit"]').filter({ visible: true }).click();
    await expect(
      page
        .getByRole("button", { name: /Загрузить фото|Сменить фото/ })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByText("Ник", { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Сохранить ник" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("textbox").filter({ visible: true }),
    ).toHaveCount(0);
  });
});
