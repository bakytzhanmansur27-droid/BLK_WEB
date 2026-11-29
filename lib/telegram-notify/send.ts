import "server-only";

import { after } from "next/server";
import { logError } from "@/lib/supabase/errors";
import { fitMessage } from "./format";

/**
 * Отправка в личку владельца через Bot API (sendMessage, parse_mode HTML).
 * Токен и чат — TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (только сервер). Нет
 * их — дежурный выключен целиком: ни отправок, ни записей счётчиков.
 * Ошибки отправки пишутся в лог (без токена и текста) и проглатываются.
 */

const TELEGRAM_API = "https://api.telegram.org";
const TIMEOUT_MS = 5_000;
/** Повтор после 429 / 5xx / сбоя сети — один, не дольше этой паузы. */
const RETRY_MAX_MS = 3_000;

export const telegramConfigured = () =>
  Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim());

/** Дежурный работает: есть бот и секретный ключ базы (состояние и счётчики). */
export const dutyEnabled = () =>
  telegramConfigured() && Boolean(process.env.SUPABASE_SECRET_KEY);

/**
 * Адрес Bot API. TELEGRAM_API_BASE — только для E2E (заглушка на этом же
 * компьютере): принимается лишь http(s)://127.0.0.1 / localhost, иначе —
 * api.telegram.org. Так ошибка в окружении не отправит токен на чужой адрес.
 */
export function telegramEndpoint(): string {
  const raw = process.env.TELEGRAM_API_BASE?.trim();
  if (raw)
    try {
      const url = new URL(raw);
      if (
        /^https?:$/.test(url.protocol) &&
        (url.hostname === "127.0.0.1" || url.hostname === "localhost")
      )
        return url.href.replace(/\/+$/, "");
    } catch {}
  return TELEGRAM_API;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function warn(status: number | string) {
  // Без адреса (в нём токен), текста и объекта ошибки
  console.warn(`[telegram] send failed: ${status}`);
}

/** Отправить сообщение; true — Telegram принял. Никогда не бросает. */
export async function sendTelegram(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return false;
  const url = `${telegramEndpoint()}/bot${token}/sendMessage`;
  const body = JSON.stringify({
    chat_id: chat,
    text: fitMessage(text),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    let retryMs = 1_000;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return true;
      if (res.status !== 429 && res.status < 500) {
        warn(res.status);
        return false;
      }
      const data = (await res.json().catch(() => null)) as {
        parameters?: { retry_after?: number };
      } | null;
      const after = data?.parameters?.retry_after;
      if (typeof after === "number") retryMs = after * 1000;
      warn(res.status);
    } catch (e) {
      warn((e as Error)?.name ?? "network");
    }
    if (attempt === 0) {
      if (retryMs > RETRY_MAX_MS) return false;
      await wait(retryMs);
    }
  }
  return false;
}

/**
 * Работа после ответа: в запросе — after() (ответ не ждёт), вне запроса
 * (onRequestError, скрипты) — просто запуск. Ошибки проглатываются.
 */
export function inBackground(task: () => Promise<unknown>) {
  const safe = () =>
    task().catch((e) => {
      logError("telegram: task", e);
    });
  try {
    after(safe);
  } catch {
    void safe();
  }
}
