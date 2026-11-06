import { expect, test } from "@playwright/test";
import { login } from "../helpers";

/**
 * Выпадающие списки: на десктопе с мышью — тёмный CSS-список, выбранный пункт
 * акцентом; на телефоне остаётся системный выбор.
 */
test("список тёмный, на телефоне — системный", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  await login(page, "teacher");
  await page.goto("/teacher#gradebook");
  const select = page.locator("select:visible").first();
  await expect(select).toBeVisible();
  const style = await select.evaluate((s) => {
    // Выбранный пункт — акцентом, сверяем обычный
    const option = s.querySelector("option:not(:checked)") as HTMLOptionElement;
    const c = getComputedStyle(s);
    const o = getComputedStyle(option);
    return {
      appearance: c.appearance,
      scheme: c.colorScheme,
      background: o.backgroundColor,
      color: o.color,
    };
  });
  expect(style.scheme).toBe("dark");
  expect(style.background).toBe("rgb(28, 28, 34)");
  expect(style.color).toBe("rgb(245, 245, 248)");
  expect(style.appearance).toBe(phone ? "auto" : "base-select");
  if (phone) return;

  await select.click();
  const picked = select.locator("option:checked");
  await expect(picked).toBeVisible();
  const background = await picked.evaluate(
    (o) => getComputedStyle(o).backgroundColor,
  );
  expect(background).not.toBe(style.background);
  await page.keyboard.press("Escape");
});
