"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import {
  rememberRouterState,
  routerState,
} from "@/components/ui/router-history";

/**
 * История экранов мобилки студента: каждый экран — своя запись истории
 * браузера (pushState), поэтому «Назад» Android, свайп назад Safari и кнопки
 * браузера ведут на предыдущий экран, а не закрывают приложение. В записи —
 * экран и глубина (0 — первая запись кабинета: на ней «Назад» уходит, как
 * раньше). Состояние Next (__NA) в записи сохраняется: без него его роутер
 * перезагрузил бы страницу на popstate.
 *
 * Переходы — сдвигом живого экрана и снимком уходящего (navTransition), не
 * View Transitions API: WebKit падал на нём при первом показе экрана.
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
  rememberRouterState();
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
    rememberRouterState();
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
  // Отметка роутера Next — и в записи, пришедшей по якорю (state = null)
  const next = routerState({ [SCREEN]: screen, [DEPTH]: depth });
  // Запись Blink (#blink) — не наша: её отметку не переносим
  delete next.blkBlink;
  delete next[SCROLL];
  if (how === "push") {
    // Прокрутка уходящего экрана — в его запись
    window.history.replaceState(routerState({ [SCROLL]: window.scrollY }), "");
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

/** Переход вперёд / назад — как в iOS: ~280 мс, кривая UIKit. */
const NAV_MS = 280;
/** Вкладки острова — короткая смена. */
const TAB_MS = 180;
const NAV_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/** Идущий переход: закончить сразу (новый переход, повторное нажатие). */
let finishRunning: (() => void) | null = null;

/**
 * Снимок уходящего экрана — копия DOM (вид, не поведение) на месте
 * оригинала, position: fixed в том же контейнере (стили зоны стекла те же).
 * У главного блока — только видимый экран, не все смонтированные.
 */
function ghostOf(el: HTMLElement, z: number): HTMLElement {
  const rect = el.getBoundingClientRect();
  let ghost: HTMLElement;
  if (el.hasAttribute("data-nav-pane")) {
    ghost = el.cloneNode(false) as HTMLElement;
    const shown = el.querySelector(":scope > [data-screen]:not([hidden])");
    if (shown) ghost.append(shown.cloneNode(true));
  } else ghost = el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("data-nav-pane");
  ghost.removeAttribute("data-nav-header");
  ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: String(z),
  });
  el.parentElement!.append(ghost);
  return ghost;
}

/**
 * Обновление экрана с переходом. Анимируются только transform и opacity:
 * живой экран (и шапка) — только сдвигом (прозрачность у предка стекла
 * мутит его), прозрачность — только у снимка уходящего экрана.
 *  - forward — новый экран заезжает справа поверх уходящего, тот
 *    сдвигается влево и гаснет;
 *  - back — уходящий уезжает вправо поверх прежнего, прежний выезжает
 *    из-под него слева;
 *  - tab — уходящий гаснет поверх нового (вкладки острова).
 * «Уменьшение движения», вкладка в фоне — без анимации.
 */
export function navTransition(dir: NavDir, update: () => void) {
  finishRunning?.();
  const pane = document.querySelector<HTMLElement>("[data-nav-pane]");
  if (
    !pane ||
    typeof pane.animate !== "function" ||
    document.visibilityState !== "visible" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    flushSync(update);
    return;
  }
  const header = document.querySelector<HTMLElement>("[data-nav-header]");
  const live = header ? [header, pane] : [pane];
  const box = pane.parentElement!;
  const width = pane.getBoundingClientRect().width;
  // Уходящий — под новым (вперёд) или над прежним (назад, вкладки)
  const ghosts = live.map((el) => ghostOf(el, dir === "forward" ? 0 : 35));
  const html = document.documentElement;
  html.dataset.nav = dir;
  // Сдвиг за край не расширяет страницу
  box.style.overflowX = "clip";
  pane.style.position = "relative";
  pane.style.zIndex = "1";

  flushSync(update);

  const timing: KeyframeAnimationOptions = {
    duration: dir === "tab" ? TAB_MS : NAV_MS,
    easing: dir === "tab" ? "ease-out" : NAV_EASE,
  };
  const animations: Animation[] = [];
  const x = (px: number) => `translate3d(${px}px, 0, 0)`;
  for (const g of ghosts) {
    const frames: Keyframe[] =
      dir === "forward"
        ? [
            { transform: x(0), opacity: 1 },
            { transform: x(-width * 0.25), opacity: 0 },
          ]
        : dir === "back"
          ? [
              { transform: x(0), opacity: 1 },
              { transform: x(width), opacity: 0.4 },
            ]
          : [{ opacity: 1 }, { opacity: 0 }];
    animations.push(g.animate(frames, timing));
  }
  if (dir !== "tab")
    for (const el of live)
      animations.push(
        el.animate(
          [
            { transform: x(dir === "forward" ? width : -width * 0.25) },
            { transform: "none" },
          ],
          timing,
        ),
      );

  const finish = () => {
    if (finishRunning !== finish) return;
    finishRunning = null;
    for (const a of animations) a.cancel();
    for (const g of ghosts) g.remove();
    box.style.overflowX = "";
    pane.style.position = "";
    pane.style.zIndex = "";
    if (html.dataset.nav === dir) delete html.dataset.nav;
  };
  finishRunning = finish;
  Promise.all(animations.map((a) => a.finished)).then(finish, finish);
}
