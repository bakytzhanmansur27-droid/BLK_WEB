import { expect, test, type Page } from "@playwright/test";
import { CAPTCHA_ERROR } from "../../../lib/auth/turnstile";
import {
  E2E_EMAIL,
  E2E_TURNSTILE_SITE_KEY,
  TURNSTILE_DUMMY_TOKEN,
} from "../config";
import { accounts, login } from "../helpers";

/**
 * Cloudflare Turnstile на входе: сборка E2E — с тестовым невидимым ключом,
 * который всегда проходит (config.ts). Остальные сценарии входят через ту же
 * форму, здесь — что токен доходит до /api/auth/login, CSP его пускает, а
 * недоступный Turnstile даёт понятную ошибку без отправки пароля.
 */
test.skip(!E2E_TURNSTILE_SITE_KEY, "сборка без Turnstile");

const TURNSTILE = "https://challenges.cloudflare.com";

async function fillStudentForm(page: Page) {
  await page.goto("/login");
  await page
    .getByRole("radiogroup", { name: "Роль" })
    .getByRole("radio", { name: "Студент" })
    .click();
  await page.getByLabel("Email или ИИН").fill(E2E_EMAIL.student);
  await page.getByLabel("Пароль", { exact: true }).fill(accounts().password);
}

test("вход: токен Turnstile уходит в /api/auth/login, CSP без нарушений", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  const csp = page
    .waitForResponse((r) => new URL(r.url()).pathname === "/login")
    .then((r) => r.headers()["content-security-policy"] ?? "");
  const loginRequest = page.waitForRequest(
    (r) => new URL(r.url()).pathname === "/api/auth/login",
  );

  await login(page, "student");

  const policy = await csp;
  expect(policy).toMatch(/frame-src https:\/\/challenges\.cloudflare\.com/);
  expect(policy).toMatch(
    /script-src [^;]*https:\/\/challenges\.cloudflare\.com/,
  );
  const body = (await loginRequest).postDataJSON() as {
    captchaToken?: string;
  };
  expect(body.captchaToken).toBe(TURNSTILE_DUMMY_TOKEN);
  expect(violations).toEqual([]);
});

test("Turnstile недоступен: понятная ошибка, пароль на сервер не уходит", async ({
  page,
}) => {
  await page.route(`${TURNSTILE}/**`, (route) => route.abort("failed"));
  let sent = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/auth/login") sent++;
  });

  await fillStudentForm(page);
  await page.getByRole("button", { name: "Войти в систему" }).click();

  await expect(page.getByText(CAPTCHA_ERROR)).toBeVisible();
  // Форма снова доступна — можно повторить
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeEnabled();
  expect(sent).toBe(0);
  await expect(page).toHaveURL(/\/login/);
});
