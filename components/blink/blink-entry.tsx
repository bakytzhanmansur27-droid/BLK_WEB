"use client";

import { ChevronLeft, Sparkles } from "lucide-react";
import { useRef, type ReactNode } from "react";
import type { BlinkRole } from "@/lib/blink/types";
import { usePreloadWhenVisible } from "@/components/ui/lazy-screens";
import { useOnline } from "@/components/student-mobile/use-online";
import { NeonRim } from "@/components/glass/glass";
import { closeBlink, openBlink } from "./use-blink-open";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Карточка Blink в сетке Главной студента: неон, как у главных блоков. */
export function BlinkTile({
  preload,
  neon = true,
}: {
  /** Загрузка кода экрана чата (тот же import(), что у next/dynamic) */
  preload: () => Promise<unknown>;
  /** false — обычная плитка: неон уже занят другими блоками экрана */
  neon?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  usePreloadWhenVisible(ref, preload);
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => openBlink()}
      onPointerDown={() => void preload().catch(() => {})}
      className={`g-tile g-pressable ${neon ? "g-neon" : "g-surface"}`}
    >
      {neon && <NeonRim />}
      <Sparkles
        className="size-6 text-(--g-accent-faint)"
        strokeWidth={1.8}
        aria-hidden
      />
      <span className="flex min-w-0 flex-col gap-px">
        <span className="truncate text-base font-semibold">Blink AI</span>
        <span className="truncate text-xs text-[#c3c5d0]">
          {tr("common.blink_entry.vash_assistent")}
        </span>
      </span>
    </button>
  );
}

const TAGLINE: Record<BlinkRole, string> = lazyMap(() => ({
  student: tr("common.blink_entry.tvoy_uchebnyy_assistent"),
  teacher: tr("common.blink_entry.vash_uchebnyy_assistent"),
}));

/** Шапка Blink: «Назад», знак, название; справа — children (история). */
export function BlinkHeader({
  role,
  children,
}: {
  role: BlinkRole;
  children?: ReactNode;
}) {
  // Тот же статус сети, что в шапке кабинета (navigator.onLine)
  const online = useOnline();
  return (
    <header
      data-blink-header
      className="g-header-blink relative z-30 shrink-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3"
    >
      {/*
        Полоса под статус-баром — fixed, сплошной background-color: WebKit
        (Safari и PWA на iPhone) берёт его цвет для зоны статус-бара, а не
        размывает под ней верх страницы вместе с заголовком. Без отступа
        safe-area (ПК, Android без выреза) — высота 0.
      */}
      <div aria-hidden data-blink-statusbar className="g-blink-statusbar" />
      {/* Подложка — соседний слой без размытия и масок; текст выше неё */}
      <div aria-hidden className="g-header-blink-bg" />
      <div
        data-blink-header-text
        className="relative z-[2] flex items-center gap-2.5"
      >
        <button
          type="button"
          onClick={() => closeBlink()}
          aria-label={tr("common.blink_entry.nazad")}
          className="rounded-xl p-2 text-blk-accent active:bg-(--blk-surface)"
        >
          <ChevronLeft className="size-5" />
        </button>
        {/* Короткое свечение: длинное заходило под заголовок дымкой */}
        <BlinkMark soft />
        <div className="min-w-0 flex-1">
          {/* Статус — в строке заголовка: подзаголовок целиком помещается на 360 px */}
          <div className="flex items-center gap-2">
            <h1 className="text-base leading-tight font-semibold">Blink</h1>
            <span
              className={`flex shrink-0 items-center gap-1 text-sm leading-tight ${online ? "text-emerald-300" : "text-amber-300"}`}
            >
              <span
                className={`size-1.5 rounded-full ${online ? "bg-emerald-300" : "bg-amber-300"}`}
              />
              {valueLabel(
                online
                  ? tr("common.blink_entry.onlayn")
                  : tr("common.blink_entry.ne_v_seti"),
              )}
            </span>
          </div>
          <div className="truncate text-sm text-blk-muted">{TAGLINE[role]}</div>
        </div>
        {children}
      </div>
    </header>
  );
}

/**
 * Корень экрана чата: fixed по видимой области (--blink-vvh / --blink-vvt
 * ставит useChatViewport), прокручивается только лента внутри.
 */
export const BLINK_ROOT =
  "group/blink fixed inset-x-0 top-[var(--blink-vvt,0px)] h-[var(--blink-vvh,100dvh)]";

/** Ширина колонки чата: мобилка и веб-кабинет. */
export const BLINK_NARROW = "max-w-[480px]";
export const BLINK_WIDE = "max-w-[860px]";

/** Blink, пока грузится код чата: та же шапка с «Назад», место под приветствие и поле. */
export function BlinkSkeleton({
  role,
  wide = false,
}: {
  role: BlinkRole;
  wide?: boolean;
}) {
  return (
    <div className={BLINK_ROOT}>
      <div
        aria-busy
        data-blink-wide={wide || undefined}
        className={`g-transparent mx-auto flex h-full w-full flex-col bg-blk-bg text-blk-text ${wide ? BLINK_WIDE : BLINK_NARROW}`}
      >
        <BlinkHeader role={role} />
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-4 px-5 pt-4 pb-6">
          <BlinkMark large />
          <div className="h-16 w-full animate-pulse rounded-2xl bg-blk-card" />
          <div className="h-10 w-2/3 animate-pulse rounded-full bg-blk-card" />
        </div>
        <div className="g-composer relative z-30 shrink-0 border-t border-blk-border/60 bg-blk-bg/90 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="h-[54px] rounded-[24px] border border-blk-border bg-(--blk-surface)" />
        </div>
      </div>
    </div>
  );
}

/** Знак Blink: искра на акцентном градиенте; soft — короткое свечение (шапка). */
export function BlinkMark({
  large = false,
  soft = false,
}: {
  large?: boolean;
  soft?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center bg-linear-to-br from-blk-accent to-(--blk-accent-deep) text-(--blk-on-accent) ${
        soft
          ? "shadow-[0_0_8px_color-mix(in_srgb,var(--color-blk-accent)_22%,transparent)]"
          : "shadow-[0_0_24px_color-mix(in_srgb,var(--color-blk-accent)_30%,transparent)]"
      } ${large ? "size-14 rounded-2xl" : "size-9 rounded-xl"}`}
    >
      <Sparkles className={large ? "size-7" : "size-4.5"} />
    </span>
  );
}
