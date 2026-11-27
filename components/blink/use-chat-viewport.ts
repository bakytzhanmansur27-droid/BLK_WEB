"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/** Видимая область меньше окна больше чем на столько — открыта клавиатура. */
const KEYBOARD_MIN_PX = 150;
/** Дальше от низа — кнопка «к последнему сообщению». */
export const AWAY_FROM_END_PX = 200;
/** Ближе к низу — лента «внизу» и следует за новым текстом. */
const AT_END_PX = 24;

/**
 * Экран чата как в мессенджере: корень — fixed по видимой области
 * (visualViewport), прокручивается только лента, страница — нет.
 *
 * iOS Safari и PWA при клавиатуре сжимают только visualViewport, а окно
 * сдвигают; после её закрытия окно часто остаётся сдвинутым — под полем
 * оставалась пустая полоса и полоса прокрутки страницы. Поэтому: html и body
 * не прокручиваются, высота и верх корня — из visualViewport (`--blink-vvh`,
 * `--blink-vvt`, пересчёт раз в кадр), на blur поля и resize — окно на место.
 * `data-kb` на корне — клавиатура открыта (отступ safe-area снизу не нужен).
 * Всё пишется прямо в стиль корня: React не перерисовывается.
 */
export function useChatViewport(
  rootRef: RefObject<HTMLElement | null>,
  active: boolean,
) {
  useLayoutEffect(() => {
    if (!active) return;
    const root = rootRef.current;
    if (!root) return;
    const html = document.documentElement;
    const body = document.body;
    const saved = [
      html.style.overflow,
      html.style.overscrollBehavior,
      body.style.overflow,
      body.style.overscrollBehavior,
    ];
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";

    const viewport = window.visualViewport;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later: ReturnType<typeof setTimeout>[] = [];
    // Высота окна без клавиатуры: на iOS innerHeight бывает сжат вместе с
    // клавиатурой, и «innerHeight − visualViewport» её не видел
    let baseline = Math.max(window.innerHeight, viewport?.height ?? 0);
    const editing = () => {
      const el = document.activeElement;
      return (
        !!el &&
        root.contains(el) &&
        (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)
      );
    };

    const apply = () => {
      frame = 0;
      // Увеличение щипком (веб-кабинет) — не клавиатура: размер не трогаем
      if (viewport && viewport.scale > 1.01) return;
      const height = viewport?.height ?? window.innerHeight;
      if (!editing()) baseline = Math.max(window.innerHeight, height);
      const keyboard = baseline - height > KEYBOARD_MIN_PX;
      // Пока клавиатура открыта, окно не трогаем: scrollTo на iOS сдвигает
      // видимую область без события scroll — offsetTop устаревал, корень
      // вставал выше неё, и над клавиатурой оставалась пустая полоса
      if (!keyboard && window.scrollY !== 0) window.scrollTo(0, 0);
      const top = viewport?.offsetTop ?? 0;
      root.style.setProperty("--blink-vvh", `${Math.round(height)}px`);
      root.style.setProperty("--blink-vvt", `${Math.round(top)}px`);
      root.toggleAttribute("data-kb", keyboard);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    // Клавиатура открывается анимацией (~250 мс), resize iOS шлёт не всегда в
    // конце: замер ещё несколько раз по ходу
    const onFocus = () => {
      later.splice(0).forEach(clearTimeout);
      for (const ms of [0, 120, 300, 600]) later.push(setTimeout(schedule, ms));
    };
    // Клавиатуру закрыли (✓ или свайп): окно — на место, высота — заново
    const onBlur = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        window.scrollTo(0, 0);
        schedule();
      }, 0);
    };

    apply();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    root.addEventListener("focusout", onBlur);
    root.addEventListener("focusin", onFocus);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      later.forEach(clearTimeout);
      root.removeEventListener("focusin", onFocus);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      root.removeEventListener("focusout", onBlur);
      [
        html.style.overflow,
        html.style.overscrollBehavior,
        body.style.overflow,
        body.style.overscrollBehavior,
      ] = saved;
      root.removeAttribute("data-kb");
    };
  }, [active, rootRef]);
}

/**
 * Лента «прилипает» к низу, пока читатель внизу: новый текст (стриминг),
 * картинка, клавиатура — низ остаётся на экране. Прокрутил вверх сам — лента
 * стоит на месте; вернулся к низу — снова следует.
 *
 * away — дальше AWAY_FROM_END_PX от низа (кнопка ↓), unread — пока читатель
 * был наверху, внизу появилось новое (точка на кнопке).
 */
export function useStickToEnd(
  scrollRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  active: boolean,
) {
  const stick = useRef(true);
  /**
   * Идёт программная плавная прокрутка: она едет к прежнему низу, а лента
   * тем временем растёт — её движение «вверх» не считается жестом читателя.
   * Снимается касанием, колесом или когда прокрутка закончилась.
   */
  const auto = useRef(false);
  const autoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [away, setAway] = useState(false);
  const [unread, setUnread] = useState(false);

  const scrollToEnd = useCallback(
    (behavior: ScrollBehavior = "instant") => {
      const el = scrollRef.current;
      if (!el) return;
      stick.current = true;
      // Уже внизу — прокрутки (и её событий) не будет: флаг не ставим
      const moves = el.scrollHeight - el.scrollTop - el.clientHeight > 1;
      auto.current = behavior === "smooth" && moves;
      clearTimeout(autoTimer.current);
      // Страховка: флаг не живёт дольше самой длинной плавной прокрутки
      if (auto.current)
        autoTimer.current = setTimeout(() => (auto.current = false), 1000);
      el.scrollTo({ top: el.scrollHeight, behavior });
    },
    [scrollRef],
  );

  useEffect(() => {
    if (!active) return;
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    let lastTop = el.scrollTop;
    let lastHeight = content.offsetHeight;
    let lastWidth = content.offsetWidth;

    const measure = () => {
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (gap <= AT_END_PX) stick.current = true;
      // Вверх — только сам читатель (программная прокрутка — всегда вниз)
      else if (el.scrollTop < lastTop - 1) {
        // Плавная прокрутка догоняет растущую ленту рядом с низом; скачок
        // дальше экрана от низа — уже читатель (клавиатура, полоса прокрутки)
        if (!auto.current || gap > Math.max(400, el.clientHeight)) {
          auto.current = false;
          stick.current = false;
        }
      }
      lastTop = el.scrollTop;
      const far = gap > AWAY_FROM_END_PX;
      setAway(far);
      if (!far) setUnread(false);
    };
    const onResize = () => {
      const height = content.offsetHeight;
      const width = content.offsetWidth;
      // Выше из-за другой ширины (поворот, окно) — не новое сообщение
      const grew = height > lastHeight + 1 && width === lastWidth;
      lastHeight = height;
      lastWidth = width;
      if (stick.current) {
        el.scrollTop = el.scrollHeight;
        lastTop = el.scrollTop;
      } else if (grew) setUnread(true);
      measure();
    };

    // Жест читателя — прокрутку снова решает он
    const byUser = () => (auto.current = false);
    const settled = () => {
      if (!auto.current) return;
      auto.current = false;
      if (stick.current) el.scrollTop = el.scrollHeight;
      measure();
    };
    // Без scrollend (старый Safari) — по таймеру после последнего события
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      measure();
      clearTimeout(idle);
      if (auto.current) idle = setTimeout(settled, 150);
    };

    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    ro.observe(content);
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", settled);
    el.addEventListener("touchstart", byUser, { passive: true });
    el.addEventListener("wheel", byUser, { passive: true });
    el.addEventListener("pointerdown", byUser, { passive: true });
    el.addEventListener("keydown", byUser);
    return () => {
      clearTimeout(idle);
      clearTimeout(autoTimer.current);
      ro.disconnect();
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", settled);
      el.removeEventListener("touchstart", byUser);
      el.removeEventListener("wheel", byUser);
      el.removeEventListener("pointerdown", byUser);
      el.removeEventListener("keydown", byUser);
    };
  }, [active, scrollRef, contentRef]);

  return { away, unread, scrollToEnd };
}
