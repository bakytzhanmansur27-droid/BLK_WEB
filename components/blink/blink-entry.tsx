import { Sparkles } from "lucide-react";
import Link from "next/link";

/**
 * Карточка «Спроси Blink» на Главной / «Сегодня» и знак Blink — отдельно от
 * экрана чата (blink-screen.tsx): Главная не тянет код чата и движка Blink.
 */
export function BlinkEntry({ href, hint }: { href: string; hint: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-[#141417] px-4 py-3.5 active:scale-[0.99]"
    >
      <BlinkMark />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">Спроси Blink</div>
        <div className="truncate text-sm text-blk-muted">{hint}</div>
      </div>
      <Sparkles className="size-4 shrink-0 text-blk-accent" />
    </Link>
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
