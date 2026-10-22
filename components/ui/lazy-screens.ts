"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Экраны мобилок, которых не видно при старте, грузятся по требованию
 * (next/dynamic) и монтируются при первом показе — дальше остаются
 * смонтированными под `hidden`, как и раньше (не теряются несохранённые
 * отметки, загрузки, таймер теста). Так JS первого экрана — только Главная.
 *
 * shown(screen) — экран уже открывали (или открыт сейчас).
 */
export function useShownScreens<T extends string>(current: T) {
  const [seen, setSeen] = useState<ReadonlySet<T>>(() => new Set([current]));
  // Производное состояние: новый экран — запомнить в этом же рендере
  if (!seen.has(current)) setSeen(new Set(seen).add(current));
  return (screen: T) => screen === current || seen.has(screen);
}

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/** Save-Data или 2G: заранее ничего не грузим — экран подтянется при открытии. */
function slowConnection() {
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return !!conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "");
}

/**
 * Код остальных экранов — заранее, когда браузер свободен после старта:
 * первое нажатие на вкладку не ждёт сети. На Save-Data / 2G — не грузим,
 * пусть экран подтянется при открытии.
 */
export function usePreloadWhenIdle(loaders: (() => Promise<unknown>)[]) {
  useEffect(() => {
    if (slowConnection()) return;
    const w = window as IdleWindow;
    const run = () => {
      for (const load of loaders) void load().catch(() => {});
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 5000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(run, 2500);
    return () => window.clearTimeout(t);
    // Загрузчики — константы модуля, список не меняется
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * Код экрана — заранее, когда вход в него (карточка) появился на экране и
 * браузер свободен: нажатие не ждёт сети. На Save-Data / 2G — нет; входу
 * стоит грузить ещё и по onPointerDown (до click — ~100 мс форы).
 */
export function usePreloadWhenVisible(
  ref: RefObject<Element | null>,
  load: () => Promise<unknown>,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || slowConnection() || !("IntersectionObserver" in window)) return;
    const w = window as IdleWindow;
    let idle: number | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      const run = () => void load().catch(() => {});
      if (w.requestIdleCallback)
        idle = w.requestIdleCallback(run, { timeout: 2000 });
      else run();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
    };
  }, [ref, load]);
}
