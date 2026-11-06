"use client";

import { useEffect } from "react";

/**
 * Поведение лендинга одним эффектом, без перерисовок React:
 * - [data-reveal] ниже первого экрана появляются при прокрутке (data-shown);
 * - меню шапки закрывается после выбора раздела и нажатия вне его.
 *
 * Скрывать можно только после того, как этот код запустился (data-fx на
 * корне), и только то, что сейчас НЕ на экране: первый экран виден всегда.
 * Без JS или IntersectionObserver всё остаётся видимым.
 */
export function LandingFx() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-landing]");
    if (!root) return;
    const cleanups: (() => void)[] = [];

    const menu = root.querySelector<HTMLDetailsElement>("[data-menu]");
    if (menu) {
      const close = (e: Event) => {
        const target = e.target as Element;
        if (!menu.contains(target) || target.closest("a")) menu.open = false;
      };
      document.addEventListener("click", close);
      cleanups.push(() => document.removeEventListener("click", close));
    }

    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced && typeof IntersectionObserver !== "undefined") {
      const reveal = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];
      for (const el of reveal)
        if (el.getBoundingClientRect().top <= innerHeight)
          el.dataset.shown = "";
      root.dataset.fx = "";
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            (e.target as HTMLElement).dataset.shown = "";
            io.unobserve(e.target);
          }
        },
        { rootMargin: "0px 0px -6% 0px" },
      );
      for (const el of reveal) if (!("shown" in el.dataset)) io.observe(el);
      cleanups.push(() => io.disconnect());
    }

    return () => cleanups.forEach((c) => c());
  }, []);

  return null;
}
