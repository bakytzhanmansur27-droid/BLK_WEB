import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { readXlsx } from "../../../lib/xlsx";
import { login } from "../helpers";

/** Кабинеты на kk и en: страницы без ошибок и Excel на языке пользователя. */
const setLocale = async (page: Page, locale: string) => {
  await page
    .context()
    .addCookies([
      { name: "blk_locale", value: locale, url: new URL(page.url()).origin },
    ]);
};

const PAGES = [
  "/admin",
  "/students",
  "/teachers",
  "/groups",
  "/schedule",
  "/payments",
  "/certificates",
  "/institution",
  "/settings",
  "/analytics",
];

for (const locale of ["kk", "en"])
  test(`админ на ${locale}: страницы без ошибок гидратации`, async ({ page }) => {
    const crashes: string[] = [];
    page.on("pageerror", (e) => crashes.push(`${page.url()}: ${e.message}`));
    await login(page, "admin");
    await setLocale(page, locale);
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await page.waitForLoadState("networkidle");
    }
    expect(crashes).toEqual([]);
  });

test("Excel: заголовки на языке пользователя", async ({ page }) => {
  await login(page, "admin");
  await setLocale(page, "en");
  await page.goto("/students");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await (await download).path();
  const [header] = await readXlsx(new Uint8Array(readFileSync(file)));
  expect(header).toContain("Full name");
  expect(header).toContain("Group");
  expect(header.join(" ")).not.toMatch(/[А-Яа-яЁё]/);
});

// Chromium не знает kk-KZ: через Intl здесь было «M11 5, Thu»
for (const [locale, date] of [
  ["ru", /^[А-ЯЁ][а-яё]+, \d{1,2} [а-яё]+$/],
  ["kk", /^\d{1,2} [а-яәіңғүұқөһ]+, [а-яәіңғүұқөһ]+$/],
  ["en", /^[A-Z][a-z]+ \d{1,2} [A-Z][a-z]+$/],
] as const)
  test(`дата в шапке преподавателя на ${locale}`, async ({ page }) => {
    await login(page, "teacher");
    await setLocale(page, locale);
    await page.goto("/teacher");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const text = page.locator("header h1 + p");
    await expect(text).not.toHaveText(/кабинет|cabinet|кабинеті/i);
    const shown = (await text.innerText()).replace(/^./, (c) => c.toUpperCase());
    expect(locale === "kk" ? shown.toLowerCase() : shown).toMatch(date);
  });
