import { isBlinkAttachment, type BlinkAttachment } from "./attachments";
import type { BlinkAnswer } from "./types";
import { almatyDate } from "@/lib/data/calendar";

/**
 * История чатов Blink — только на этом устройстве (localStorage), отдельно
 * для каждого аккаунта: ключ blk:blink-chat:{аккаунт}. Чатов несколько
 * (веб — панель истории: «Новый чат», переименовать, удалить; мобилка —
 * текущий чат), не больше BLINK_CHATS_MAX; в каждом — последние
 * BLINK_HISTORY_MAX сообщений, не старше BLINK_HISTORY_DAYS дней. На сервер
 * не уходит (в модель — только последние обмены с ИИ, aiHistory). Выход
 * (useSignOut → clearLocalData) удаляет все ключи blk:*, и её тоже: компьютер
 * в колледже бывает общим.
 */
export const BLINK_HISTORY_MAX = 50;
export const BLINK_HISTORY_DAYS = 7;
const PREFIX = "blk:blink-chat:";
/** v1 — один чат { messages }, читается как один чат v2. */
const VERSION_SINGLE = 1;
const VERSION = 2;
export const BLINK_CHATS_MAX = 30;
export const BLINK_CHAT_TITLE_MAX = 80;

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

/** Чат: title — заданное пользователем имя (иначе — первый вопрос). */
export type BlinkChatThread = {
  id: string;
  title?: string;
  createdAt: number;
  updatedAt: number;
  messages: StoredBlinkMessage[];
};

/** Все чаты аккаунта; active — открытый (может быть ещё пустым и не храниться). */
export type BlinkChats = { active: string; chats: BlinkChatThread[] };

type Stored =
  | { v: typeof VERSION_SINGLE; messages: StoredBlinkMessage[] }
  | { v: typeof VERSION; active: string; chats: BlinkChatThread[] };

/** Чат пустого хранилища: первый вопрос сохранит его под этим id. */
export const FIRST_CHAT_ID = "c0";

export const newChatId = (now = Date.now()) =>
  `c${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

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

const validThread = (t: unknown): t is BlinkChatThread => {
  const x = t as Partial<BlinkChatThread> | null;
  return (
    !!x &&
    typeof x.id === "string" &&
    !!x.id &&
    typeof x.createdAt === "number" &&
    Array.isArray(x.messages) &&
    (x.title === undefined || typeof x.title === "string")
  );
};

/** Чаты: только с сообщениями, свежими; новые сверху; не больше BLINK_CHATS_MAX. */
function normalize(state: BlinkChats, now: number): BlinkChats {
  const chats = state.chats
    .map((c) => {
      const messages = trimBlinkHistory(c.messages.filter(valid), now);
      return {
        ...c,
        messages,
        updatedAt: messages.length ? messages[messages.length - 1].at : 0,
      };
    })
    .filter((c) => c.messages.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, BLINK_CHATS_MAX);
  return { active: state.active || FIRST_CHAT_ID, chats };
}

const EMPTY: BlinkChats = { active: FIRST_CHAT_ID, chats: [] };

/** Все чаты аккаунта (v1 — один чат). Битые данные — пусто. */
export function loadBlinkChats(
  account: string,
  now = Date.now(),
  storage = deviceStorage(),
): BlinkChats {
  if (!storage) return EMPTY;
  try {
    const raw = storage.getItem(blinkHistoryKey(account));
    return raw ? parseChats(raw, now) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function parseChats(raw: string, now: number): BlinkChats {
  const data = JSON.parse(raw) as Partial<Stored> | null;
  if (data?.v === VERSION_SINGLE && Array.isArray(data.messages)) {
    const state = normalize(
      {
        active: FIRST_CHAT_ID,
        chats: [
          {
            id: FIRST_CHAT_ID,
            createdAt: data.messages[0]?.at ?? now,
            updatedAt: 0,
            messages: data.messages,
          },
        ],
      },
      now,
    );
    return state;
  }
  if (data?.v === VERSION && Array.isArray(data.chats)) {
    return normalize(
      {
        active: typeof data.active === "string" ? data.active : FIRST_CHAT_ID,
        chats: data.chats.filter(validThread),
      },
      now,
    );
  }
  return EMPTY;
}

/** Слушатели изменений (панель истории веба): та же вкладка и другие. */
const listeners = new Set<() => void>();

export function subscribeBlinkChats(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(PREFIX)) listener();
  };
  if (typeof window !== "undefined")
    window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined")
      window.removeEventListener("storage", onStorage);
  };
}

export function saveBlinkChats(
  account: string,
  state: BlinkChats,
  now = Date.now(),
  storage = deviceStorage(),
) {
  if (!storage) return;
  try {
    const kept = normalize(state, now);
    // Ни одного чата с сообщениями и открыт первый — ничего не храним
    if (!kept.chats.length && kept.active === FIRST_CHAT_ID)
      storage.removeItem(blinkHistoryKey(account));
    else
      storage.setItem(
        blinkHistoryKey(account),
        JSON.stringify({
          v: VERSION,
          active: kept.active,
          chats: kept.chats,
        } satisfies Stored),
      );
  } catch {
    // Хранилище переполнено или недоступно — история живёт, пока открыт экран
  }
  listeners.forEach((l) => l());
}

/** Изменить чаты аккаунта: прочитать, применить, записать. */
function update(
  account: string,
  change: (state: BlinkChats) => BlinkChats,
  now: number,
  storage: Storage | null,
) {
  saveBlinkChats(account, change(loadBlinkChats(account, now, storage)), now, storage);
}

/** Сообщения чата (по умолчанию — открытого). */
export function loadBlinkHistory(
  account: string,
  now = Date.now(),
  storage = deviceStorage(),
  chatId?: string,
): StoredBlinkMessage[] {
  const state = loadBlinkChats(account, now, storage);
  const id = chatId ?? state.active;
  return state.chats.find((c) => c.id === id)?.messages ?? [];
}

export function saveBlinkHistory(
  account: string,
  messages: StoredBlinkMessage[],
  now = Date.now(),
  storage = deviceStorage(),
  chatId?: string,
) {
  update(
    account,
    (state) => {
      const id = chatId ?? state.active;
      const old = state.chats.find((c) => c.id === id);
      const thread: BlinkChatThread = {
        id,
        ...(old?.title ? { title: old.title } : {}),
        createdAt: old?.createdAt ?? messages[0]?.at ?? now,
        updatedAt: 0,
        messages,
      };
      return {
        active: state.active,
        chats: [thread, ...state.chats.filter((c) => c.id !== id)],
      };
    },
    now,
    storage,
  );
}

/** «Очистить чат» / удалить чат: открытый удалён — открывается новый пустой. */
export function clearBlinkHistory(
  account: string,
  storage = deviceStorage(),
  chatId?: string,
  now = Date.now(),
) {
  update(
    account,
    (state) => {
      const id = chatId ?? state.active;
      const chats = state.chats.filter((c) => c.id !== id);
      const active =
        id !== state.active
          ? state.active
          : chats.length
            ? newChatId(now)
            : FIRST_CHAT_ID;
      return { active, chats };
    },
    now,
    storage,
  );
}

/** «Новый чат»: открытый пустой — остаётся им же. Возвращает id. */
export function startBlinkChat(
  account: string,
  now = Date.now(),
  storage = deviceStorage(),
): string {
  const state = loadBlinkChats(account, now, storage);
  if (!state.chats.some((c) => c.id === state.active)) return state.active;
  const id = newChatId(now);
  saveBlinkChats(account, { ...state, active: id }, now, storage);
  return id;
}

export function selectBlinkChat(
  account: string,
  chatId: string,
  now = Date.now(),
  storage = deviceStorage(),
) {
  update(account, (state) => ({ ...state, active: chatId }), now, storage);
}

/** Переименовать: пустое имя — снова первый вопрос. */
export function renameBlinkChat(
  account: string,
  chatId: string,
  title: string,
  now = Date.now(),
  storage = deviceStorage(),
) {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, BLINK_CHAT_TITLE_MAX);
  update(
    account,
    (state) => ({
      ...state,
      chats: state.chats.map((c) => {
        if (c.id !== chatId) return c;
        const { title: _old, ...rest } = c;
        void _old;
        return clean ? { ...rest, title: clean } : rest;
      }),
    }),
    now,
    storage,
  );
}

/** Имя чата: заданное, иначе первый вопрос (null — без текста, только файлы). */
export function blinkChatTitle(chat: BlinkChatThread): string | null {
  if (chat.title) return chat.title;
  const first = chat.messages.find((m) => m.role === "user");
  if (!first || first.role !== "user") return null;
  return first.text.replace(/\s+/g, " ").trim() || null;
}

export type BlinkChatGroup = "today" | "yesterday" | "earlier";

/** Группа в панели истории — по дню последнего сообщения (Алматы). */
export function blinkChatGroup(updatedAt: number, now: number): BlinkChatGroup {
  const day = (t: number) => almatyDate(new Date(t).toISOString());
  const d = day(updatedAt);
  if (d === day(now)) return "today";
  if (d === day(now - 86_400_000)) return "yesterday";
  return "earlier";
}
