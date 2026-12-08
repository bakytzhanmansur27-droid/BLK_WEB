"use client";

import { useEffect, useRef, type RefObject } from "react";

/** От края экрана — системный «назад» iPhone, не наш свайп. */
const EDGE_PX = 24;
/** Сдвиг, после которого решаем: горизонтальный свайп или прокрутка. */
const LOCK_PX = 10;
/** Переключить, если протянули на эту долю ширины… */
const COMMIT_SHARE = 0.28;
/** …или быстро смахнули (px/мс) хотя бы на FLICK_MIN_PX. */
const FLICK_SPEED = 0.45;
const FLICK_MIN_PX = 40;
const OUT_MS = 170;
const IN_MS = 220;
/** Свайп от края (PWA iPhone): «Назад», если протянули на эту долю ширины… */
const EDGE_COMMIT_SHARE = 0.35;
const EDGE_OUT_MS = 200;
const EDGE_IN_MS = 260;
const IOS_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Приложение с экрана «Домой» на iPhone: у него нет системного свайпа назад
 * от края — его делаем сами. В Safari край остаётся браузеру.
 */
function iosStandalone() {
  return (
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
    true
  );
}

/**
 * Свайп не начинается в полях ввода, в элементах с data-no-swipe, в
 * горизонтально прокручиваемых блоках (чипы) и внутри position: fixed
 * (модалки, сканер, тест).
 */
function blocked(
  target: EventTarget | null,
  root: HTMLElement,
  edge = false,
) {
  if (!(target instanceof Element)) return true;
  if (
    target.closest(
      edge
        ? 'input, textarea, select, [contenteditable="true"]'
        : '[data-no-swipe], input, textarea, select, [contenteditable="true"]',
    )
  )
    return true;
  for (let n: Element | null = target; n && n !== root; n = n.parentElement) {
    const style = getComputedStyle(n);
    if (style.position === "fixed") return true;
    // От края «Назад» главнее горизонтальной ленты
    if (
      !edge &&
      n.scrollWidth > n.clientWidth + 1 &&
      (style.overflowX === "auto" || style.overflowX === "scroll")
    )
      return true;
  }
  return false;
}

/**
 * Свайп между экранами: палец влево — onNext, вправо — onPrev (null — соседа
 * нет: панель лишь пружинит). Двигает ref-элемент через style.transform без
 * ререндеров (только transform: прозрачность у предка стекла его мутит);
 * после анимации transform снимается, чтобы fixed-оверлеи внутри экранов
 * снова считались от окна.
 *
 * onEdgeBack — «Назад» свайпом от левого края в приложении с экрана «Домой»
 * на iPhone: экран (и шапка — header) идёт за пальцем, отпустили дальше 35%
 * ширины или смахнули — «Назад», иначе экран возвращается на место.
 */
export function useSwipeNav(
  ref: RefObject<HTMLElement | null>,
  {
    enabled,
    onPrev,
    onNext,
    onEdgeBack = null,
    header,
  }: {
    enabled: boolean;
    onPrev: (() => void) | null;
    onNext: (() => void) | null;
    onEdgeBack?: (() => void) | null;
    header?: RefObject<HTMLElement | null>;
  },
) {
  const latest = useRef({ enabled, onPrev, onNext, onEdgeBack, header });
  useEffect(() => {
    latest.current = { enabled, onPrev, onNext, onEdgeBack, header };
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number; at: number } | null = null;
    let axis: "x" | "y" | null = null;
    let dx = 0;
    let busy = false;
    /** Жест начат от левого края — «Назад» (PWA iPhone). */
    let edge = false;

    const targets = () => {
      const head = edge ? latest.current.header?.current : null;
      return head ? [el, head] : [el];
    };
    const set = (transform: string, ms = 0, ease = "cubic-bezier(0.2, 0.8, 0.2, 1)") => {
      for (const t of targets()) {
        t.style.transition = ms ? `transform ${ms}ms ${ease}` : "none";
        t.style.transform = transform;
      }
    };
    const clear = () => {
      for (const t of [el, latest.current.header?.current]) {
        if (!t) continue;
        t.style.transition = "";
        t.style.transform = "";
      }
    };

    function onStart(e: TouchEvent) {
      start = null;
      axis = null;
      dx = 0;
      edge = false;
      if (busy || !latest.current.enabled || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX < EDGE_PX && latest.current.onEdgeBack && iosStandalone())
        edge = true;
      else if (t.clientX < EDGE_PX || t.clientX > window.innerWidth - EDGE_PX)
        return;
      if (blocked(e.target, el!, edge)) return;
      start = { x: t.clientX, y: t.clientY, at: e.timeStamp };
    }

    function onMove(e: TouchEvent) {
      if (!start) return;
      const t = e.touches[0];
      const mx = t.clientX - start.x;
      const my = t.clientY - start.y;
      if (!axis) {
        if (Math.max(Math.abs(mx), Math.abs(my)) < LOCK_PX) return;
        axis = Math.abs(mx) > Math.abs(my) * 1.2 ? "x" : "y";
        if (axis === "y") {
          start = null; // вертикальная прокрутка — не мешаем
          return;
        }
      }
      e.preventDefault();
      dx = mx;
      if (edge) {
        // За пальцем, влево дальше места — нет
        dx = Math.max(mx, 0);
        set(`translate3d(${dx}px, 0, 0)`);
        return;
      }
      const target = dx < 0 ? latest.current.onNext : latest.current.onPrev;
      // Соседа нет — сопротивление
      const offset = target ? dx : dx * 0.2;
      set(`translate3d(${offset}px, 0, 0)`);
    }

    function springBack() {
      set("translate3d(0, 0, 0)", edge ? EDGE_IN_MS : IN_MS, edge ? IOS_EASE : undefined);
      window.setTimeout(clear, edge ? EDGE_IN_MS : IN_MS);
    }

    /** Свайп от края отпущен: «Назад» или на место. */
    function endEdge(speed: number, width: number) {
      const back = latest.current.onEdgeBack;
      const commit =
        back &&
        (dx > width * EDGE_COMMIT_SHARE ||
          (speed > FLICK_SPEED && dx > FLICK_MIN_PX));
      if (!commit) return springBack();
      busy = true;
      set(`translate3d(${width}px, 0, 0)`, EDGE_OUT_MS, IOS_EASE);
      window.setTimeout(() => {
        back();
        // Прежний экран выезжает из-под уходящего, как в iOS
        set(`translate3d(${-width * 0.25}px, 0, 0)`);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            set("translate3d(0, 0, 0)", EDGE_IN_MS, IOS_EASE);
            window.setTimeout(() => {
              clear();
              busy = false;
            }, EDGE_IN_MS);
          }),
        );
      }, EDGE_OUT_MS);
    }

    function onEnd(e: TouchEvent) {
      if (!start || axis !== "x") {
        start = null;
        return;
      }
      const width = el!.offsetWidth;
      const speed = Math.abs(dx) / Math.max(e.timeStamp - start.at, 1);
      start = null;
      if (edge) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          const back = latest.current.onEdgeBack;
          const commit = back && dx > width * EDGE_COMMIT_SHARE;
          clear();
          if (commit) back();
          return;
        }
        return endEdge(speed, width);
      }
      const target = dx < 0 ? latest.current.onNext : latest.current.onPrev;
      const commit =
        target &&
        (Math.abs(dx) > width * COMMIT_SHARE ||
          (speed > FLICK_SPEED && Math.abs(dx) > FLICK_MIN_PX));
      if (!commit) return springBack();

      const dir = dx < 0 ? -1 : 1;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        clear();
        target();
        return;
      }
      busy = true;
      set(`translate3d(${dir * width}px, 0, 0)`, OUT_MS);
      window.setTimeout(() => {
        target();
        // Новый экран въезжает с противоположной стороны (из-за края: без
        // прозрачности он не должен появиться посреди экрана)
        set(`translate3d(${-dir * width}px, 0, 0)`);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            set("translate3d(0, 0, 0)", IN_MS);
            window.setTimeout(() => {
              clear();
              busy = false;
            }, IN_MS);
          }),
        );
      }, OUT_MS);
    }

    function onCancel() {
      if (start && axis === "x") springBack();
      start = null;
    }

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onCancel);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onCancel);
      clear();
    };
  }, [ref]);
}
