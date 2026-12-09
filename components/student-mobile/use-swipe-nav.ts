"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { EdgeBack } from "./screen-history";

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
const SWIPE_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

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
function blocked(target: EventTarget | null, root: HTMLElement, edge = false) {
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

const reduced = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Свайп между экранами: палец влево — onNext, вправо — onPrev (null — соседа
 * нет: панель лишь пружинит). Двигает ref-элемент через style.transform без
 * ререндеров (только transform: прозрачность у предка стекла его мутит).
 * Доводка — Web Animations: transform снимается по окончании анимации, а не
 * по таймеру (таймер срабатывал раньше последнего кадра на загруженном
 * телефоне, и экран вставал на место рывком).
 *
 * edgeBack — «Назад» свайпом от левого края в приложении с экрана «Домой»
 * на iPhone, на слоях переходов (screen-history.ts beginEdgeBack): экран
 * идёт за пальцем, под ним — прежний; отпустили дальше 35% ширины или
 * смахнули — «Назад», иначе экран возвращается на место.
 */
export function useSwipeNav(
  ref: RefObject<HTMLElement | null>,
  {
    enabled,
    onPrev,
    onNext,
    edgeBack = null,
  }: {
    enabled: boolean;
    onPrev: (() => void) | null;
    onNext: (() => void) | null;
    edgeBack?: { begin: () => EdgeBack | null; back: () => void } | null;
  },
) {
  const latest = useRef({ enabled, onPrev, onNext, edgeBack });
  useEffect(() => {
    latest.current = { enabled, onPrev, onNext, edgeBack };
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
    let edgeCtl: EdgeBack | null = null;
    let running: Animation | null = null;

    const set = (transform: string) => {
      el.style.transform = transform;
    };
    const clear = () => {
      running?.cancel();
      running = null;
      el.style.transform = "";
      el.style.willChange = "";
    };
    /** Из текущего положения в to; по окончании анимации — done. */
    const slide = (to: string, ms: number, done?: () => void) => {
      const from = el.style.transform || "none";
      running?.cancel();
      el.style.transform = to;
      const a = el.animate([{ transform: from }, { transform: to }], {
        duration: ms,
        easing: SWIPE_EASE,
      });
      running = a;
      a.finished.then(
        () => {
          if (running === a) running = null;
          done?.();
        },
        () => {},
      );
    };

    function onStart(e: TouchEvent) {
      start = null;
      axis = null;
      dx = 0;
      edge = false;
      edgeCtl = null;
      if (busy || !latest.current.enabled || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX < EDGE_PX && latest.current.edgeBack && iosStandalone())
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
        if (edge) {
          edgeCtl = latest.current.edgeBack?.begin() ?? null;
          if (!edgeCtl) {
            start = null;
            return;
          }
        } else el!.style.willChange = "transform";
      }
      e.preventDefault();
      dx = mx;
      if (edgeCtl) {
        // За пальцем, влево дальше места — нет
        dx = Math.max(mx, 0);
        edgeCtl.move(dx);
        return;
      }
      const target = dx < 0 ? latest.current.onNext : latest.current.onPrev;
      // Соседа нет — сопротивление
      const offset = target ? dx : dx * 0.2;
      set(`translate3d(${offset}px, 0, 0)`);
    }

    function springBack() {
      slide("translate3d(0, 0, 0)", IN_MS, clear);
    }

    function onEnd(e: TouchEvent) {
      if (!start || axis !== "x") {
        start = null;
        return;
      }
      const width = el!.offsetWidth;
      const speed = Math.abs(dx) / Math.max(e.timeStamp - start.at, 1);
      start = null;
      if (edgeCtl) {
        const ctl = edgeCtl;
        edgeCtl = null;
        const back = latest.current.edgeBack?.back;
        const commit =
          !!back &&
          (dx > width * EDGE_COMMIT_SHARE ||
            (!reduced() && speed > FLICK_SPEED && dx > FLICK_MIN_PX));
        busy = true;
        ctl.release(commit, () => back?.());
        window.setTimeout(() => (busy = false), 300);
        return;
      }
      const target = dx < 0 ? latest.current.onNext : latest.current.onPrev;
      const commit =
        target &&
        (Math.abs(dx) > width * COMMIT_SHARE ||
          (speed > FLICK_SPEED && Math.abs(dx) > FLICK_MIN_PX));
      if (!commit) return springBack();

      const dir = dx < 0 ? -1 : 1;
      if (reduced()) {
        clear();
        target();
        return;
      }
      busy = true;
      slide(`translate3d(${dir * width}px, 0, 0)`, OUT_MS, () => {
        target();
        // Новый экран въезжает с противоположной стороны (из-за края: без
        // прозрачности он не должен появиться посреди экрана)
        set(`translate3d(${-dir * width}px, 0, 0)`);
        slide("translate3d(0, 0, 0)", IN_MS, () => {
          clear();
          busy = false;
        });
      });
    }

    function onCancel() {
      if (edgeCtl) {
        edgeCtl.release(false, () => {});
        edgeCtl = null;
      } else if (start && axis === "x") springBack();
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
