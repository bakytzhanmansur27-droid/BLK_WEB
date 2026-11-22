/**
 * Текстовый логотип «Blvck.App» в стиле заставки (app-intro.tsx,
 * .blk-intro-word) без анимации: «Blvck» — крупно и жирно, точка — круглая
 * акцентом со свечением (у Geist точка квадратная), «App» — мельче, тоньше и
 * приглушённее. Всегда в одну строку. Рядом со знаком — через BlkLockup.
 * Без "use client" — годится и для серверных страниц.
 */
export type WordmarkSize = "xs" | "sm" | "md" | "lg" | "xl";

/**
 * Кегль слова и доля «App». На мелких кеглях доля больше, чем на заставке
 * (0,5), — иначе «App» мельче 10 px и не читается.
 */
const WORD: Record<WordmarkSize, { text: string; app: string }> = {
  xs: { text: "text-sm", app: "text-[0.72em]" },
  sm: { text: "text-base", app: "text-[0.66em]" },
  md: { text: "text-xl", app: "text-[0.6em]" },
  lg: { text: "text-2xl", app: "text-[0.55em]" },
  xl: { text: "text-4xl", app: "text-[0.5em]" },
};

export function BlkWordmark({
  size = "md",
  className = "",
}: {
  size?: WordmarkSize;
  className?: string;
}) {
  const { text, app } = WORD[size];
  return (
    <span
      role="img"
      aria-label="Blvck.App"
      className={`inline-flex shrink-0 items-baseline leading-none font-bold tracking-[-0.035em] whitespace-nowrap ${text} ${className}`}
    >
      <span aria-hidden className="text-[#e6e7ec]">
        Blvck
      </span>
      <span
        aria-hidden
        className="ml-[0.07em] inline-block size-[0.2em] shrink-0 rounded-full bg-blk-accent shadow-[0_0_0.16em_color-mix(in_srgb,var(--color-blk-accent)_70%,transparent)]"
      />
      <span
        aria-hidden
        className={`ml-[0.09em] font-semibold tracking-[0.01em] text-[rgba(236,238,245,0.66)] ${app}`}
      >
        App
      </span>
    </span>
  );
}
