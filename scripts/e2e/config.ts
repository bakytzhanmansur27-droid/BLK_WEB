/**
 * Цель E2E: локальный next start (127.0.0.1) + Supabase staging из
 * .env.staging.local — та же защита от продакшена, что у нагрузочного теста
 * (scripts/load/config.ts → lib/guard.js): адрес сверяется с продакшеном,
 * при совпадении или если сверить не с чем — выход до первого запроса.
 * Плюс assertLooksLikeStaging: у учреждения №1 нет студентов.
 *
 * Данные E2E — отдельное учреждение E2E_INSTITUTION, только @example.com.
 * Пароль аккаунтов и секрет TOTP админа — scripts/e2e/.state/ (.gitignore).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTarget, type Target } from "../load/config";

export const ROOT = join(__dirname, "..", "..");
export const STATE_DIR = join(ROOT, "scripts", "e2e", ".state");
export const ACCOUNTS_FILE = join(STATE_DIR, "accounts.json");
/** storageState Playwright по ролям: scripts/e2e/.state/<role>.json */
export const authFile = (role: E2ERole) => join(STATE_DIR, `${role}.json`);

export const E2E_PORT = Number(process.env.E2E_PORT || 3100);
export const MOCK_GEMINI_PORT = E2E_PORT + 1;
export const E2E_BASE = `http://127.0.0.1:${E2E_PORT}`;
export const MOCK_GEMINI_BASE = `http://127.0.0.1:${MOCK_GEMINI_PORT}`;
/**
 * «Telegram-дежурный» в E2E: фиктивный бот, Bot API — заглушка на том же
 * порту, что мок Gemini (TELEGRAM_API_BASE), CRON_SECRET — только для стенда.
 */
export const E2E_TELEGRAM_TOKEN = "e2e-telegram-token-not-real";
export const E2E_CRON_SECRET = "e2e-cron-secret-not-a-real-secret";

/** Ответ мок-модели Gemini (scripts/e2e/server.ts) — его ищут сценарии. */
export const MOCK_BLINK_ANSWER =
  "Начни с лабораторной: повтори сортировку слиянием и разбери пример на бумаге.";
/**
 * Что «отвечает» мок-модель: тот же текст, но с эмодзи — как бывает у
 * настоящей. Сервер их вырезает (stripEmoji), на экране — MOCK_BLINK_ANSWER.
 */
export const MOCK_GEMINI_TEXT = `📚 ${MOCK_BLINK_ANSWER} 🔥`;

/**
 * Cloudflare Turnstile в E2E: тестовый невидимый ключ сайта (всегда проходит)
 * выдаёт фиктивный токен. Его принимает только тестовый секрет
 * 1x0000000000000000000000000000000AA — так staging может держать CAPTCHA
 * включённой. Без CAPTCHA на staging Supabase токен просто игнорирует.
 * Свой ключ — E2E_TURNSTILE_SITE_KEY (пусто — сборка без Turnstile).
 */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000BB";
export const TURNSTILE_DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
export const E2E_TURNSTILE_SITE_KEY =
  process.env.E2E_TURNSTILE_SITE_KEY ?? TURNSTILE_TEST_SITE_KEY;

export const E2E_INSTITUTION = "e2e00000-0000-4000-8000-000000000001";
export const E2E_DOMAIN = "example.com";

export type E2ERole = "admin" | "teacher" | "student";
export const E2E_EMAIL: Record<E2ERole, string> = {
  admin: `e2e.admin@${E2E_DOMAIN}`,
  teacher: `e2e.teacher@${E2E_DOMAIN}`,
  student: `e2e.student@${E2E_DOMAIN}`,
};

export type E2EAccounts = {
  target: string;
  password: string;
  /** base32, фактор TOTP админа */
  totpSecret: string;
  /** Последний использованный шаг TOTP: Supabase не примет код повторно */
  lastTotpStep: number;
  uids: Record<E2ERole, string>;
  /** Есть ли сейчас пара в окне QR (иначе QR-сценарий пропускается) */
  qrLesson: { id: string; slot: number; date: string } | null;
  seededAt: string;
  /** Засеяны ли экзамены (нет таблицы — сценарии экзаменов пропускаются) */
  exams?: boolean;
  /** Банк вопросов к экзамену (миграция 20261130120000_exam_bank) засеян */
  examBank?: boolean;
};

let cached: Target | null = null;
/** Staging-цель (с проверкой). Печатает одну строку «Цель: …». */
export function e2eTarget(): Target {
  if (!cached) cached = loadTarget({ needSecret: true });
  return cached;
}

export function readAccounts(): E2EAccounts | null {
  if (!existsSync(ACCOUNTS_FILE)) return null;
  return JSON.parse(readFileSync(ACCOUNTS_FILE, "utf8")) as E2EAccounts;
}

export function writeAccounts(a: E2EAccounts) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(ACCOUNTS_FILE, JSON.stringify(a, null, 1));
}
