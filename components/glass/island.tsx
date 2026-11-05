"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { NeonRim } from "./glass";

/**
 * Нижний остров мобилки: стекло с подписанными кнопками. Ширина — экран без
 * 12 px по краям, кнопки делят её по длине подписи: ни на одном языке подписи
 * не наезжают друг на друга.
 */
export function Island({
  label,
  hidden,
  children,
}: {
  label: string;
  /** Клавиатура открыта: не закрывать поле ввода */
  hidden: boolean;
  children: ReactNode;
}) {
  return (
    <nav
      aria-label={label}
      hidden={hidden}
      className="fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto w-[calc(100%-1.5rem)] max-w-[456px]"
    >
      <div className="g-island flex h-[88px] items-center justify-between rounded-[var(--g-radius-island)] px-1.5">
        {children}
      </div>
    </nav>
  );
}

/** Кнопка острова: иконка и подпись 10px. dot — индикатор нового. */
export function IslandButton({
  icon: Icon,
  label,
  active = false,
  dot = false,
  ariaLabel,
  ...props
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  dot?: boolean;
  ariaLabel?: string;
} & Omit<ComponentProps<"button">, "aria-label">) {
  return (
    <button
      {...props}
      type="button"
      aria-label={ariaLabel}
      aria-current={active ? "page" : undefined}
      className={`g-island-item ${active ? "g-island-on" : ""}`}
    >
      <span className="relative">
        <Icon className="size-[23px]" strokeWidth={1.6} />
        {dot && <span className="g-dot absolute -top-0.5 -right-1" />}
      </span>
      <span data-island-label>{label}</span>
    </button>
  );
}

/** Центральная кнопка QR — крупнее остальных, с неоном. */
export function IslandQr({
  icon: Icon,
  ariaLabel,
  ...props
}: {
  icon: LucideIcon;
  ariaLabel: string;
} & Omit<ComponentProps<"button">, "aria-label">) {
  return (
    <button
      {...props}
      type="button"
      aria-label={ariaLabel}
      className="g-island-qr g-pressable"
    >
      <span className="g-island-qr-face">
        <NeonRim />
        <Icon className="size-[26px]" strokeWidth={2} />
      </span>
      <span data-island-label className="g-island-qr-label">
        QR
      </span>
    </button>
  );
}
