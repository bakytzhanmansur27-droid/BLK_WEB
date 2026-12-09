"use client";

import { useSyncExternalStore } from "react";
import { PERSONAL_ACCENT_KEY, toAccentId, type AccentId } from "./institution";

/**
 * Личный акцент аккаунта (profiles.accent): кеш на устройстве и подписка.
 * Кеш — ключ blk:*, при выходе удаляется, вход снова в цветах учреждения.
 * Что показывать — решает resolveAccent(), применяет InstitutionSync.
 */
const listeners = new Set<() => void>();
let current: AccentId | null | undefined;
/** Растёт при каждой смене: ответ сервера, запрошенный раньше, — устаревший. */
let version = 0;

/** Номер последней смены акцента на устройстве. */
export const personalAccentVersion = () => version;

function read(): AccentId | null {
  if (current === undefined) {
    try {
      current = toAccentId(localStorage.getItem(PERSONAL_ACCENT_KEY));
    } catch {
      current = null;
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

export function setPersonalAccent(id: AccentId | null) {
  version++;
  if (read() === id) return;
  current = id;
  try {
    if (id) localStorage.setItem(PERSONAL_ACCENT_KEY, id);
    else localStorage.removeItem(PERSONAL_ACCENT_KEY);
  } catch {
    // Хранилище недоступно — акцент придёт с сервера при следующей загрузке
  }
  listeners.forEach((onChange) => onChange());
}

/** На сервере и при гидратации — null: акцент до рисования ставит boot-скрипт. */
export function usePersonalAccent() {
  return useSyncExternalStore(subscribe, read, () => null);
}
