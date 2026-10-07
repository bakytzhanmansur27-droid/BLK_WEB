"use client";

import type { LucideIcon } from "lucide-react";

/** Кнопка нижней навигации мобилок (/m/student, /m/teacher). */
export function NavButton({
  icon: Icon,
  label,
  active,
  badge,
  danger = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  badge?: number;
  /** Красный бейдж — для просроченного */
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative flex flex-1 flex-col items-center gap-1 py-2 text-sm transition-colors ${
        active ? "text-blk-accent" : "text-blk-muted"
      }`}
    >
      <Icon className="size-[22px]" strokeWidth={active ? 2.25 : 1.75} />
      {label}
      {badge ? (
        <span
          className={`absolute top-0.5 left-1/2 ml-2 min-w-5 rounded-full px-1.5 text-sm leading-5 font-semibold ${
            danger ? "bg-[#ff5c8a] text-white" : "bg-blk-accent text-[#1a1014]"
          }`}
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}

/** Центральная акцентная кнопка навигации (QR). */
export function NavCenterButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <div className="flex flex-1 justify-center">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="-mt-6 mb-1.5 flex size-14 items-center justify-center rounded-2xl bg-blk-accent text-[#1a1014] shadow-[0_10px_30px_-8px_color-mix(in_srgb,var(--color-blk-accent)_90%,transparent)] ring-4 ring-blk-bg active:scale-95"
      >
        <Icon className="size-7" />
      </button>
    </div>
  );
}
