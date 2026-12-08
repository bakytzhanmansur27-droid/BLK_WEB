"use client";

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import {
  rememberRouterState,
  routerState,
} from "@/components/ui/router-history";

/**
 * Blink — экран внутри кабинета (/m/student, /m/teacher, веб /student), а не
 * отдельная страница: открыть и вернуться — без запроса к серверу и без нового
 * монтирования кабинета (его данные, экраны и запросы остаются как были).
 *
 * Открыт, пока в адресе #blink: системное «Назад» (Android, свайп браузера)
 * закрывает чат, ссылка /m/…/blink (redirect) и перезагрузка открывают его.
 * Веб и мобилка друг к другу не ведут: каждый остаётся на своём адресе.
 */
export const BLINK_HASH = "#blink";

/** Отметка записи истории, которую добавила кнопка: её закрываем шагом назад. */
const MARK = "blkBlink";

const listeners = new Set<() => void>();
/** Прокрутка кабинета перед открытием — вернуть после закрытия */
let scrollBefore = 0;

function subscribe(onChange: () => void) {
  rememberRouterState();
  listeners.add(onChange);
  window.addEventListener("popstate", onChange);
  window.addEventListener("hashchange", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("popstate", onChange);
    window.removeEventListener("hashchange", onChange);
  };
}

const isOpen = () => window.location.hash === BLINK_HASH;
// pushState / replaceState событий не шлют — сообщаем подписчикам сами
const changed = () => listeners.forEach((onChange) => onChange());

/** Вопрос, который чат отправит сам при открытии (чипы экрана экзамена). */
let queued: string | null = null;

/** Вопрос из openBlink(question) — один раз; чат забирает его, когда готов. */
export function takeBlinkQuestion(): string | null {
  const q = queued;
  queued = null;
  return q;
}

export function openBlink(question?: string) {
  if (typeof question === "string" && question.trim()) queued = question.trim();
  if (isOpen()) {
    changed();
    return;
  }
  scrollBefore = window.scrollY;
  // Запись кабинета (экран мобилки, состояние Next) переносится в запись чата
  window.history.pushState(routerState({ [MARK]: true }), "", BLINK_HASH);
  changed();
}

/**
 * «Назад» в чате: открыли кнопкой — шаг назад по истории; пришли по ссылке —
 * убрать #blink. toTop — кабинет сверху (кнопка ответа ведёт на другой
 * экран), иначе — на прежней прокрутке. then — когда адрес уже без #blink:
 * шаг назад асинхронный, вкладка веба пишет #id в адрес только после него.
 */
export function closeBlink({
  toTop = false,
  then,
}: { toTop?: boolean; then?: () => void } = {}) {
  if (!isOpen()) return;
  if (toTop) scrollBefore = 0;
  const state = window.history.state as Record<string, unknown> | null;
  if (state?.[MARK]) {
    if (then) window.addEventListener("popstate", then, { once: true });
    window.history.back();
    return;
  }
  const rest = routerState({});
  delete rest[MARK];
  window.history.replaceState(
    rest,
    "",
    window.location.pathname + window.location.search,
  );
  changed();
  then?.();
}

/**
 * Открыт ли Blink (на сервере и при гидратации — нет). Закрыли — кабинет
 * снова на той прокрутке, с которой открывали.
 */
export function useBlinkOpen() {
  const open = useSyncExternalStore(subscribe, isOpen, () => false);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current && !open) window.scrollTo(0, scrollBefore);
    wasOpen.current = open;
  }, [open]);
  return open;
}
