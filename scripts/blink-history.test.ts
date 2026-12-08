/**
 * История чата Blink на устройстве (lib/blink/history.ts): после перезагрузки
 * на месте, после выхода (clearLocalData из useSignOut) — пусто, у другого
 * пользователя на том же устройстве — пусто; последние 50 сообщений, не
 * старше 7 дней. localStorage — подмена в памяти.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BLINK_HISTORY_DAYS,
  BLINK_HISTORY_MAX,
  BLINK_CHATS_MAX,
  blinkChatGroup,
  blinkChatTitle,
  blinkHistoryKey,
  clearBlinkHistory,
  FIRST_CHAT_ID,
  loadBlinkChats,
  loadBlinkHistory,
  renameBlinkChat,
  saveBlinkHistory,
  selectBlinkChat,
  startBlinkChat,
  type StoredBlinkMessage,
} from "../lib/blink/history";
import { clearLocalData } from "../lib/local-data";

/** Storage в памяти — как localStorage браузера. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

const NOW = Date.parse("2026-10-15T12:00:00+05:00");
const DAY = 86_400_000;
const USER_A = "00000000-0000-4000-8000-0000000000aa";
const USER_B = "00000000-0000-4000-8000-0000000000bb";

const chat = (n: number, at = NOW): StoredBlinkMessage[] =>
  Array.from({ length: n }, (_, i) =>
    i % 2
      ? {
          id: i,
          at,
          role: "blink",
          answer: { text: `ответ ${i}`, source: "ai" },
        }
      : { id: i, at, role: "user", text: `вопрос ${i}` },
  );

describe("история Blink на устройстве", () => {
  it("после перезагрузки — на месте (тот же localStorage)", () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(4), NOW, storage);
    const restored = loadBlinkHistory(USER_A, NOW + 60_000, storage);
    assert.deepEqual(restored, chat(4));
  });

  it("после выхода — пусто; остальные blk:* тоже удалены, чужие ключи — нет", () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(4), NOW, local);
    local.setItem("blk:test-draft:t1:ST-1", "{}");
    local.setItem("other-app", "keep");
    session.setItem("blk:intro-seen", "1");
    clearLocalData(local, session); // как useSignOut с Supabase
    assert.deepEqual(loadBlinkHistory(USER_A, NOW, local), []);
    assert.equal(local.getItem("blk:test-draft:t1:ST-1"), null);
    assert.equal(local.getItem("other-app"), "keep");
    assert.equal(session.length, 0);
  });

  it("демо: выход оставляет демо-базу blk:data, историю удаляет", () => {
    const local = new MemoryStorage();
    local.setItem("blk:data", "{}");
    saveBlinkHistory("demo-student-ST-24002", chat(2), NOW, local);
    clearLocalData(local, null, "blk:data");
    assert.equal(local.getItem("blk:data"), "{}");
    assert.deepEqual(loadBlinkHistory("demo-student-ST-24002", NOW, local), []);
  });

  it("у другого пользователя на том же устройстве — пусто", () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(4), NOW, storage);
    assert.deepEqual(loadBlinkHistory(USER_B, NOW, storage), []);
    assert.notEqual(blinkHistoryKey(USER_A), blinkHistoryKey(USER_B));
    // Своя история B не трогает историю A
    saveBlinkHistory(USER_B, chat(2), NOW, storage);
    assert.equal(loadBlinkHistory(USER_A, NOW, storage).length, 4);
  });

  it(`не больше ${BLINK_HISTORY_MAX} последних сообщений`, () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(70), NOW, storage);
    const kept = loadBlinkHistory(USER_A, NOW, storage);
    assert.equal(kept.length, BLINK_HISTORY_MAX);
    assert.equal(kept[0].id, 20);
    assert.equal(kept.at(-1)!.id, 69);
  });

  it(`не старше ${BLINK_HISTORY_DAYS} дней — и при сохранении, и при чтении`, () => {
    const storage = new MemoryStorage();
    const old = chat(2, NOW - 8 * DAY);
    const fresh = chat(2, NOW - DAY).map((m) => ({ ...m, id: m.id + 10 }));
    saveBlinkHistory(USER_A, [...old, ...fresh], NOW, storage);
    assert.deepEqual(
      loadBlinkHistory(USER_A, NOW, storage).map((m) => m.id),
      [10, 11],
    );
    // Через неделю после последнего сообщения — пусто
    assert.deepEqual(loadBlinkHistory(USER_A, NOW + 7 * DAY, storage), []);
  });

  it("«Очистить чат» — пусто, запись удалена", () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(4), NOW, storage);
    clearBlinkHistory(USER_A, storage);
    assert.equal(storage.getItem(blinkHistoryKey(USER_A)), null);
    assert.deepEqual(loadBlinkHistory(USER_A, NOW, storage), []);
  });

  it("пустой чат — ключ не хранится; битые данные — пусто, без исключения", () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, [], NOW, storage);
    assert.equal(storage.length, 0);
    storage.setItem(blinkHistoryKey(USER_A), "{не json");
    assert.deepEqual(loadBlinkHistory(USER_A, NOW, storage), []);
    storage.setItem(
      blinkHistoryKey(USER_A),
      JSON.stringify({ v: 1, messages: [{ id: 1, role: "user" }, ...chat(2)] }),
    );
    assert.equal(loadBlinkHistory(USER_A, NOW, storage).length, 2);
  });

  it("без localStorage (сервер, приватный режим) — пусто", () => {
    assert.deepEqual(loadBlinkHistory(USER_A, NOW, null), []);
    saveBlinkHistory(USER_A, chat(2), NOW, null);
  });
});

describe("несколько чатов (веб: панель истории)", () => {
  it("старая история (v1) — один чат, мобилка открывает его же", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      blinkHistoryKey(USER_A),
      JSON.stringify({ v: 1, messages: chat(4) }),
    );
    const state = loadBlinkChats(USER_A, NOW, storage);
    assert.equal(state.chats.length, 1);
    assert.equal(state.active, FIRST_CHAT_ID);
    assert.equal(loadBlinkHistory(USER_A, NOW, storage).length, 4);
  });

  it("«Новый чат» — пустой открытый, прежний остаётся в списке", () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(4), NOW, storage);
    const first = loadBlinkChats(USER_A, NOW, storage).active;
    const id = startBlinkChat(USER_A, NOW + 1000, storage);
    assert.notEqual(id, first);
    // Пустой открытый — второй «Новый чат» его же и возвращает
    assert.equal(startBlinkChat(USER_A, NOW + 2000, storage), id);
    assert.deepEqual(loadBlinkHistory(USER_A, NOW, storage), []);
    saveBlinkHistory(USER_A, chat(2, NOW + 3000), NOW + 3000, storage);
    const state = loadBlinkChats(USER_A, NOW + 3000, storage);
    assert.deepEqual(
      state.chats.map((c) => c.id),
      [id, first],
      "новые сверху",
    );
    selectBlinkChat(USER_A, first, NOW + 3000, storage);
    assert.equal(loadBlinkHistory(USER_A, NOW + 3000, storage).length, 4);
  });

  it("переименовать и удалить; удалённый открытый — открывается новый", () => {
    const storage = new MemoryStorage();
    saveBlinkHistory(USER_A, chat(2), NOW, storage);
    const id = loadBlinkChats(USER_A, NOW, storage).active;
    const [thread] = loadBlinkChats(USER_A, NOW, storage).chats;
    assert.equal(blinkChatTitle(thread), "вопрос 0");
    renameBlinkChat(USER_A, id, "  Физика   к экзамену ", NOW, storage);
    assert.equal(
      blinkChatTitle(loadBlinkChats(USER_A, NOW, storage).chats[0]),
      "Физика к экзамену",
    );
    renameBlinkChat(USER_A, id, " ", NOW, storage);
    assert.equal(
      blinkChatTitle(loadBlinkChats(USER_A, NOW, storage).chats[0]),
      "вопрос 0",
    );
    clearBlinkHistory(USER_A, storage, id, NOW);
    assert.equal(storage.getItem(blinkHistoryKey(USER_A)), null);
  });

  it(`не больше ${BLINK_CHATS_MAX} чатов — давние уходят`, () => {
    const storage = new MemoryStorage();
    for (let i = 0; i < BLINK_CHATS_MAX + 5; i++) {
      startBlinkChat(USER_A, NOW + i, storage);
      saveBlinkHistory(USER_A, chat(2, NOW + i * 1000), NOW + i * 1000, storage);
    }
    const state = loadBlinkChats(USER_A, NOW + DAY, storage);
    assert.equal(state.chats.length, BLINK_CHATS_MAX);
    assert.ok(state.chats[0].updatedAt >= state.chats.at(-1)!.updatedAt);
  });

  it("группы панели: Сегодня / Вчера / Ранее — по дню Алматы", () => {
    assert.equal(blinkChatGroup(NOW - 3600_000, NOW), "today");
    assert.equal(blinkChatGroup(NOW - DAY, NOW), "yesterday");
    assert.equal(blinkChatGroup(NOW - 3 * DAY, NOW), "earlier");
  });
});
