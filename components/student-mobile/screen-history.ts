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
 * Переходы — сдвигом живых слоёв экранов (navTransition): уходящий экран
 * остаётся настоящим DOM-узлом до конца анимации, без снимков и клонов. Не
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
    : ((window.history.state as State) ?? null);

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
/** Прокрутка уходящего экрана, снятая до перехода (см. write). */
let leavingY: number | null = null;
/**
 * Экран и прокрутка записей по глубине (в памяти): свайп от края показывает
 * под уходящим экраном прежний — там, где его оставили. Записи истории других
 * глубин из JS не прочитать.
 */
const screenAt: (string | null)[] = [];
const scrollAt: (number | undefined)[] = [];

/**
 * Показать экран текущей записи: React — синхронно (flushSync), затем слой,
 * который держал свайп от края, возвращается в поток, и только потом —
 * прокрутка (без экрана в потоке документ обрезал бы её).
 */
function show(y: number) {
  flushSync(notify);
  settleEdge?.();
  window.scrollTo(0, y);
}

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
  screenAt[depth] = screen;
  // Тот же экран (закрыли Blink), браузер уже показал свой переход (свайп
  // Safari) или его показал наш свайп — без анимации
  const ua = (e as PopStateEvent & { hasUAVisualTransition?: boolean })
    .hasUAVisualTransition;
  if (same) {
    skipNext = false;
    notify();
    settleEdge?.();
    return;
  }
  const y = (state()?.[SCROLL] as number | undefined) ?? 0;
  const update = () => show(y);
  if (skipNext || ua) {
    skipNext = false;
    update();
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
    // Прокрутка уходящего экрана — в его запись (снята до перехода: на время
    // перехода он вне потока, и документ её уже обрезал)
    const y = leavingY ?? window.scrollY;
    window.history.replaceState(routerState({ [SCROLL]: y }), "");
    scrollAt[depth - 1] = y;
    window.history.pushState(next, "", url);
  } else window.history.replaceState(next, "", url);
  screenAt[depth] = screen;
  scrollAt[depth] = undefined;
  lastDepth = depth;
  lastScreen = screen;
}

/** Первая запись кабинета: отметить её экраном, не добавляя записи. */
export function markEntry(screen: string, url: string) {
  if (navScreen() !== null) {
    lastDepth = navDepth();
    lastScreen = navScreen();
    screenAt[lastDepth] = lastScreen;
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
  finishRunning?.();
  leavingY = window.scrollY;
  const update = () => {
    if (replace) write("replace", screen, url, navDepth());
    else write("push", screen, url, navDepth() + 1);
    leavingY = null;
    show(0);
  };
  if (dir) navTransition(dir, update);
  else update();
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
 * Экран, на который вернёт «Назад», и его прокрутка — для слоя под экраном
 * при свайпе от края. null — неизвестно (запись после перезагрузки): тогда
 * под экраном ничего не показываем.
 */
export function backTarget(
  parent: string | null,
): { screen: string; y: number } | null {
  const depth = navDepth();
  if (depth === 0) return parent ? { screen: parent, y: 0 } : null;
  const screen = screenAt[depth - 1];
  const y = scrollAt[depth - 1];
  return screen && y !== undefined ? { screen, y } : null;
}

// ─── Переходы ───────────────────────────────────────────────────────────────

/** Вперёд / назад — как в iOS: ~260 мс, кривая UIKit. */
export const NAV_MS = 260;
/** Вкладки острова — короткая смена. */
const TAB_MS = 180;
/** Уменьшение движения, слабое устройство — затухание без сдвига. */
const FADE_MS = 150;
export const NAV_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** Нижний экран сдвинут на четверть ширины и чуть затемнён. */
const UNDER_SHIFT = 0.25;
const UNDER_DIM = 0.16;

/** Идущий переход: закончить сразу (новый переход, повторное нажатие). */
let finishRunning: (() => void) | null = null;

const x = (px: number, y = 0) => `translate3d(${px}px, ${y}px, 0)`;

/**
 * Слой экрана — [data-screen] > [data-screen-body] (шапка и содержимое).
 * Слой — рамка с обрезкой, body — содержимое: у нижнего экрана рамка и
 * содержимое едут с разной скоростью, поэтому он виден ровно до левого края
 * верхнего и не просвечивает сквозь его стекло.
 */
type Layer = { el: HTMLElement; body: HTMLElement };

function layerOf(el: Element | null): Layer | null {
  const body = el?.firstElementChild;
  return el instanceof HTMLElement && body instanceof HTMLElement
    ? { el, body }
    : null;
}

const shownLayer = (pane: HTMLElement) =>
  layerOf(pane.querySelector(":scope > [data-screen]:not([hidden])"));

/** Затухание вместо сдвига: системное уменьшение движения или слабое устройство. */
function fadeOnly() {
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.hasAttribute("data-glass-lite")
  );
}

/**
 * Вынуть живой слой из потока на том же месте экрана: position: fixed,
 * рамка — во весь экран, содержимое — сдвигом на прежнюю высоту (без
 * перекладки). Возвращает сдвиг содержимого по вертикали.
 */
function freeze({ el, body }: Layer, z: number, top?: number): number {
  const rect = el.getBoundingClientRect();
  const y = top ?? rect.top;
  Object.assign(el.style, {
    position: "fixed",
    top: "0",
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    height: `${window.innerHeight}px`,
    margin: "0",
    overflow: "clip",
    zIndex: String(z),
    pointerEvents: "none",
  });
  body.style.transform = x(0, y);
  el.inert = true;
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("data-nav-leaving", "");
  return y;
}

/** Слой в потоке, над или под другим. Нижнему — обрезка по горизонтали. */
function lift({ el }: Layer, z: number, clip: boolean) {
  el.style.position = "relative";
  el.style.zIndex = String(z);
  if (clip) el.style.overflowX = "clip";
}

/** Затемнение нижнего экрана: отдельный слой внутри рамки, только opacity. */
function shadeOf({ el }: Layer): HTMLElement {
  const shade = document.createElement("div");
  shade.setAttribute("aria-hidden", "true");
  Object.assign(shade.style, {
    position: "absolute",
    inset: "0",
    zIndex: "100",
    pointerEvents: "none",
    background: "#000",
    opacity: "0",
  });
  el.append(shade);
  return shade;
}

function reset({ el, body }: Layer) {
  el.style.cssText = "";
  body.style.cssText = "";
  el.inert = false;
  el.removeAttribute("aria-hidden");
  el.removeAttribute("data-nav-leaving");
}

/**
 * Видимость слоя после перехода — как у React: экран, который он сейчас
 * показывает, — main[data-nav-current].
 */
function restoreHidden(pane: HTMLElement, { el }: Layer) {
  el.hidden = el.dataset.screen !== pane.dataset.navCurrent;
}

/** Два кадра: слои нарисованы в начальном положении до первого сдвига. */
const painted = () =>
  new Promise<void>((done) =>
    requestAnimationFrame(() => requestAnimationFrame(() => done())),
  );

/**
 * Позиции слоёв в доле перехода p (0 — начало, 1 — конец) при ширине w:
 *  - верхний едет целиком: вперёд — справа на место, назад — с места вправо;
 *  - нижний сдвинут на четверть и обрезан по левому краю верхнего: рамка
 *    (el) идёт вместе с краем, содержимое (body) — навстречу ей.
 */
function topX(dir: "forward" | "back", p: number, w: number) {
  return dir === "forward" ? w * (1 - p) : w * p;
}
function underX(dir: "forward" | "back", p: number, w: number) {
  // Видимая часть нижнего — левее верхнего; q — насколько верхний закрывает
  const q = dir === "forward" ? p : 1 - p;
  return { frame: -w * q, content: w * (1 - UNDER_SHIFT) * q };
}

/**
 * Обновление экрана с переходом. Уходящий экран — тот же DOM-узел: на время
 * перехода он вне потока (position: fixed на прежнем месте), новый — в
 * потоке, уже с восстановленной прокруткой. Анимируются только transform и
 * opacity слоёв; размытие в них на это время выключено (html[data-nav],
 * app/glass.css), фон страницы не двигается.
 *  - forward — новый заезжает справа поверх уходящего, тот уходит влево на
 *    четверть и темнеет;
 *  - back — уходящий уезжает вправо поверх прежнего, прежний выезжает
 *    из-под него слева и светлеет;
 *  - tab и «без движения» — уходящий гаснет поверх нового.
 * Вкладка в фоне — без анимации.
 */
export function navTransition(dir: NavDir, update: () => void) {
  finishRunning?.();
  const pane = document.querySelector<HTMLElement>("[data-nav-pane]");
  const old = pane && shownLayer(pane);
  if (
    !pane ||
    !old ||
    typeof pane.animate !== "function" ||
    document.visibilityState !== "visible"
  ) {
    update();
    return;
  }
  const fade = dir === "tab" || fadeOnly();
  const html = document.documentElement;
  html.dataset.nav = dir;
  const width = old.el.getBoundingClientRect().width;
  // Уходящий — над новым (назад, затухание) или под ним (вперёд)
  const oldOnTop = fade || dir === "back";
  const oldY = freeze(old, oldOnTop ? 3 : 1);

  update();

  const next = shownLayer(pane);
  if (!next || next.el === old.el) {
    reset(old);
    restoreHidden(pane, old);
    if (html.dataset.nav === dir) delete html.dataset.nav;
    return;
  }
  // React спрятал уходящий — до конца перехода он виден
  old.el.hidden = false;
  lift(next, oldOnTop ? 1 : 2, !fade && dir === "back");

  const timing: KeyframeAnimationOptions = {
    duration: fade ? (dir === "tab" ? TAB_MS : FADE_MS) : NAV_MS,
    easing: fade ? "ease-out" : NAV_EASE,
  };
  const animations: Animation[] = [];
  const shades: HTMLElement[] = [];
  const animate = (el: HTMLElement, frames: Keyframe[]) => {
    el.style.willChange =
      frames[0].opacity !== undefined ? "opacity" : "transform";
    const a = el.animate(frames, { ...timing, fill: "both" });
    a.pause();
    animations.push(a);
  };

  if (fade) animate(old.el, [{ opacity: 1 }, { opacity: 0 }]);
  else {
    const d = dir as "forward" | "back";
    const [top, under] = d === "forward" ? [next, old] : [old, next];
    const underY = d === "forward" ? oldY : 0;
    const topY = d === "back" ? oldY : null;
    animate(top.el, [
      { transform: x(topX(d, 0, width)) },
      { transform: x(topX(d, 1, width)) },
    ]);
    if (topY !== null) top.body.style.transform = x(0, topY);
    const from = underX(d, 0, width);
    const to = underX(d, 1, width);
    animate(under.el, [
      { transform: x(from.frame) },
      { transform: x(to.frame) },
    ]);
    animate(under.body, [
      { transform: x(from.content, underY) },
      { transform: x(to.content, underY) },
    ]);
    const shade = shadeOf(under);
    shades.push(shade);
    animate(shade, [
      { opacity: d === "forward" ? 0 : UNDER_DIM },
      { opacity: d === "forward" ? UNDER_DIM : 0 },
    ]);
  }

  const finish = () => {
    if (finishRunning !== finish) return;
    finishRunning = null;
    for (const a of animations) a.cancel();
    for (const s of shades) s.remove();
    reset(old);
    reset(next);
    restoreHidden(pane, old);
    if (html.dataset.nav === dir) delete html.dataset.nav;
  };
  finishRunning = finish;
  // Старт — когда оба слоя нарисованы в начальном положении: без пустого кадра
  painted().then(() => {
    if (finishRunning !== finish) return;
    for (const a of animations) a.play();
    Promise.all(animations.map((a) => a.finished)).then(finish, finish);
  });
}

// ─── Свайп назад от края ────────────────────────────────────────────────────

/** Возвращает в поток слой, который держал свайп (после смены экрана). */
let settleEdge: (() => void) | null = null;

export type EdgeBack = {
  /** Палец сдвинулся на dx px от края. */
  move(dx: number): void;
  /**
   * Палец отпущен: commit — довести и вызвать back() (переход экрана — без
   * своей анимации), иначе вернуть на место.
   */
  release(commit: boolean, back: () => void, speed?: number): void;
};

/**
 * Свайп «Назад» от левого края (PWA iPhone) на тех же слоях: текущий экран
 * идёт за пальцем, под ним — прежний (живой, со своей прокруткой), рамка
 * нижнего обрезана по краю верхнего. target — экран, на который вернёт
 * «Назад» (backTarget); null или не смонтирован — под экраном только фон.
 */
export function beginEdgeBack(
  target: { screen: string; y: number } | null,
): EdgeBack | null {
  finishRunning?.();
  const pane = document.querySelector<HTMLElement>("[data-nav-pane]");
  const top = pane && shownLayer(pane);
  if (!pane || !top) return null;
  const html = document.documentElement;
  html.dataset.nav = "back";
  const width = top.el.getBoundingClientRect().width;
  lift(top, 3, false);
  top.el.style.willChange = "transform";

  const underEl = target
    ? pane.querySelector<HTMLElement>(
        `:scope > [data-screen="${CSS.escape(target.screen)}"]`,
      )
    : null;
  let under: Layer | null = null;
  let underY = 0;
  if (underEl && target && underEl !== top.el) {
    const layer = layerOf(underEl);
    // Не смонтирован (ленивый экран ещё не открывали) — без нижнего слоя
    if (layer && layer.body.childElementCount) {
      under = layer;
      underEl.hidden = false;
      const paneTop = pane.getBoundingClientRect().top + window.scrollY;
      underY = freeze(layer, 1, paneTop - target.y);
      under.el.style.willChange = "transform";
      under.body.style.willChange = "transform";
    }
  }
  const shade = under ? shadeOf(under) : null;

  const place = (dx: number) => {
    const p = Math.min(Math.max(dx / width, 0), 1);
    top.el.style.transform = x(topX("back", p, width));
    if (under) {
      const u = underX("back", p, width);
      under.el.style.transform = x(u.frame);
      under.body.style.transform = x(u.content, underY);
    }
    if (shade) shade.style.opacity = String(UNDER_DIM * (1 - p));
    return p;
  };
  let p = place(0);

  const cleanup = (navigated: boolean) => {
    settleEdge = null;
    shade?.remove();
    reset(top);
    if (under) reset(under);
    if (!navigated && under) under.el.hidden = true;
    if (navigated) restoreHidden(pane, top);
    if (html.dataset.nav === "back") delete html.dataset.nav;
  };

  return {
    move(dx) {
      p = place(dx);
    },
    release(commit, back) {
      const end = commit ? 1 : 0;
      const ms = fadeOnly() ? 0 : Math.max(120, NAV_MS * Math.abs(end - p));
      const done = () => {
        if (!commit) return cleanup(false);
        // Слои стоят в конце; смена экрана (popstate) вернёт нижний в поток
        settleEdge = () => cleanup(true);
        back();
        // Перехода не случилось (нет записи и родителя) — всё на место
        window.setTimeout(() => settleEdge?.(), 600);
      };
      if (!ms) {
        place(end * width);
        return done();
      }
      const anims: Animation[] = [];
      const go = (el: HTMLElement, from: string, to: string) => {
        el.style.transform = to;
        anims.push(
          el.animate([{ transform: from }, { transform: to }], {
            duration: ms,
            easing: NAV_EASE,
          }),
        );
      };
      const fromTop = top.el.style.transform;
      const fromFrame = under?.el.style.transform ?? "";
      const fromContent = under?.body.style.transform ?? "";
      const fromShade = shade?.style.opacity ?? "0";
      place(end * width);
      go(top.el, fromTop, top.el.style.transform);
      if (under) {
        go(under.el, fromFrame, under.el.style.transform);
        go(under.body, fromContent, under.body.style.transform);
      }
      if (shade) {
        const to = shade.style.opacity;
        anims.push(
          shade.animate([{ opacity: fromShade }, { opacity: to }], {
            duration: ms,
            easing: NAV_EASE,
          }),
        );
      }
      Promise.all(anims.map((a) => a.finished)).then(done, done);
    },
  };
}
