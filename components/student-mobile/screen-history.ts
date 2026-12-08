"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/**
 * История экранов мобилки студента: каждый экран — своя запись истории
 * браузера (pushState), поэтому «Назад» Android, свайп назад Safari и кнопки
 * браузера ведут на предыдущий экран, а не закрывают приложение. В записи —
 * экран и глубина (0 — первая запись кабинета: на ней «Назад» уходит, как
 * раньше). Состояние Next (__NA) в записи сохраняется: без него его роутер
 * перезагрузил бы страницу на popstate.
 */
const SCREEN = "blkScreen";
const DEPTH = "blkDepth";
/** Прокрутка экрана в записи: «Назад» возвращает туда, где был. */
const SCROLL = "blkY";

export type NavDir = "forward" | "back" | "tab";

type State = Record<string, unknown> | null;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const state = (): State =>
  typeof window === "undefined"
    ? null
    : (window.history.state as State) ?? null;

/** Экран текущей записи (null — запись не наша: первый вход, ссылка). */
export const navScreen = (): string | null =>
  (state()?.[SCREEN] as string | undefined) ?? null;

/** Глубина записи: 0 — первая запись кабинета. */
export const navDepth = (): number =>
  (state()?.[DEPTH] as number | undefined) ?? 0;

let lastDepth = 0;
/** Экран последней записи: popstate без смены экрана (Blink) — без перехода. */
let lastScreen: string | null = null;
/** Анимация следующего popstate задана заранее (остров «Главная» — tab). */
let popDir: NavDir | null = null;
/** Следующий popstate уже анимирован (свайп от края) — без перехода. */
let skipNext = false;
/** «Главная» с глубины > 0: после шага назад к первой записи — она главная. */
let homeAfterPop: { screen: string; url: string } | null = null;

function onPopState(e: PopStateEvent) {
  const prevScreen = lastScreen;
  if (homeAfterPop && navDepth() === 0) {
    const { screen, url } = homeAfterPop;
    homeAfterPop = null;
    if (navScreen() !== screen) write("replace", screen, url, 0);
  }
  const depth = navDepth();
  const dir: NavDir = popDir ?? (depth < lastDepth ? "back" : "forward");
  popDir = null;
  lastDepth = depth;
  const screen = navScreen();
  const same = screen === prevScreen;
  lastScreen = screen;
  // Тот же экран (закрыли Blink), браузер уже показал свой переход (свайп
  // Safari) или его показал наш свайп — без анимации
  const ua = (e as PopStateEvent & { hasUAVisualTransition?: boolean })
    .hasUAVisualTransition;
  if (same) {
    skipNext = false;
    notify();
    return;
  }
  // Экран показан (flushSync — до прокрутки), потом — прежняя прокрутка
  const update = () => {
    flushSync(notify);
    window.scrollTo(0, (state()?.[SCROLL] as number | undefined) ?? 0);
  };
  if (skipNext || ua) {
    skipNext = false;
    flushSync(update);
    return;
  }
  navTransition(dir, update);
}

function subscribe(onChange: () => void) {
  if (!listeners.size) {
    window.addEventListener("popstate", onPopState);
    // Прокрутку экранов возвращаем сами: браузер вернул бы её раньше, чем
    // прежний экран снова виден
    window.history.scrollRestoration = "manual";
  }
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (!listeners.size) {
      window.removeEventListener("popstate", onPopState);
      window.history.scrollRestoration = "auto";
    }
  };
}

/** Экран из записи истории; на сервере и при гидратации — null. */
export function useNavScreen(): string | null {
  return useSyncExternalStore(subscribe, navScreen, () => null);
}

function write(
  how: "push" | "replace",
  screen: string,
  url: string,
  depth: number,
) {
  const next: Record<string, unknown> = {
    ...(state() ?? {}),
    [SCREEN]: screen,
    [DEPTH]: depth,
  };
  // Запись Blink (#blink) — не наша: её отметку не переносим
  delete next.blkBlink;
  delete next[SCROLL];
  if (how === "push") {
    // Прокрутка уходящего экрана — в его запись
    window.history.replaceState(
      { ...(state() ?? {}), [SCROLL]: window.scrollY },
      "",
    );
    window.history.pushState(next, "", url);
  } else window.history.replaceState(next, "", url);
  lastDepth = depth;
  lastScreen = screen;
}

/** Первая запись кабинета: отметить её экраном, не добавляя записи. */
export function markEntry(screen: string, url: string) {
  if (navScreen() !== null) {
    lastDepth = navDepth();
    lastScreen = navScreen();
    return;
  }
  write("replace", screen, url, 0);
  notify();
}

/** Заменить экран текущей записи без перехода (восстановление после перезагрузки). */
export function replaceScreen(screen: string, url: string) {
  write("replace", screen, url, navDepth());
  notify();
}

/**
 * Переход на экран: новая запись (вперёд), replace — на месте той же
 * глубины. dir — анимация (null — без неё: свайп уже анимирован).
 */
export function pushScreen(
  screen: string,
  url: string,
  {
    replace = false,
    dir = "forward",
  }: { replace?: boolean; dir?: NavDir | null } = {},
) {
  const update = () => {
    if (replace) write("replace", screen, url, navDepth());
    else write("push", screen, url, navDepth() + 1);
    flushSync(notify);
    window.scrollTo(0, 0);
  };
  if (dir) navTransition(dir, update);
  else flushSync(update);
}

/**
 * К первой записи кабинета (остров «Главная»): шаг назад на всю глубину,
 * первая запись становится screen. Уже на ней — замена на месте.
 */
export function popToRoot(screen: string, url: string, dir: NavDir | null) {
  const depth = navDepth();
  if (depth === 0) {
    pushScreen(screen, url, { replace: true, dir });
    return;
  }
  homeAfterPop = { screen, url };
  if (!dir) skipNext = true;
  else popDir = dir;
  window.history.go(-depth);
}

/** «Назад» в шапке и свайпе: есть своя запись — шаг назад по истории. */
export function navBack({ animated = true }: { animated?: boolean } = {}) {
  if (navDepth() === 0) return false;
  if (!animated) skipNext = true;
  window.history.back();
  return true;
}

/**
 * Обновление экрана с анимацией перехода. Этап истории — без анимации:
 * анимации переходов — отдельно.
 */
export function navTransition(_dir: NavDir, update: () => void) {
  flushSync(update);
}
