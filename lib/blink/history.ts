import { isBlinkAttachment, type BlinkAttachment } from "./attachments";
import type { BlinkAnswer } from "./types";

/**
 * История чата Blink — только на этом устройстве (localStorage), отдельно
 * для каждого аккаунта: ключ blk:blink-chat:{аккаунт}. Последние
 * BLINK_HISTORY_MAX сообщений, не старше BLINK_HISTORY_DAYS дней. На сервер
 * не уходит (в модель — только последние обмены с ИИ, aiHistory). Выход
 * (useSignOut → clearLocalData) удаляет все ключи blk:*, и её тоже: компьютер
 * в колледже бывает общим.
 */
export const BLINK_HISTORY_MAX = 50;
export const BLINK_HISTORY_DAYS = 7;
const PREFIX = "blk:blink-chat:";
const VERSION = 1;

export const blinkHistoryKey = (account: string) => `${PREFIX}${account}`;

/**
 * Сообщение чата на устройстве; at — когда отправлено (мс). attachments —
 * вложения (только пути в Storage, имя, размер и тип; сами файлы — в бакете
 * blink-attachments, показ — временной ссылкой).
 */
export type StoredBlinkMessage =
  | {
      id: number;
      at: number;
      role: "user";
      text: string;
      attachments?: BlinkAttachment[];
    }
  | { id: number; at: number; role: "blink"; answer: BlinkAnswer };

type Stored = { v: number; messages: StoredBlinkMessage[] };

/** localStorage, если доступно (приватный режим, заблокированные данные — нет). */
export function deviceStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const valid = (m: unknown): m is StoredBlinkMessage => {
  const x = m as Partial<StoredBlinkMessage> | null;
  if (!x || typeof x.id !== "number" || typeof x.at !== "number") return false;
  if (x.role === "user") {
    const files = (x as { attachments?: unknown }).attachments;
    return (
      typeof (x as { text?: unknown }).text === "string" &&
      (files === undefined ||
        (Array.isArray(files) && files.every(isBlinkAttachment)))
    );
  }
  if (x.role === "blink") {
    const a = (x as { answer?: Partial<BlinkAnswer> }).answer;
    return !!a && typeof a.text === "string";
  }
  return false;
};

/** Не старше BLINK_HISTORY_DAYS и не больше BLINK_HISTORY_MAX последних. */
export function trimBlinkHistory(
  messages: StoredBlinkMessage[],
  now: number,
): StoredBlinkMessage[] {
  const from = now - BLINK_HISTORY_DAYS * 86_400_000;
  return messages.filter((m) => m.at >= from).slice(-BLINK_HISTORY_MAX);
}

export function loadBlinkHistory(
  account: string,
  now = Date.now(),
  storage = deviceStorage(),
): StoredBlinkMessage[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(blinkHistoryKey(account));
    if (!raw) return [];
    const data = JSON.parse(raw) as Partial<Stored> | null;
    if (data?.v !== VERSION || !Array.isArray(data.messages)) return [];
    return trimBlinkHistory(data.messages.filter(valid), now);
  } catch {
    return [];
  }
}

export function saveBlinkHistory(
  account: string,
  messages: StoredBlinkMessage[],
  now = Date.now(),
  storage = deviceStorage(),
) {
  if (!storage) return;
  try {
    const kept = trimBlinkHistory(messages, now);
    if (!kept.length) storage.removeItem(blinkHistoryKey(account));
    else
      storage.setItem(
        blinkHistoryKey(account),
        JSON.stringify({ v: VERSION, messages: kept } satisfies Stored),
      );
  } catch {
    // Хранилище переполнено или недоступно — история живёт, пока открыт экран
  }
}

export function clearBlinkHistory(account: string, storage = deviceStorage()) {
  try {
    storage?.removeItem(blinkHistoryKey(account));
  } catch {
    // Недоступно — чистить нечего
  }
}
