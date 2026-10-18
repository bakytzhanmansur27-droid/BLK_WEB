import { expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  E2E_EMAIL,
  MOCK_GEMINI_BASE,
  TURNSTILE_DUMMY_TOKEN,
  e2eTarget,
  readAccounts,
  writeAccounts,
  type E2EAccounts,
  type E2ERole,
} from "./config";
import { TOTP_STEP_SEC, totp, totpStep } from "./totp";

export function accounts(): E2EAccounts {
  const a = readAccounts();
  if (!a)
    throw new Error("Нет scripts/e2e/.state/accounts.json — npm run e2e:seed");
  return a;
}

/** Секретный ключ staging — только для подготовки и уборки, не в браузере. */
export function adminDb(): SupabaseClient {
  const t = e2eTarget();
  return createClient(t.supabaseUrl, t.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const supabaseOrigin = () => new URL(e2eTarget().supabaseUrl).origin;

/**
 * Код TOTP, которого Supabase ещё не видел: тот же шаг (30 с) повторно не
 * принимается — тогда ждём следующий.
 */
export async function freshTotp(): Promise<string> {
  const a = accounts();
  for (;;) {
    const now = Date.now();
    const step = totpStep(now);
    // До конца шага меньше 3 с — код может истечь по дороге
    const left = TOTP_STEP_SEC * 1000 - (now % (TOTP_STEP_SEC * 1000));
    if (step > a.lastTotpStep && left > 3000) {
      writeAccounts({ ...a, lastTotpStep: step });
      return totp(a.totpSecret, now);
    }
    await new Promise((r) => setTimeout(r, Math.min(left + 200, 31_000)));
  }
}

/**
 * Вход через форму /login: роль → email → пароль → (2FA у админа) → свой
 * кабинет. Возвращает, когда открылся кабинет.
 */
export async function login(page: Page, role: E2ERole) {
  const a = accounts();
  await page.goto("/login");
  const roleLabel = {
    admin: "Админ",
    teacher: "Преподаватель",
    student: "Студент",
  }[role];
  await page
    .getByRole("radiogroup", { name: "Роль" })
    .getByRole("radio", { name: roleLabel })
    .click();
  await page
    .getByLabel(
      role === "student"
        ? "Email или ИИН"
        : role === "teacher"
          ? "Email или логин"
          : "Логин или email",
    )
    .fill(E2E_EMAIL[role]);
  await page.getByLabel("Пароль", { exact: true }).fill(a.password);
  await page.getByRole("button", { name: "Войти в систему" }).click();
  if (role === "admin") {
    await page.waitForURL(/\/auth\/mfa/, { timeout: 30_000 });
    await expect(
      page.getByRole("heading", { name: "Код подтверждения" }),
    ).toBeVisible();
    await page.getByLabel("Код из приложения").fill(await freshTotp());
    await page.getByRole("button", { name: "Войти", exact: true }).click();
  }
  await page.waitForURL((url) => !/\/login|\/auth\//.test(url.pathname), {
    timeout: 45_000,
  });
}

/** Сессия преподавателя без браузера — открыть QR и взять токен. */
export async function teacherClient(): Promise<SupabaseClient> {
  const t = e2eTarget();
  const client = createClient(t.supabaseUrl, t.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email: E2E_EMAIL.teacher,
    password: accounts().password,
    options: { captchaToken: TURNSTILE_DUMMY_TOKEN },
  });
  if (error) throw new Error(`вход преподавателя: ${error.message}`);
  return client;
}

/** Токен QR на пару «сейчас» — как экран QR преподавателя. */
export async function attendanceToken(lessonId: string): Promise<string> {
  const client = await teacherClient();
  const { data: session, error } = await client.rpc("open_attendance_session", {
    p_lesson_id: lessonId,
  });
  if (error) throw new Error(`open_attendance_session: ${error.message}`);
  const id = (session as { id: string }).id;
  const { data, error: e2 } = await client.rpc("attendance_token", {
    p_session_id: id,
  });
  if (e2) throw new Error(`attendance_token: ${e2.message}`);
  return (data as { token: string }).token;
}

export async function setMaintenance(on: boolean) {
  const { error } = await adminDb()
    .from("app_settings")
    .update({
      maintenance: on,
      maintenance_message: on ? "Плановое обновление (E2E)" : "",
    })
    .eq("id", true);
  if (error) throw new Error(`app_settings: ${error.message}`);
}

/** Тела запросов к мок-Gemini (scripts/e2e/server.ts). */
export async function geminiCalls(): Promise<
  { model: string; body: unknown }[]
> {
  return (await fetch(`${MOCK_GEMINI_BASE}/__calls`)).json();
}
export async function clearGeminiCalls() {
  await fetch(`${MOCK_GEMINI_BASE}/__calls`, { method: "DELETE" });
}

/**
 * Не белый экран: тёмный фон приложения и на экране есть текст. Приложение
 * только в тёмной теме (#0a0a0c), даже когда ОС — в светлой.
 */
export async function expectDarkAndNotBlank(page: Page) {
  const state = await page.evaluate(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    const html = getComputedStyle(document.documentElement).backgroundColor;
    return { bg, html, text: document.body.innerText.trim().length };
  });
  expect([state.bg, state.html]).toContain("rgb(10, 10, 12)");
  expect(state.text).toBeGreaterThan(0);
}

/** Выход: экран → «Выйти» → /login (полная перезагрузка). */
export async function expectSignedOut(page: Page) {
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeVisible();
}
