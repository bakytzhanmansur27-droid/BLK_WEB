import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_EMAIL, type E2ERole } from "../config";
import {
  accountFullName as accountName,
  adminDb,
  login,
  setAccountLocale,
} from "../helpers";
import { TERMS_VERSION } from "../../../lib/legal/terms";

/**
 * Тексты соглашения и раздела «Помощь» на вебе (десктоп), три роли × три
 * языка — настоящий вход, настоящие словари, без подмены ответов. Проверяется
 * то, что видит человек: у заголовков и кнопок есть надписи, у пунктов
 * соглашения — текст, а не только номера.
 *
 * Состояние «не принимал» ставится в базе TEST (profiles.terms_version) и
 * снимается нажатием «Принимаю» — настоящим accept_terms. Сценарии идут
 * по одному (workers: 1), другие файлы в это время аккаунт не трогают.
 */
const ROLES = ["student", "teacher", "admin"] as const;
const LANGS = ["ru", "kk", "en"] as const;

async function migrated() {
  const { error } = await adminDb()
    .from("profiles")
    .select("terms_version")
    .limit(1);
  return !error;
}

async function setTerms(role: E2ERole, version: string | null) {
  const { error } = await adminDb()
    .from("profiles")
    .update({ terms_version: version })
    .eq("email", E2E_EMAIL[role]);
  if (error) throw new Error(error.message);
}

/** Строка согласия: ФИО аккаунта целиком, без подстановок и обрезки. */
async function expectConsent(scope: Locator, name: string) {
  const line = scope.locator("[data-terms-consent]");
  // У всех аккаунтов сида есть ФИО (у админа — длинное, в профиле); строка
  // появляется, когда загружены данные кабинета
  expect(name, "ФИО аккаунта").not.toBe("");
  await expect(line).toContainText(name);
  const text = (await line.innerText()).replace(/\s+/g, " ").trim();
  expect(text.length).toBeGreaterThan(40);
  expect(text).not.toContain("{name}");
  // Не обрезана: текст целиком в своей строке
  const clipped = await line.evaluate(
    (el) => el.scrollWidth > el.clientWidth + 1,
  );
  expect(clipped).toBe(false);
}

/** Текст соглашения: у каждого раздела — название, у каждого пункта — текст. */
async function expectTermsText(scope: Locator) {
  const headings = scope.locator("ol > li > h3");
  await expect(headings.first()).toBeVisible();
  const titles = await headings.allInnerTexts();
  expect(titles.length).toBeGreaterThanOrEqual(8);
  for (const title of titles)
    expect(title.trim(), "заголовок раздела").toMatch(/^\d+\.\s+\S.{2,}/);
  const items = await scope.locator("ol ol > li").all();
  expect(items.length).toBeGreaterThanOrEqual(30);
  for (const item of items) {
    const [number, text] = await item
      .locator(":scope > span")
      .allInnerTexts();
    expect(number.trim()).toMatch(/^\d+\.\d+\.$/);
    expect(text?.trim().length ?? 0, `пункт ${number}`).toBeGreaterThan(20);
  }
}

/** Раздел «Помощь» / «О приложении» своей роли — раскрыт, с заголовком. */
async function openHelp(page: Page, role: E2ERole) {
  const id = role === "admin" ? "admin.about" : "cabinet.help";
  await page.goto(role === "admin" ? "/settings" : `/${role}#settings`);
  const section = page
    .locator(`[data-settings-section="${id}"]`)
    .filter({ visible: true });
  const header = section.locator("> h2 > button");
  await expect(header).toBeVisible();
  const title = (await header.innerText()).trim();
  expect(title.length, "заголовок раздела «Помощь»").toBeGreaterThan(2);
  if ((await header.getAttribute("aria-expanded")) !== "true")
    await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
  return section;
}

/**
 * Словарь страницы не от этого кода (вкладка открыта до обновления, ответ
 * из кеша): без ключей соглашения и другой версии. Страница один раз
 * перезагружается и получает свой словарь — текст на месте.
 */
test("словарь от другой сборки — страница перезагружается, тексты на месте", async ({
  page,
}) => {
  await login(page, "student");
  let stale = 0;
  await page.route(/\/i18n\/ru-student\.[0-9a-f]+\.js$/, async (route) => {
    if (stale++ > 0) return route.continue();
    const body = await (await route.fetch()).text();
    // Старая сборка: другая версия, текстов соглашения ещё нет
    const old = body
      .replace(/"version":"[0-9a-f]+"/, '"version":"000000000000"')
      .replace(/"messages":\{/, '"messages":{"_":"_",');
    await route.fulfill({ body: old, contentType: "application/javascript" });
  });
  // С /student на /student#settings браузер документ не грузит — сначала уйти
  await page.goto("about:blank");
  const loads: string[] = [];
  page.on("load", () => loads.push(page.url()));
  await page.goto("/student#settings");
  await expect.poll(() => loads.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  expect(stale).toBeGreaterThanOrEqual(2);
  const section = await openHelp(page, "student");
  await expect(section.locator("[data-terms-entry]")).toHaveText(/\S{5,}/);
});

for (const lang of LANGS)
  for (const role of ROLES)
    test(`${role}, ${lang}: экран соглашения при входе и окно в настройках — с текстом`, async ({
      page,
    }) => {
      test.skip(
        !(await migrated()),
        "миграция 20261119120000_terms_acceptance ещё не применена к TEST",
      );
      test.setTimeout(150_000);
      const name = await accountName(role);
      await setTerms(role, null);
      try {
        // Вход — на русском (помощник ищет подписи формы и 2FA по-русски),
        // затем язык аккаунта и кука, как после выбора в настройках
        await login(page, role);
        await setAccountLocale(role, lang);
        await page.context().addCookies([
          { name: "blk_locale", value: lang, url: new URL(page.url()).origin },
        ]);
        await page.reload();
        const gate = page.locator("[data-terms-gate]");

        await test.step("экран при входе: разделы, пункты, «Принимаю» с надписью", async () => {
          await expect(gate).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
          expect((await gate.locator("h1").innerText()).trim().length).toBeGreaterThan(5);
          await expectTermsText(gate);
          await expectConsent(gate, name);
          const accept = gate.locator("[data-terms-accept]");
          const label = (await accept.innerText()).trim();
          expect(label.length, "надпись кнопки «Принимаю»").toBeGreaterThan(3);
          await expect(accept).toHaveAccessibleName(label);
          await accept.click();
          await expect(gate).toHaveCount(0);
        });

        await test.step("настройки: «Помощь», строка и окно соглашения", async () => {
          const section = await openHelp(page, role);
          const row = section.locator("[data-terms-entry]");
          const rowName = (await row.innerText()).trim();
          expect(rowName.length, "название строки соглашения").toBeGreaterThan(5);
          await row.click();
          const dialog = page.getByRole("dialog", { name: rowName });
          await expect(dialog).toBeVisible();
          await expectTermsText(dialog);
          await expectConsent(dialog, name);
          await expect(
            dialog.getByText(new RegExp(TERMS_VERSION.replace(/-/g, "\\-"))),
          ).toBeVisible();
          // Только чтение: кнопки принятия нет
          await expect(dialog.locator("[data-terms-accept]")).toHaveCount(0);
        });
      } finally {
        await setTerms(role, TERMS_VERSION);
        await setAccountLocale(role, "ru");
      }
    });
