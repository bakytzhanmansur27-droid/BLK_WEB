"use client";

import { LoaderCircle, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { tr } from "@/lib/i18n";

const fieldBase =
  "rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm text-blk-text outline-none transition-colors placeholder:text-blk-muted focus:border-blk-accent/60";

export const fieldClass = `w-full ${fieldBase}`;

/** Компактный select для панелей фильтров: ширина по содержимому. */
export const selectClass = `w-auto max-w-full ${fieldBase}`;

export const primaryButtonClass =
  "g-primary flex items-center gap-2 rounded-xl bg-blk-accent px-4 py-2.5 text-sm font-medium text-(--blk-on-accent) shadow-[0_8px_24px_-10px_color-mix(in_srgb,var(--color-blk-accent)_70%,transparent)] transition-colors hover:bg-(--blk-accent-hover)";

/**
 * Удаление и другие необратимые действия — одна красная кнопка везде. Красный
 * (#ff5c6c, наведение #ff8a94) отчётливо отличается от розового бренда, текст —
 * всегда тёмный #1a1014, не от акцента (контраст ≥ 4,5 — scripts/glass.test.ts).
 */
export const dangerButtonClass =
  "flex items-center gap-2 rounded-xl bg-[#ff5c6c] px-4 py-2.5 text-sm font-medium text-[#1a1014] transition-colors hover:bg-[#ff8a94] disabled:cursor-not-allowed disabled:opacity-60";

export const secondaryButtonClass =
  "flex items-center gap-2 rounded-xl border border-blk-border px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-(--blk-surface-2) hover:text-blk-text";

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-[#c9c9cf]">{label}</span>
      {children}
      {error && (
        <span data-selectable className="text-xs text-[#ff5c6c]">
          {error}
        </span>
      )}
    </label>
  );
}

/** Футер модалки: «Отмена» + submit-кнопка формы. */
/** Отправка формы с ожиданием ответа: pending блокирует повторный сабмит. */
export function usePendingSubmit() {
  const [pending, setPending] = useState(false);
  async function submit(task: () => Promise<void> | void) {
    if (pending) return;
    setPending(true);
    try {
      await task();
    } finally {
      setPending(false);
    }
  }
  return [pending, submit] as const;
}

export function ModalActions({
  submitLabel,
  onCancel,
  pending = false,
}: {
  submitLabel: string;
  onCancel: () => void;
  /** Идёт сохранение — кнопка заблокирована и показывает спиннер. */
  pending?: boolean;
}) {
  return (
    <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
      <button type="button" onClick={onCancel} className={secondaryButtonClass}>
        {tr("common.modal.otmena")}
      </button>
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
      >
        {pending && <LoaderCircle className="size-4 animate-spin" />}
        {submitLabel}
      </button>
    </div>
  );
}

const sizeClass = {
  md: "max-w-lg rounded-2xl border",
  lg: "max-w-3xl rounded-2xl border",
  /** Во весь экран (QR на проекторе) */
  full: "h-full max-w-none",
};

/**
 * Открытые модалки, верхняя — последняя. Прокрутку страницы блокирует первая
 * и возвращает последняя закрытая — в каком бы порядке они ни закрылись
 * (вложенные окна закрываются разом: React чистит эффекты родителя раньше
 * дочернего, и «запомнить прежнее значение» оставляло overflow: hidden).
 * Esc закрывает только верхнюю.
 */
const openModals: symbol[] = [];
let savedOverflow = "";

function lockScroll(id: symbol) {
  if (openModals.length === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  openModals.push(id);
}

function unlockScroll(id: symbol) {
  const i = openModals.indexOf(id);
  if (i >= 0) openModals.splice(i, 1);
  if (openModals.length === 0) document.body.style.overflow = savedOverflow;
}

export function Modal({
  title,
  onClose,
  children,
  size = "md",
  closeOnBackdrop = true,
  sheet = false,
  screen = false,
  headerExtra,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  size?: keyof typeof sizeClass;
  /** false для длинных форм, чтобы случайный клик мимо не терял ввод. */
  closeOnBackdrop?: boolean;
  /** Шторка снизу на телефоне (в зоне стекла); шире — обычное окно. */
  sheet?: boolean;
  /**
   * Экран приложения во весь размер (тренажёр экзамена): фон — свечение зоны
   * стекла (.g-dialog-screen), окно — колонка, крестик 44×44. Подразумевает
   * size="full".
   */
  screen?: boolean;
  /** Справа в шапке, перед крестиком (таймер) */
  headerExtra?: ReactNode;
}) {
  const box = screen ? "full" : size;
  const titleId = useId();

  // onClose — новая функция на каждый рендер: держим в ref, чтобы эффект
  // (и блокировка прокрутки) не перезапускался
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const id = Symbol("modal");
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && openModals[openModals.length - 1] === id)
        onCloseRef.current();
    }
    lockScroll(id);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      unlockScroll(id);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm ${sheet ? "g-sheet" : ""} ${box === "full" ? "" : "p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"}`}
      onMouseDown={(e) =>
        closeOnBackdrop && e.target === e.currentTarget && onClose()
      }
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`max-h-full w-full ${sizeClass[box]} ${screen ? "g-dialog-screen flex flex-col" : ""} overflow-y-auto border-blk-border bg-blk-card shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_color-mix(in_srgb,var(--color-blk-accent)_4%,transparent)]`}
      >
        <div
          className={`sticky top-0 z-10 flex items-center justify-between border-b border-blk-border bg-blk-card px-6 py-4 ${box === "full" ? "pt-[max(1rem,env(safe-area-inset-top))]" : ""}`}
        >
          <h2 id={titleId} className="text-lg font-medium">
            {title}
          </h2>
          <div className="flex shrink-0 items-center gap-2">
            {headerExtra}
            <button
              type="button"
              aria-label={tr("common.modal.zakryt")}
              onClick={onClose}
              className={
                screen
                  ? "-my-2 -mr-3 flex size-11 items-center justify-center rounded-xl text-[#e4e5ec] transition-colors hover:bg-(--blk-surface-2) hover:text-blk-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blk-accent"
                  : "rounded-lg p-1.5 text-blk-muted transition-colors hover:bg-(--blk-surface-2) hover:text-blk-text"
              }
            >
              <X className={screen ? "size-5" : "size-4"} />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
