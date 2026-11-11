import { expect, type Page, test } from "@playwright/test";
import { login, openSettingsSection } from "../helpers";

/** Вкладка «Настройки»: веб-кабинеты на десктопе и на 390 px (ru, kk, en). */
const setLocale = (page: Page, locale: string) =>
  page
    .context()
    .addCookies([
      { name: "blk_locale", value: locale, url: new URL(page.url()).origin },
    ]);

const panel = (page: Page) => page.locator("#panel-settings");

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const [role, path, notifyKind] of [
  ["student", "/student", "Тесты и разборы"],
  ["teacher", "/teacher", "Новые сдачи работ"],
] as const)
  test(`${role}: все настройки на вкладке, меню шапки короче`, async ({
    page,
  }) => {
    await login(page, role);
    await page.goto(path);

    await test.step("шестерёнка в колокольчике → вкладка, в панели настроек нет", async () => {
      const bell = page.getByRole("button", { name: /^Уведомления/ }).first();
      await bell.click();
      const popup = page.getByRole("dialog", { name: "Уведомления" });
      await expect(popup.getByText("Двухфакторная защита")).toHaveCount(0);
      await expect(popup.getByText("Сообщить о проблеме")).toHaveCount(0);
      await popup.getByRole("button", { name: "Настройки" }).click();
      await expect(page).toHaveURL(/#settings$/);
      await expect(panel(page)).toBeVisible();
    });

    await test.step("разделы и активная вкладка видна", async () => {
      await expect(
        page.getByRole("tab", { name: "Настройки", selected: true }),
      ).toBeInViewport();
      for (const name of [
        "Профиль",
        "Безопасность",
        "Язык",
        "Уведомления",
        "Помощь",
      ])
        await expect(
          panel(page).getByRole("heading", { name, exact: true }),
        ).toBeVisible();
      for (const name of ["Безопасность", "Язык", "Помощь"])
        await openSettingsSection(panel(page), name);
      await expect(
        panel(page).getByRole("button", { name: /Двухфакторная защита/ }),
      ).toBeVisible();
      await expect(
        panel(page).getByRole("button", { name: "Сообщить о проблеме" }),
      ).toBeVisible();
      await expect(
        panel(page).getByRole("radio", { name: /English/ }),
      ).toBeVisible();
      await panel(page).getByRole("button", { name: "Сменить пароль" }).click();
      await expect(panel(page).getByLabel("Текущий пароль")).toBeVisible();
      await expectNoSideScroll(page);
    });

    await test.step("переключатель сохраняется и переживает перезагрузку", async () => {
      await openSettingsSection(panel(page), "Уведомления");
      const toggle = panel(page).getByRole("switch", { name: notifyKind });
      const before = await toggle.getAttribute("aria-checked");
      const after = before === "true" ? "false" : "true";
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", after);
      await page.waitForLoadState("networkidle");
      await page.reload();
      await expect(toggle).toHaveAttribute("aria-checked", after);
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", before!);
      await page.waitForLoadState("networkidle");
    });

    await test.step("kk и en: без кириллицы-заглушек и бокового скролла", async () => {
      for (const locale of ["kk", "en"]) {
        await setLocale(page, locale);
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(panel(page)).toBeVisible();
        await expectNoSideScroll(page);
        if (locale === "en")
          await expect(
            panel(page).getByRole("heading", { name: "Security" }),
          ).toBeVisible();
      }
    });
  });

test("преподаватель: в меню — настройки и выход", async ({ page }) => {
  await login(page, "teacher");
  await page.goto("/teacher");
  await page.locator('[aria-haspopup="menu"]').click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(2);
  await expect(menu.getByRole("menuitem", { name: "Выйти" })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Настройки" }).click();
  await expect(page).toHaveURL(/#settings$/);
  await expect(panel(page)).toBeVisible();
});

test("админ: раздел в адресе, ссылки ведут в настройки учреждения", async ({
  page,
}) => {
  await login(page, "admin");
  await page.goto("/settings#security");
  await expect(
    page.getByRole("tab", { name: "Безопасность", selected: true }),
  ).toBeInViewport();
  await expect(page.getByRole("link", { name: "Настройки" })).toBeInViewport();
  await expect(page.getByText("Журнал входов")).toBeVisible();

  await page.getByRole("tab", { name: "Платформа" }).click();
  await expect(page).toHaveURL(/\/settings#platform$/);
  await expectNoSideScroll(page);
  await page.getByRole("link", { name: "Реквизиты для оплаты" }).click();
  await expect(page).toHaveURL(/\/institution#payment$/);
  await expect(
    page.getByRole("tab", { name: "Оплата", selected: true }),
  ).toBeVisible();

  await page.goto("/settings#platform");
  await page.getByRole("link", { name: "Шаблон справки" }).click();
  await expect(
    page.getByRole("tab", { name: "Справки", selected: true }),
  ).toBeVisible();
});

test("сворачиваемые разделы: раскрыт только первый, выбор помнится на устройстве", async ({
  page,
}) => {
  await login(page, "student");
  await page.goto("/student#settings");
  const header = (name: string) =>
    panel(page).getByRole("heading", { name, exact: true }).getByRole("button");
  await page.evaluate(() => localStorage.removeItem("blk-settings-sections"));
  await page.reload();

  await test.step("по умолчанию: Профиль раскрыт, остальные свёрнуты", async () => {
    await expect(header("Профиль")).toHaveAttribute("aria-expanded", "true");
    for (const name of [
      "Безопасность",
      "Язык",
      "Цвет акцента",
      "Уведомления",
      "Помощь",
    ])
      await expect(header(name)).toHaveAttribute("aria-expanded", "false");
    // Свёрнутое содержимое недоступно (inert: ни фокуса, ни кликов) и
    // нулевой высоты
    const region = panel(page).locator(
      `[id="${await header("Язык").getAttribute("aria-controls")}"]`,
    );
    await expect(region.locator("[inert]")).toHaveCount(1);
    await expect
      .poll(async () => (await region.boundingBox())?.height ?? 0)
      .toBeLessThan(2);
  });

  await test.step("клавиатура: Enter раскрывает, aria-controls указывает на область", async () => {
    await header("Язык").focus();
    await page.keyboard.press("Enter");
    await expect(header("Язык")).toHaveAttribute("aria-expanded", "true");
    const region = await header("Язык").getAttribute("aria-controls");
    await expect(page.locator(`[id="${region}"]`)).toBeVisible();
    await expect(page.locator(`[id="${region}"] [inert]`)).toHaveCount(0);
    await expect(
      panel(page).getByRole("radio", { name: /English/ }),
    ).toBeVisible();
    const box = await header("Язык").boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  await test.step("после перезагрузки — то же состояние", async () => {
    await header("Профиль").click();
    await expect(header("Профиль")).toHaveAttribute("aria-expanded", "false");
    await page.reload();
    await expect(header("Язык")).toHaveAttribute("aria-expanded", "true");
    await expect(header("Профиль")).toHaveAttribute("aria-expanded", "false");
  });
  await page.evaluate(() => localStorage.removeItem("blk-settings-sections"));
});
