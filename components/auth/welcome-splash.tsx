import type { LucideIcon } from "lucide-react";
import { BlkMark } from "@/components/brand/BlkMark";
import { tr } from "@/lib/i18n";

/** Полноэкранное приветствие после входа; перенаправление делает родитель. */
export function WelcomeSplash({
  roleLabel,
  icon: Icon,
  message,
  durationMs,
}: {
  roleLabel: string;
  icon: LucideIcon;
  message: string;
  durationMs: number;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0a0c]/85 p-4 backdrop-blur-md motion-safe:animate-[blk-fade-in_300ms_ease-out]"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 size-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-blk-accent/15 blur-[120px]"
      />

      <div className="g-surface g-blur relative w-full max-w-md rounded-[var(--g-radius-hero)] px-8 pt-9 pb-8 text-center motion-safe:animate-[blk-card-in_500ms_cubic-bezier(0.16,1,0.3,1)]">
        {/* Знак слева от надписи; точка — круглая, как в BlkWordmark (у Geist
            точка квадратная). Появляется вместе с карточкой (blk-card-in) */}
        <div className="flex items-center justify-center gap-3">
          <BlkMark size={64} className="max-sm:h-14 max-sm:w-auto" />
          <h2
            aria-label="Blvck.App"
            className="blk-neon text-[34px] leading-none font-bold tracking-tight text-[#fbeef2] sm:text-[40px]"
          >
            <span aria-hidden>Blvck</span>
            <span
              aria-hidden
              className="mx-[0.06em] inline-block size-[0.2em] rounded-full bg-blk-accent shadow-[0_0_10px_color-mix(in_srgb,var(--color-blk-accent)_70%,transparent)]"
            />
            <span aria-hidden>App</span>
          </h2>
        </div>

        <div className="mt-7 flex justify-center">
          <div className="relative flex size-16 items-center justify-center">
            <span className="absolute inset-0 rounded-full border-2 border-zinc-800" />
            <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-blk-accent border-r-blk-accent/40 [animation-duration:1.1s]" />
            <Icon className="size-6 text-blk-accent" />
          </div>
        </div>

        <span className="mt-4 inline-flex items-center rounded-full border border-blk-accent/30 bg-blk-accent/10 px-3 py-1 text-xs font-medium text-blk-accent">
          {roleLabel}
        </span>

        <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-[#e4e4e9] motion-safe:animate-[blk-rise_600ms_200ms_ease-out_both]">
          {message}
        </p>

        <div className="mt-7 h-1 overflow-hidden rounded-full bg-(--blk-track)">
          <div
            className="h-full origin-left rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent shadow-[0_0_12px_color-mix(in_srgb,var(--color-blk-accent)_80%,transparent)] animate-[blk-progress_linear_forwards]"
            style={{ animationDuration: `${durationMs}ms` }}
          />
        </div>
        <p className="mt-3 text-xs text-blk-muted">
          {tr("auth.welcome_splash.perenapravlenie_v_panel", { roleLabel })}
        </p>
      </div>
    </div>
  );
}
