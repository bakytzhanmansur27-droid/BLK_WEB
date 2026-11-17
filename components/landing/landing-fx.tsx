"use client";

import { useEffect } from "react";

/** Сколько длится «перебор» букв имени раздела */
const SCRAMBLE_MS = 560;
/** Смена случайных букв — не чаще, чем раз в столько мс */
const SCRAMBLE_TICK_MS = 40;

/**
 * Имя раздела «перебирается»: буквы слева направо встают на место, пока
 * остальные — случайные из букв всех имён (того же алфавита). Только текст
 * узла, без перерисовок React; высота блока задана стилем — список ниже не
 * сдвигается.
 */
function scrambler(el: HTMLElement, reduced: boolean, pool: string[]) {
  let frame = 0;
  return (text: string) => {
    cancelAnimationFrame(frame);
    if (reduced || !pool.length || el.textContent === text) {
      el.textContent = text;
      return;
    }
    const chars = [...text];
    const start = performance.now();
    let last = 0;
    const step = (now: number) => {
      const t = (now - start) / SCRAMBLE_MS;
      if (t >= 1) {
        el.textContent = text;
        return;
      }
      if (now - last >= SCRAMBLE_TICK_MS) {
        last = now;
        el.textContent = chars
          .map((c, i) =>
            /\s/.test(c) || t > 0.3 + (0.7 * (i + 1)) / chars.length
              ? c
              : pool[Math.floor(Math.random() * pool.length)],
          )
          .join("");
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
}

/**
 * Поведение лендинга одним эффектом, без перерисовок React:
 * - [data-reveal] ниже первого экрана появляются при прокрутке (data-shown),
 *   ячейки сеток — каскадом (задержка по --i в стилях);
 * - текущий раздел ([data-section] на линии 45 % экрана): пункт меню и
 *   правой колонки — блоком (aria-current), крупное имя — перебором букв;
 * - линейка прогресса: полоса (transform) и счётчик 000%–100%;
 * - меню шапки закрывается после выбора раздела и нажатия вне его.
 *
 * Скрывать можно только после того, как этот код запустился (data-fx на
 * корне), и только то, что сейчас НЕ на экране: первый экран виден всегда.
 * Без JS, без IntersectionObserver и при prefers-reduced-motion всё видно
 * сразу. Слушатели прокрутки пассивные, обновления — в requestAnimationFrame,
 * прокрутку ничто не перехватывает.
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
    const observing = typeof IntersectionObserver !== "undefined";

    if (!reduced && observing) {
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

    // Текущий раздел
    const asideLinks = [
      ...root.querySelectorAll<HTMLAnchorElement>("[data-aside-link]"),
    ];
    const links = [
      ...asideLinks,
      ...root.querySelectorAll<HTMLAnchorElement>("header nav a[href^='#']"),
    ];
    const title = root.querySelector<HTMLElement>("[data-aside-title]");
    const counter = root.querySelector<HTMLElement>("[data-aside-num]");
    const info = new Map(
      asideLinks.map((a) => [
        a.dataset.asideLink ?? "",
        { name: a.lastChild?.textContent ?? "", num: a.dataset.num ?? "" },
      ]),
    );
    const total = asideLinks.at(-1)?.dataset.num ?? "";
    const pool = [
      ...new Set(
        [...info.values()]
          .map((v) => v.name)
          .join("")
          .replace(/\s/g, ""),
      ),
    ];
    const scramble = title && scrambler(title, reduced, pool);
    cleanups.push(() => scramble?.(title?.textContent ?? ""));
    let current: string | null = null;

    const setCurrent = (id: string) => {
      if (id === current) return;
      current = id;
      for (const a of links) {
        const target = a.dataset.asideLink ?? a.hash.slice(1);
        if (id && target === id) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      }
      const section = info.get(id);
      if (!section) return;
      if (counter) counter.textContent = `${section.num} / ${total}`;
      scramble?.(section.name);
    };

    if (observing) {
      const sections = root.querySelectorAll<HTMLElement>("[data-section]");
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries)
            if (e.isIntersecting)
              setCurrent((e.target as HTMLElement).dataset.section ?? "");
        },
        { rootMargin: "-45% 0px -54% 0px" },
      );
      sections.forEach((el) => io.observe(el));
      cleanups.push(() => io.disconnect());
    }

    // Переход по якорю: у разделов ниже экрана высота оценочная, пока их не
    // показали (content-visibility), и плавная прокрутка может не дойти до
    // цели или проскочить её. Переход штатный (браузер, история, фокус) —
    // после него цель доводится до места, не больше двух раз.
    let settleTimer = 0;
    const afterScroll = (fn: () => void) => {
      clearTimeout(settleTimer);
      const done = () => {
        clearTimeout(settleTimer);
        removeEventListener("scrollend", done);
        fn();
      };
      addEventListener("scrollend", done, { once: true });
      settleTimer = window.setTimeout(done, 1500);
    };
    const settle = (el: HTMLElement, tries: number) => {
      const pad =
        parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingTop,
        ) || 0;
      const off = el.getBoundingClientRect().top - pad;
      const atEnd =
        innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
      if (Math.abs(off) <= 4 || (off > 0 && atEnd) || tries <= 0) return;
      el.scrollIntoView({ behavior: reduced ? "instant" : "smooth" });
      afterScroll(() => settle(el, tries - 1));
    };
    const target = (hash: string) =>
      hash.length > 1
        ? document.getElementById(decodeURIComponent(hash.slice(1)))
        : null;
    const onAnchor = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.<HTMLAnchorElement>(
        "a[href^='#']",
      );
      const el = a && target(a.hash);
      if (el) afterScroll(() => settle(el, 2));
    };
    root.addEventListener("click", onAnchor);
    const initial = target(location.hash);
    if (initial) afterScroll(() => settle(initial, 2));
    cleanups.push(() => {
      clearTimeout(settleTimer);
      root.removeEventListener("click", onAnchor);
    });

    // Линейка прогресса
    const fill = root.querySelector<HTMLElement>("[data-ruler-fill]");
    const count = root.querySelector<HTMLElement>("[data-ruler-count]");
    if (fill && count) {
      let queued = 0;
      let shown = -1;
      const update = () => {
        queued = 0;
        const max = document.documentElement.scrollHeight - innerHeight;
        const p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
        fill.style.transform = `scaleY(${p.toFixed(4)})`;
        const pct = Math.round(p * 100);
        if (pct !== shown) {
          shown = pct;
          count.textContent = `${String(pct).padStart(3, "0")}%`;
        }
      };
      const onScroll = () => {
        if (!queued) queued = requestAnimationFrame(update);
      };
      addEventListener("scroll", onScroll, { passive: true });
      addEventListener("resize", onScroll, { passive: true });
      update();
      cleanups.push(() => {
        cancelAnimationFrame(queued);
        removeEventListener("scroll", onScroll);
        removeEventListener("resize", onScroll);
      });
    }

    return () => cleanups.forEach((c) => c());
  }, []);

  return null;
}
