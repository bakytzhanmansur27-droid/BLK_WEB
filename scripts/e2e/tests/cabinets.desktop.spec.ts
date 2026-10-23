import { expect, test } from "@playwright/test";
import { E2E } from "../seed";
import { expectDarkAndNotBlank, expectSignedOut, login } from "../helpers";

test("студент (десктоп): вход → веб-кабинет → оценки → выход", async ({
  page,
}) => {
  await login(page, "student");
  await expect(page).toHaveURL(/\/student/);
  await expectDarkAndNotBlank(page);
  // Шапка: группа · курс · специальность (groupLine)
  await expect(
    page.getByText(`${E2E.group} · 1 курс · ${E2E.specialtyName}`, {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Оценки & GPA" }).click();
  await expect(
    page.getByText("Базы данных").filter({ visible: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Выйти" }).first().click();
  await expectSignedOut(page);
});

test("преподаватель (десктоп): кабинет /teacher, без перехода в мобилку", async ({
  page,
}) => {
  await login(page, "teacher");
  await expect(page).toHaveURL(/\/teacher$/);
  await expect(
    page.getByText(E2E.names.teacher.split(" ").slice(1).join(" ")).first(),
  ).toBeVisible();
});
