"use client";

import { useSyncExternalStore } from "react";
import {
  BACKGROUND_STORAGE_KEY,
  NO_BACKGROUND,
  normalizePrefs,
  samePrefs,
  type BackgroundPrefs,
} from "@/lib/background-prefs";

/**
 * Фон кабинета (ui_prefs): кеш на устройстве и подписка — фон рисуется сразу
 * после загрузки, не дожидаясь ответа базы. Ключ blk:*: при выходе удаляется,
 * следующий аккаунт на устройстве начинает «Без фона».
 */
const listeners = new Set<() => void>();
let current: BackgroundPrefs | undefined;

function read(): BackgroundPrefs {
  if (current === undefined) {
    try {
      const raw = localStorage.getItem(BACKGROUND_STORAGE_KEY);
      current = raw ? normalizePrefs(JSON.parse(raw)) : NO_BACKGROUND;
    } catch {
      current = NO_BACKGROUND;
    }
  }
  return current;
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function setPersonalBackground(next: BackgroundPrefs) {
  const prefs = normalizePrefs(next);
  if (samePrefs(read(), prefs)) return;
  current = prefs;
  try {
    if (prefs.backgroundId)
      localStorage.setItem(BACKGROUND_STORAGE_KEY, JSON.stringify(prefs));
    else localStorage.removeItem(BACKGROUND_STORAGE_KEY);
  } catch {
    // Хранилище недоступно — фон придёт с сервера при следующей загрузке
  }
  listeners.forEach((onChange) => onChange());
}

/** Текущий фон. Сервер и гидратация — «Без фона» (слой рисуется после). */
export function usePersonalBackground() {
  return useSyncExternalStore(subscribe, read, () => NO_BACKGROUND);
}
