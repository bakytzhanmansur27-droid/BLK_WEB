"use client";

import { useEffect, useState } from "react";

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

/**
 * Код остальных экранов — заранее, когда браузер свободен после старта:
 * первое нажатие на вкладку не ждёт сети. На Save-Data / 2G — не грузим,
 * пусть экран подтянется при открытии.
 */
export function usePreloadWhenIdle(loaders: (() => Promise<unknown>)[]) {
  useEffect(() => {
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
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
