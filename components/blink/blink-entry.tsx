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

/**
 * Карточка «Спроси Blink» на Главной / «Сегодня», шапка, скелетон и знак
 * Blink — отдельно от экрана чата (blink-screen.tsx): Главная не тянет код
 * чата и движка Blink. Код чата грузится, когда карточка видна на экране
 * (и по касанию); не успел — сразу скелетон с той же шапкой.
 */
export function BlinkEntry({
  hint,
  preload,
}: {
  hint: string;
  /** Загрузка кода экрана чата (тот же import(), что у next/dynamic) */
  preload: () => Promise<unknown>;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  usePreloadWhenVisible(ref, preload);
  return (
    <button
      ref={ref}
      type="button"
      onClick={openBlink}
      onPointerDown={() => void preload().catch(() => {})}
      className="flex w-full items-center gap-3 rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-(--blk-surface-soft) px-4 py-3.5 text-left active:scale-[0.99]"
    >
      <BlinkMark />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{tr("common.blink_entry.sprosi_blink")}</div>
        <div className="truncate text-sm text-blk-muted">{hint}</div>
      </div>
      <Sparkles className="size-4 shrink-0 text-blk-accent" />
    </button>
  );
}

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
      onClick={openBlink}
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
    <header className="g-header sticky top-0 z-30 border-b border-blk-border/60 bg-blk-bg/85 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => closeBlink()}
          aria-label={tr("common.blink_entry.nazad")}
          className="rounded-xl p-2 text-blk-accent active:bg-(--blk-surface)"
        >
          <ChevronLeft className="size-5" />
        </button>
        <BlinkMark />
        <div className="min-w-0 flex-1">
          <h1 className="text-base leading-tight font-semibold">Blink</h1>
          <div className="flex items-center gap-1.5 text-sm text-blk-muted">
            <span className="min-w-0 truncate">{TAGLINE[role]}</span>·
            <span
              className={`flex shrink-0 items-center gap-1 ${online ? "text-emerald-300" : "text-amber-300"}`}
            >
              <span
                className={`size-1.5 rounded-full ${online ? "bg-emerald-300" : "bg-amber-300"}`}
              />
              {valueLabel(online ? tr("common.blink_entry.onlayn") : tr("common.blink_entry.ne_v_seti"))}
            </span>
          </div>
        </div>
        {children}
      </div>
    </header>
  );
}

/** Blink, пока грузится код чата: та же шапка с «Назад», место под приветствие и поле. */
export function BlinkSkeleton({ role }: { role: BlinkRole }) {
  return (
    <div
      aria-busy
      className="g-transparent mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-blk-bg text-blk-text"
    >
      <BlinkHeader role={role} />
      <div className="flex flex-1 flex-col justify-end gap-4 px-5 pt-4 pb-6">
        <BlinkMark large />
        <div className="h-16 w-full animate-pulse rounded-2xl bg-blk-card" />
        <div className="h-10 w-2/3 animate-pulse rounded-full bg-blk-card" />
      </div>
      <div className="g-composer sticky bottom-0 z-30 border-t border-blk-border/60 bg-blk-bg/90 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="h-11 rounded-xl border border-blk-border bg-(--blk-surface)" />
      </div>
    </div>
  );
}

/** Знак Blink: искра на акцентном градиенте. */
export function BlinkMark({ large = false }: { large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center bg-linear-to-br from-blk-accent to-(--blk-accent-deep) text-[#1a1014] shadow-[0_0_24px_color-mix(in_srgb,var(--color-blk-accent)_30%,transparent)] ${
        large ? "size-14 rounded-2xl" : "size-9 rounded-xl"
      }`}
    >
      <Sparkles className={large ? "size-7" : "size-4.5"} />
    </span>
  );
}
