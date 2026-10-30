"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Своё событие: replaceState не шлёт hashchange, а подписчикам нужно знать. */
const TAB_EVENT = "blk:hash-tab";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener(TAB_EVENT, onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener(TAB_EVENT, onChange);
  };
}

const readHash = () => decodeURIComponent(window.location.hash.slice(1));
/** На сервере и при гидратации адреса не знаем — null, а не «первая вкладка». */
const serverHash = () => null;

/**
 * Вкладка кабинета в адресе: /teacher#gradebook, /student#transcript —
 * открывается прямой ссылкой и после перезагрузки. Адрес — единственный
 * источник: выбор вкладки пишет #id (replaceState, без записи в историю),
 * первая вкладка (fallback) — адрес без #. Неизвестный # (например, #n=… из
 * push) — fallback.
 *
 * tab = null — адрес ещё не прочитан (сервер, гидратация): вкладку не
 * подсвечивать, иначе первым кадром горит «Обзор», а потом переключается.
 */
export function useHashTab<T extends string>(
  ids: readonly T[],
  fallback: T,
): [tab: T | null, setTab: (next: T) => void] {
  const hash = useSyncExternalStore(subscribe, readHash, serverHash);
  const tab =
    hash === null ? null : ids.includes(hash as T) ? (hash as T) : fallback;
  const setTab = useCallback(
    (next: T) => {
      const { pathname, search } = window.location;
      window.history.replaceState(
        window.history.state,
        "",
        next === fallback
          ? `${pathname}${search}`
          : `${pathname}${search}#${next}`,
      );
      window.dispatchEvent(new Event(TAB_EVENT));
    },
    [fallback],
  );
  return [tab, setTab];
}
