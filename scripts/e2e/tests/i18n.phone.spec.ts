import { type BrowserContext, expect, test } from "@playwright/test";
import { E2E_EMAIL } from "../config";
import {
  accountLocale,
  accounts,
  openSettingsSection,
  setAccountLocale,
} from "../helpers";

/**
 * Язык: вход, Главная, смена и сохранение в профиль и куку, выход.
 * Аккаунт студента общий со всеми сценариями: язык возвращается запросом в
 * базу, а не кнопкой — кнопка не дождалась бы записи.
 */
test.beforeEach(() => setAccountLocale("student", "ru"));
test.afterEach(() => setAccountLocale("student", "ru"));

const cookie = async (context: BrowserContext) =>
  (await context.cookies()).find((c) => c.name === "blk_locale")?.value;

test("вход и Главная на казахском, смена языка сохраняется", async ({
  page,
  context,
}) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));

  await page.goto("/login");
  await page.getByRole("button", { name: "Қазақша" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");
  await expect(page.getByRole("button", { name: "Жүйеге кіру" })).toBeVisible();
  expect(await cookie(context)).toBe("kk");

  await page.getByLabel("Логин немесе email").fill(E2E_EMAIL.student);
  await page.getByLabel("Құпиясөз", { exact: true }).fill(accounts().password);
  await page.getByRole("button", { name: "Жүйеге кіру" }).click();
  await page.waitForURL(/\/m\/student/, { timeout: 45_000 });
  await expect(page.getByRole("button", { name: /^Бағалар/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");
  // Выбор на экране входа дошёл до профиля
  await expect.poll(() => accountLocale("student")).toBe("kk");

  // Перезагрузка: язык не теряется, адрес тот же
  const address = page.url();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Бағалар/ })).toBeVisible();
  expect(page.url()).toBe(address);

  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Баптаулар" })
    .click();
  await openSettingsSection(page, "Тіл");
  await page.getByRole("radio", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // Перезагрузка оставляет «Настройки» — на Главную островом
  await page.locator('[data-open="home"]').filter({ visible: true }).click();
  await expect(page.getByRole("button", { name: /^Grades/ })).toBeVisible();
  expect(await cookie(context)).toBe("en");
  expect(await accountLocale("student")).toBe("en");

  // Выход: экран входа остаётся на выбранном языке
  await page
    .getByRole("button", { name: /^Profile/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(crashes).toEqual([]);
});

test("без куки язык приходит из профиля", async ({ page, context }) => {
  await setAccountLocale("student", "kk");
  await page.goto("/login");
  await page.getByLabel("Логин или email").fill(E2E_EMAIL.student);
  await page.getByLabel("Пароль", { exact: true }).fill(accounts().password);
  await page.getByRole("button", { name: "Войти в систему" }).click();
  await page.waitForURL(/\/m\/student/, { timeout: 45_000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");
  await expect(page.getByRole("button", { name: /^Бағалар/ })).toBeVisible();
  expect(await cookie(context)).toBe("kk");
});

test("кука прошлого пользователя не меняет язык в чужом профиле", async ({
  page,
  context,
}) => {
  await page.goto("/login");
  await context.addCookies([
    { name: "blk_locale", value: "en", url: new URL(page.url()).origin },
  ]);
  await page.reload();
  await page.getByLabel("Login or email").fill(E2E_EMAIL.student);
  await page.getByLabel("Password", { exact: true }).fill(accounts().password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/m\/student/, { timeout: 45_000 });
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByRole("button", { name: /^Оценки/ })).toBeVisible();
  expect(await accountLocale("student")).toBe("ru");
});

test("вход не ждёт полный словарь: первый экран — из малого набора", async ({
  page,
  context,
}) => {
  await page.goto("/login");
  await context.addCookies([
    { name: "blk_locale", value: "kk", url: new URL(page.url()).origin },
  ]);
  await page.route(/\/i18n\/kk-base\./, (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("button", { name: "Жүйеге кіру" })).toBeVisible();
  await expect(page.getByLabel("Логин немесе email")).toBeVisible();
  await expect(page.getByText("Құпиясөзді ұмыттыңыз ба?")).toBeVisible();
});

test("ошибка входа — на языке экрана", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Қазақша" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");
  await page.getByLabel("Логин немесе email").fill(E2E_EMAIL.student);
  await page.getByLabel("Құпиясөз", { exact: true }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Жүйеге кіру" }).click();
  await expect(page.getByText("Email немесе құпиясөз қате")).toBeVisible();
});
