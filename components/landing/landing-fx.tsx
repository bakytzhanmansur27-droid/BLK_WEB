"use client";

import { useEffect } from "react";

/**
 * Поведение лендинга одним эффектом, без перерисовок React:
 * - [data-reveal] ниже первого экрана появляются при прокрутке (data-shown);
 * - [data-play] играют CSS-анимацию / светятся, пока видны (data-playing);
 * - [data-count] «добегают» до значения, когда появились на экране;
 * - свечение за курсором, подсветка карточек [data-glow] и «магнитные»
 *   кнопки — только мышь и без prefers-reduced-motion.
 *
 * Скрывать что-либо можно только после того, как этот код запустился
 * (data-fx на корне), и только то, что сейчас НЕ на экране: hero и всё
 * видимое при загрузке показаны всегда. Сбой IntersectionObserver — всё
 * остаётся видимым (CSS без data-fx ничего не прячет).
 */
export function LandingFx() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-landing]");
    if (!root || typeof IntersectionObserver === "undefined") return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cleanups: (() => void)[] = [];
    const below = (el: Element) => el.getBoundingClientRect().top > innerHeight;

    if (!reduced) {
      // Прячем только то, что ниже экрана: видимое не мигает
      const reveal = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];
      for (const el of reveal) if (!below(el)) el.dataset.shown = "";
      root.dataset.fx = "";
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            (e.target as HTMLElement).dataset.shown = "";
            io.unobserve(e.target);
          }
        },
        { rootMargin: "0px 0px -8% 0px" },
      );
      for (const el of reveal) if (!("shown" in el.dataset)) io.observe(el);
      cleanups.push(() => io.disconnect());

      // Счётчики: в разметке — итог; ниже экрана — с нуля до итога
      const counters = [
        ...root.querySelectorAll<HTMLElement>("[data-count]"),
      ].filter(below);
      const format = (el: HTMLElement, v: number) =>
        v.toLocaleString(el.dataset.locale, {
          minimumFractionDigits: Number(el.dataset.decimals),
          maximumFractionDigits: Number(el.dataset.decimals),
        });
      for (const el of counters) el.textContent = format(el, 0);
      const frames = new Set<number>();
      const counterIo = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            counterIo.unobserve(e.target);
            const el = e.target as HTMLElement;
            const target = Number(el.dataset.count);
            const start = performance.now();
            const tick = (now: number) => {
              const p = Math.min(1, (now - start) / 1600);
              const eased = 1 - (1 - p) ** 4;
              el.textContent = format(el, target * eased);
              if (p < 1) frames.add(requestAnimationFrame(tick));
            };
            frames.add(requestAnimationFrame(tick));
          }
        },
        { threshold: 0.6 },
      );
      counters.forEach((el) => counterIo.observe(el));
      cleanups.push(() => {
        counterIo.disconnect();
        frames.forEach(cancelAnimationFrame);
        // Размонтировали посреди счёта — оставить итог
        for (const el of counters)
          el.textContent = format(el, Number(el.dataset.count));
      });
    }

    // Шапка: после первых 40 px — стеклянный фон (текст под ней не мешает)
    let scrollFrame = 0;
    const onScroll = () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        if (scrollY > 40) root.dataset.scrolled = "";
        else delete root.dataset.scrolled;
      });
    };
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });
    cleanups.push(() => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(scrollFrame);
    });

    const players = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) el.dataset.playing = "";
          else delete el.dataset.playing;
        }
      },
      { threshold: 0.35 },
    );
    root.querySelectorAll("[data-play]").forEach((el) => players.observe(el));
    cleanups.push(() => players.disconnect());

    if (!reduced && matchMedia("(hover: hover) and (pointer: fine)").matches) {
      const glow = root.querySelector<HTMLElement>("[data-cursor-glow]");
      let frame = 0;
      let x = 0;
      let y = 0;
      const onMove = (e: PointerEvent) => {
        x = e.clientX;
        y = e.clientY;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (glow) {
            glow.style.transform = `translate3d(${x}px, ${y}px, 0)`;
            glow.style.opacity = "1";
          }
        });
      };
      addEventListener("pointermove", onMove, { passive: true });
      cleanups.push(() => {
        removeEventListener("pointermove", onMove);
        cancelAnimationFrame(frame);
      });

      // Подсветка рамки карточки там, где мышь
      for (const card of root.querySelectorAll<HTMLElement>("[data-glow]")) {
        const move = (e: PointerEvent) => {
          const r = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${e.clientX - r.left}px`);
          card.style.setProperty("--my", `${e.clientY - r.top}px`);
        };
        card.addEventListener("pointermove", move, { passive: true });
        cleanups.push(() => card.removeEventListener("pointermove", move));
      }

      for (const el of root.querySelectorAll<HTMLElement>("[data-magnetic]")) {
        const move = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          const dx = (e.clientX - r.left - r.width / 2) / r.width;
          const dy = (e.clientY - r.top - r.height / 2) / r.height;
          el.style.transform = `translate(${dx * 10}px, ${dy * 8}px)`;
        };
        const leave = () => (el.style.transform = "");
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerleave", leave);
        cleanups.push(() => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerleave", leave);
        });
      }
    }

    return () => cleanups.forEach((c) => c());
  }, []);

  return null;
}
