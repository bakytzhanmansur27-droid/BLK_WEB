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

/**
 * Свайп не начинается в полях ввода, в элементах с data-no-swipe, в
 * горизонтально прокручиваемых блоках (чипы) и внутри position: fixed
 * (модалки, сканер, тест).
 */
function blocked(target: EventTarget | null, root: HTMLElement) {
  if (!(target instanceof Element)) return true;
  if (
    target.closest(
      '[data-no-swipe], input, textarea, select, [contenteditable="true"]',
    )
  )
    return true;
  for (let n: Element | null = target; n && n !== root; n = n.parentElement) {
    const style = getComputedStyle(n);
    if (style.position === "fixed") return true;
    if (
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
 * ререндеров; после анимации transform снимается, чтобы fixed-оверлеи внутри
 * экранов снова считались от окна.
 */
export function useSwipeNav(
  ref: RefObject<HTMLElement | null>,
  {
    enabled,
    onPrev,
    onNext,
  }: {
    enabled: boolean;
    onPrev: (() => void) | null;
    onNext: (() => void) | null;
  },
) {
  const latest = useRef({ enabled, onPrev, onNext });
  useEffect(() => {
    latest.current = { enabled, onPrev, onNext };
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number; at: number } | null = null;
    let axis: "x" | "y" | null = null;
    let dx = 0;
    let busy = false;

    const set = (transform: string, opacity: string, ms = 0) => {
      el.style.transition = ms
        ? `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${ms}ms`
        : "none";
      el.style.transform = transform;
      el.style.opacity = opacity;
    };
    const clear = () => {
      el.style.transition = "";
      el.style.transform = "";
      el.style.opacity = "";
    };

    function onStart(e: TouchEvent) {
      start = null;
      axis = null;
      dx = 0;
      if (busy || !latest.current.enabled || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX < EDGE_PX || t.clientX > window.innerWidth - EDGE_PX)
        return;
      if (blocked(e.target, el!)) return;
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
      const target = dx < 0 ? latest.current.onNext : latest.current.onPrev;
      // Соседа нет — сопротивление
      const offset = target ? dx : dx * 0.2;
      set(
        `translate3d(${offset}px, 0, 0)`,
        String(1 - Math.min(Math.abs(offset) / el!.offsetWidth, 1) * 0.35),
      );
    }

    function springBack() {
      set("translate3d(0, 0, 0)", "1", IN_MS);
      window.setTimeout(clear, IN_MS);
    }

    function onEnd(e: TouchEvent) {
      if (!start || axis !== "x") {
        start = null;
        return;
      }
      const width = el!.offsetWidth;
      const speed = Math.abs(dx) / Math.max(e.timeStamp - start.at, 1);
      start = null;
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
      set(`translate3d(${dir * width}px, 0, 0)`, "0", OUT_MS);
      window.setTimeout(() => {
        target();
        // Новый экран въезжает с противоположной стороны
        set(`translate3d(${-dir * width * 0.3}px, 0, 0)`, "0");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            set("translate3d(0, 0, 0)", "1", IN_MS);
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
