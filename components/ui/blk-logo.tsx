/**
 * Логотип «BLK.»: буквы с фирменным градиентом, точка — круглая, как на
 * заставке (mobile-intro.tsx), а не точка шрифта (у Geist она квадратная).
 * Размер — классом text-* в className; точка масштабируется в em.
 * Без "use client" — годится и для серверных страниц.
 */
export function BlkLogo({ className = "" }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="BLK."
      className={`inline-flex items-baseline font-bold tracking-tight whitespace-nowrap ${className}`}
    >
      <span
        aria-hidden
        className="bg-linear-to-br from-[#f7e1e7] via-[#d9a9b6] to-[#8f6f7a] bg-clip-text text-transparent"
      >
        BLK
      </span>
      <span
        aria-hidden
        className="ml-[0.07em] inline-block size-[0.2em] shrink-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,#f7e1e7,#d9a9b6_55%,#8f6f7a)]"
      />
    </span>
  );
}
