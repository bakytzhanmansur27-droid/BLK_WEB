import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  E2E_DOMAIN,
  E2E_INSTITUTION,
  TURNSTILE_DUMMY_TOKEN,
  e2eTarget,
} from "../config";
import { adminDb } from "../helpers";

/**
 * Ссылки из писем (/auth/confirm?token_hash=…&type=…) на другом устройстве:
 * письмо запрошено «на ПК», ссылка открыта в отдельном контексте браузера
 * с UA телефона — без кук и localStorage, где PKCE хранил бы code verifier.
 * Письма не отправляются: ссылку отдаёт auth.admin.generateLink (тот же
 * token_hash, что подставляет шаблон {{ .TokenHash }}). Аккаунты —
 * одноразовые e2e.link.*@example.com, удаляются после теста.
 */
const PHONE = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
};
const NEW_PASSWORD = "Link-test-password-1";
const created: string[] = [];

const linkEmail = (kind: string) =>
  `e2e.link.${kind}.${Date.now()}@${E2E_DOMAIN}`;

/** Ссылка как в письме: token_hash из generateLink. */
async function emailLink(
  type: "recovery" | "invite",
  email: string,
): Promise<string> {
  const { data, error } = await adminDb().auth.admin.generateLink({
    type,
    email,
  });
  if (error || !data.properties?.hashed_token)
    throw new Error(`generateLink ${type}: ${error?.message}`);
  if (data.user?.id) created.push(data.user.id);
  return `/auth/confirm?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=${type}`;
}

/** Профиль одноразового аккаунта — в учреждении E2E, как у остальных. */
async function placeInE2E(uid: string) {
  await adminDb()
    .from("profiles")
    .update({ role: "student", institution_id: E2E_INSTITUTION })
    .eq("id", uid);
}

/** «Другое устройство»: новый контекст, своих кук и хранилища нет. */
async function onPhone(browser: Browser, path: string) {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto(path);
  return { context, page };
}

async function expectNoTechnicalDetails(page: Page) {
  await expect(page.locator("body")).not.toContainText(
    /pkce|verifier|otp_|token|supabase/i,
  );
}

test.afterAll(async () => {
  const db = adminDb();
  for (const id of created) await db.auth.admin.deleteUser(id);
});

test("сброс пароля: письмо с ПК, ссылка открыта на телефоне → новый пароль", async ({
  browser,
  page,
}) => {
  const email = linkEmail("reset");
  const { data, error } = await adminDb().auth.admin.createUser({
    email,
    password: "Old-password-1",
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  created.push(data.user.id);
  await placeInE2E(data.user.id);

  // «ПК»: форма входа открыта (тут PKCE хранил бы verifier), письмо запрошено
  await page.goto("/login");
  const link = await emailLink("recovery", email);

  const phone = await onPhone(browser, link);
  try {
    await expect(
      phone.page.getByRole("heading", { name: "Задайте новый пароль" }),
    ).toBeVisible();
    await expect(phone.page.getByText(email)).toBeVisible();
    // Токен не остаётся в адресной строке
    expect(phone.page.url()).not.toContain("token_hash");
    await phone.page.getByLabel("Новый пароль").fill(NEW_PASSWORD);
    await phone.page.getByLabel("Повторите пароль").fill(NEW_PASSWORD);
    await phone.page.getByRole("button", { name: "Сохранить и войти" }).click();
    await phone.page.waitForURL((url) => !url.pathname.startsWith("/auth"), {
      timeout: 30_000,
    });
  } finally {
    await phone.context.close();
  }

  // Новый пароль действует
  const t = e2eTarget();
  const probe = createClient(t.supabaseUrl, t.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signIn = await probe.auth.signInWithPassword({
    email,
    password: NEW_PASSWORD,
    options: { captchaToken: TURNSTILE_DUMMY_TOKEN },
  });
  expect(signIn.error?.message).toBeUndefined();

  // Та же ссылка второй раз (ещё одно устройство) — понятный экран ошибки
  const again = await onPhone(browser, link);
  try {
    await expect(
      again.page.getByRole("heading", {
        name: "Ссылка для сброса пароля не сработала",
      }),
    ).toBeVisible();
    await expect(again.page.getByText(/уже была открыта/)).toBeVisible();
    await expectNoTechnicalDetails(again.page);
    await again.page
      .getByRole("button", { name: "Запросить новую ссылку" })
      .click();
    await expect(again.page.getByLabel("Email")).toBeVisible();
    await expect(
      again.page.getByRole("button", { name: "Отправить ссылку" }),
    ).toBeVisible();
  } finally {
    await again.context.close();
  }
});

test("приглашение: ссылка открыта в другом браузере → «Задайте пароль»", async ({
  browser,
}) => {
  const email = linkEmail("invite");
  const link = await emailLink("invite", email);
  await placeInE2E(created[created.length - 1]);

  const phone = await onPhone(browser, link);
  try {
    await expect(
      phone.page.getByRole("heading", { name: "Задайте пароль" }),
    ).toBeVisible();
    await expect(phone.page.getByText(email)).toBeVisible();
    await phone.page.getByLabel("Новый пароль").fill(NEW_PASSWORD);
    await phone.page.getByLabel("Повторите пароль").fill(NEW_PASSWORD);
    await phone.page.getByRole("button", { name: "Сохранить и войти" }).click();
    await phone.page.waitForURL((url) => !url.pathname.startsWith("/auth"), {
      timeout: 30_000,
    });
  } finally {
    await phone.context.close();
  }
});

test("битая ссылка-приглашение — заголовок по типу, без технических деталей", async ({
  page,
}) => {
  await page.goto("/auth/confirm?token_hash=not-a-real-token&type=invite");
  await expect(page).toHaveURL(/\/auth\/link-error/);
  await expect(
    page.getByRole("heading", { name: "Ссылка-приглашение не сработала" }),
  ).toBeVisible();
  await expect(page.getByText(/администратора/)).toBeVisible();
  await expectNoTechnicalDetails(page);
  await expect(
    page.getByRole("button", { name: "Запросить новую ссылку" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Ко входу" })).toBeVisible();
});
