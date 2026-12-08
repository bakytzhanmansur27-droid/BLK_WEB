import {
  expect,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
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

/** Язык аккаунта напрямую: подготовка и уборка сценариев перевода. */
export async function setAccountLocale(role: E2ERole, locale: string) {
  const { error } = await adminDb()
    .from("profiles")
    .update({ locale })
    .eq("email", E2E_EMAIL[role]);
  if (error) throw new Error(error.message);
}

export async function accountLocale(role: E2ERole): Promise<string> {
  const { data, error } = await adminDb()
    .from("profiles")
    .select("locale")
    .eq("email", E2E_EMAIL[role])
    .single();
  if (error) throw new Error(error.message);
  return data.locale as string;
}

/**
 * ФИО в строке согласия — как его берёт кабинет (consentName): запись
 * студента / преподавателя, у админа — профиль.
 */
export async function accountFullName(role: E2ERole): Promise<string> {
  const db = adminDb();
  const { data } =
    role === "admin"
      ? await db
          .from("profiles")
          .select("full_name")
          .eq("email", E2E_EMAIL[role])
          .single()
      : await db
          .from(role === "student" ? "students" : "teachers")
          .select("full_name")
          .eq("email", E2E_EMAIL[role])
          .single();
  return ((data?.full_name as string | undefined) ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export const supabaseOrigin = () => new URL(e2eTarget().supabaseUrl).origin;

/**
 * Код выкатили раньше миграции: PostgREST отвечает, что таблиц и функций ещё
 * нет. Так сценарий запасного пути работает и на базе с применённым SQL.
 */
export async function simulatePendingSchema(
  page: Page,
  { tables = [], rpcs = [] }: { tables?: string[]; rpcs?: string[] },
) {
  const origin = supabaseOrigin();
  for (const table of tables)
    await page.route(`${origin}/rest/v1/${table}?*`, (route) =>
      route.fulfill({
        status: 404,
        json: { code: "PGRST205", message: `Could not find ${table}` },
      }),
    );
  for (const rpc of rpcs)
    await page.route(`${origin}/rest/v1/rpc/${rpc}`, (route) =>
      route.fulfill({
        status: 404,
        json: { code: "PGRST202", message: `Could not find ${rpc}` },
      }),
    );
}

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
 * Вход через форму /login: email → пароль → (2FA у админа) → свой
 * кабинет. Возвращает, когда открылся кабинет.
 */
export async function login(page: Page, role: E2ERole) {
  const a = accounts();
  await page.goto("/login");
  // Одна форма для всех ролей: кабинет выбирает база по аккаунту
  const email = page.getByLabel("Логин или email");
  const password = page.getByLabel("Пароль", { exact: true });
  // WebKit: ввод до гидратации React сбрасывает — заполняем, пока не останется
  await expect(async () => {
    await email.fill(E2E_EMAIL[role]);
    await password.fill(a.password);
    await expect(email).toHaveValue(E2E_EMAIL[role], { timeout: 500 });
  }).toPass({ timeout: 15_000 });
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

export const userSelect = (el: Locator) =>
  el.evaluate((node) => getComputedStyle(node).userSelect);

/** Выделение после двойного клика в середину элемента. */
export async function selectByDoubleClick(page: Page, el: Locator) {
  // По центру: снизу экран закрывает навигация
  await el.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const box = await el.boundingBox();
  if (!box) throw new Error("Элемент не на экране");
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await page.mouse.dblclick(
    box.x + Math.min(box.width / 2, 40),
    box.y + box.height / 2,
  );
  return page.evaluate(() => window.getSelection()?.toString() ?? "");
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
/**
 * Вызовы модели за ответом — без фонового извлечения памяти Blink (оно
 * приходит после ответа и было бы «последним вызовом»).
 */
export async function answerCalls() {
  return (await geminiCalls()).filter(
    (c) => !JSON.stringify(c.body).includes("долговременную память"),
  );
}
/** Сообщения заглушки Telegram (scripts/e2e/server.ts). */
export async function telegramMessages(): Promise<
  { chat_id: string; text: string; parse_mode: string }[]
> {
  return (await fetch(`${MOCK_GEMINI_BASE}/__telegram`)).json();
}
export async function clearTelegramMessages() {
  await fetch(`${MOCK_GEMINI_BASE}/__telegram`, { method: "DELETE" });
}
export async function clearGeminiCalls() {
  await fetch(`${MOCK_GEMINI_BASE}/__calls`, { method: "DELETE" });
}

/**
 * Не белый экран: тёмный фон приложения и на экране есть текст. Приложение
 * только в тёмной теме (#0a0a0c), даже когда ОС — в светлой.
 */
/** Фон приложения и фон зоны стекла (app/glass.css). */
const DARK_BACKGROUNDS = ["rgb(10, 10, 12)", "rgb(7, 7, 11)"];

export async function expectDarkAndNotBlank(page: Page) {
  const state = await page.evaluate(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    const html = getComputedStyle(document.documentElement).backgroundColor;
    return { bg, html, text: document.body.innerText.trim().length };
  });
  // Кабинеты студента (стекло): фон — на html, body прозрачен, под ним пятна
  expect(
    [state.bg, state.html].filter((c) => DARK_BACKGROUNDS.includes(c)),
  ).not.toHaveLength(0);
  expect(state.text).toBeGreaterThan(0);
}

/**
 * Blink — экран внутри мобилки: карточка «Спроси Blink» → #blink и поле
 * ввода, «Назад» → снова кабинет. Ни страницы с сервера (документ / RSC), ни
 * повторных запросов кабинета (профиль, notify_deadlines — так было, когда
 * Blink был отдельной страницей и кабинет монтировался заново).
 */
export async function expectBlinkInApp(page: Page, home: string) {
  const card = page.getByRole("button", { name: /Спроси Blink|^Blink AI/ });
  await expect(card).toBeVisible();
  const requests: string[] = [];
  const track = (r: Request) => {
    const url = r.url();
    if (
      r.resourceType() === "document" ||
      url.includes("_rsc=") ||
      /\/rest\/v1\/(profiles|rpc\/notify_deadlines)\b/.test(url)
    )
      requests.push(url);
  };
  page.on("request", track);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`${home}#blink$`));
  await expect(page.getByLabel("Вопрос для Blink")).toBeVisible();
  await page
    .getByRole("button", { name: "Назад" })
    .filter({ visible: true })
    .click();
  await expect(card).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${home}$`));
  page.off("request", track);
  expect(requests).toEqual([]);
}

/** Выход: экран → «Выйти» → /login без ?next= (полная перезагрузка). */
export async function expectSignedOut(page: Page) {
  await page.waitForURL(/\/login$/, { timeout: 30_000 });
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeVisible();
}

/**
 * Раскрыть раздел настроек (CollapsibleSection), если он свёрнут: по
 * умолчанию раскрыт только первый, содержимое свёрнутого — inert.
 */
/**
 * Мобилка студента — на Главную. Перезагрузка и переход на тот же адрес
 * оставляют прежний экран (история экранов, screen-history.ts), поэтому
 * после goto — остров «Главная».
 */
export async function gotoMobileHome(page: Page, path = "/m/student") {
  await page.goto(path);
  await page.locator('[data-open="home"]').filter({ visible: true }).click();
}

export async function openSettingsSection(
  scope: Page | Locator,
  title: string,
) {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const button = scope
    .locator("[data-settings-section] > h2 > button")
    .filter({ hasText: new RegExp(`^${escaped}$`) })
    .filter({ visible: true })
    .first();
  if ((await button.getAttribute("aria-expanded")) !== "true")
    await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}

/** Сессия любого E2E-аккаунта без браузера (пароль прогона): проверки RLS. */
export async function sessionClient(email: string): Promise<SupabaseClient> {
  const t = e2eTarget();
  const client = createClient(t.supabaseUrl, t.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email,
    password: accounts().password,
    options: { captchaToken: TURNSTILE_DUMMY_TOKEN },
  });
  if (error) throw new Error(`вход ${email}: ${error.message}`);
  return client;
}
