import { expect, test } from "@playwright/test";
import { login, selectByDoubleClick, userSelect } from "../helpers";

/**
 * С мышью запрета нет (globals.css, @media (pointer: coarse)): обычный текст
 * выделяется и на входе, и в кабинете.
 */
test("с мышью обычный текст выделяется", async ({ page }) => {
  await page.goto("/login");
  expect(await page.evaluate(() => matchMedia("(pointer: fine)").matches)).toBe(
    true,
  );
  const heading = page.getByRole("heading").first();
  expect(await userSelect(heading)).not.toBe("none");
  expect(await selectByDoubleClick(page, heading)).not.toBe("");

  await login(page, "student");
  const inCabinet = page.getByRole("heading").filter({ visible: true }).first();
  expect(await userSelect(inCabinet)).not.toBe("none");
  expect(await selectByDoubleClick(page, inCabinet)).not.toBe("");
});
