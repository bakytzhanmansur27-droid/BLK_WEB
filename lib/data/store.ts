import { createSeed, DATA_VERSION } from "./seed";
import { DEFAULT_INSTITUTION } from "./institution";
import type { Database } from "./types";

import { STORAGE_KEY } from "./version";

export { STORAGE_KEY };

/** Реактивное хранилище базы: подписка + снимок (контракт useSyncExternalStore). */
export type DataStore = {
  getSnapshot: () => Database;
  getServerSnapshot: () => Database;
  subscribe: (listener: () => void) => () => void;
  update: (fn: (db: Database) => Database) => void;
  reset: () => void;
};

/** Вошедший пользователь (для Supabase; в localStorage — null). */
export type SessionUser = {
  id: string;
  email: string;
  name: string;
  /** developer — разработчик платформы вне учреждения (только /dev) */
  role: "admin" | "teacher" | "student" | "developer";
  /** Учреждение аккаунта (profiles.institution_id); у разработчика — null. */
  institutionId: string | null;
  /** Запись преподавателя/студента, привязанная к учётной записи (profile_id). */
  teacherId: string | null;
  studentId: string | null;
};

/** Состояние загрузки данных — для скелетонов и экранов ошибок. */
export type DataStatus =
  | { state: "loading" }
  | {
      state: "ready";
      user: SessionUser | null;
      /**
       * Загружено только ядро для первого экрана (админка: без оценок,
       * посещаемости, сдач, тестов и материалов — они догружаются следом).
       * Экраны, которым нужно всё, ждут (RoleGate), записи — тоже.
       */
      partial?: true;
    }
  | { state: "signed-out" }
  | { state: "error"; message: string };

export type StatusSource = {
  getStatus: () => DataStatus;
  getServerStatus: () => DataStatus;
  subscribe: (listener: () => void) => () => void;
  /** Повторить загрузку после ошибки. */
  retry: () => void;
};

const READY_LOCAL: DataStatus = { state: "ready", user: null };

/** localStorage всегда готов. */
export const localStatus: StatusSource = {
  getStatus: () => READY_LOCAL,
  getServerStatus: () => READY_LOCAL,
  subscribe: () => () => {},
  retry: () => {},
};

function readStorage(): Database | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Database;
    // Несовместимая версия схемы — начинаем с чистого seed
    if (parsed?.version !== DATA_VERSION) return null;
    // Сохранено до настроек учреждения / ленты уведомлений — значения по умолчанию
    return {
      ...parsed,
      institution: { ...DEFAULT_INSTITUTION, ...parsed.institution },
      inbox: parsed.inbox ?? [],
    };
  } catch {
    return null;
  }
}

function writeStorage(db: Database) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Приватный режим / переполнение — работаем в памяти
  }
}

/**
 * Хранилище в localStorage.
 * Сервер и первый (гидратационный) рендер получают seed — разметка совпадает;
 * сохраненные данные подхватываются сразу после гидратации.
 */
export function createLocalStore(): DataStore {
  const seed = createSeed();
  let db: Database | null = null;
  const listeners = new Set<() => void>();

  function current(): Database {
    if (db) return db;
    db = (typeof window !== "undefined" && readStorage()) || seed;
    return db;
  }

  function emit() {
    listeners.forEach((l) => l());
  }

  function onStorage(e: StorageEvent) {
    if (e.key !== STORAGE_KEY) return;
    db = readStorage() ?? seed;
    emit();
  }

  return {
    getSnapshot: current,
    getServerSnapshot: () => seed,
    subscribe(listener) {
      listeners.add(listener);
      // Изменения из других вкладок
      if (listeners.size === 1) window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0)
          window.removeEventListener("storage", onStorage);
      };
    },
    update(fn) {
      db = fn(current());
      writeStorage(db);
      emit();
    },
    reset() {
      db = createSeed();
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {}
      emit();
    },
  };
}
