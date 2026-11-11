import { expect, test } from "@playwright/test";
import { login, openSettingsSection } from "../helpers";

/**
 * Нижний остров студента: порядок, «Главная», активный пункт; «Поддержки» в
 * острове нет, она — строка в «Настройках» и «Профиле» с тем же окном.
 */
test("остров: порядок, Главная, поддержка из Настроек и Профиля", async ({
  page,
}) => {
  await login(page, "student");
  await expect(page).toHaveURL(/\/m\/student/);
  const island = page.getByRole("navigation", { name: "Навигация" });
  const item = (name: string) => island.getByRole("button", { name });

  await test.step("порядок: Главная, Уведомления, QR, Оплата, Настройки", async () => {
    const labels = await island
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map(
          (b) => b.querySelector("[data-island-label]")?.textContent ?? "",
        ),
      );
    expect(labels).toEqual([
      "Главная",
      "Уведомления",
      "QR",
      "Оплата",
      "Настройки",
    ]);
    await expect(island.getByText("Поддержка")).toHaveCount(0);
    await expect(item("Главная")).toHaveAttribute("aria-current", "page");
  });

  await test.step("«Главная» возвращает на главный экран", async () => {
    await item("Оплата").click();
    await expect(item("Оплата")).toHaveAttribute("aria-current", "page");
    await expect(item("Главная")).not.toHaveAttribute("aria-current", "page");
    await item("Главная").click();
    await expect(item("Главная")).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: /^GPA/ })).toBeVisible();
  });

  await test.step("«Поддержка» из Настроек открывает окно обращения", async () => {
    await item("Настройки").click();
    await openSettingsSection(page, "О приложении");
    await page
      .getByRole("button", { name: "Поддержка", exact: true })
      .filter({ visible: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Что случилось?")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  await test.step("«Поддержка» из Профиля открывает то же окно", async () => {
    await item("Главная").click();
    await page
      .getByRole("button", { name: /^Профиль/ })
      .first()
      .click();
    await page
      .getByRole("button", { name: "Поддержка", exact: true })
      .filter({ visible: true })
      .click();
    await expect(
      page.getByRole("dialog").getByLabel("Что случилось?"),
    ).toBeVisible();
  });
});
