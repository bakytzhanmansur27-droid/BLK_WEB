import s from "./landing.module.css";

/**
 * Шёлковые ленты hero: каждая — пучок тонких кривых, промежуточных между
 * двумя кубическими Безье A и B (14 чисел: 7 точек, два сегмента). Кривые
 * пересекаются — лента «перекручивается». Яркость линий по ширине ленты —
 * блики, как у ткани. Разметка статичная (детерминированная, без гидратации);
 * движение — только transform слоя в CSS.
 */
type Curve = readonly number[];

function strands(
  a: Curve,
  b: Curve,
  count: number,
  glints: [number, number, number][],
) {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    const p = a.map((v, k) => Math.round(v + (b[k] - v) * t));
    const glow = glints.reduce(
      (sum, [at, width, power]) =>
        sum + power * Math.exp(-(((t - at) / width) ** 2)),
      0.07,
    );
    return {
      d: `M${p[0]} ${p[1]}C${p.slice(2, 8).join(" ")} ${p.slice(8, 14).join(" ")}`,
      opacity: Math.min(0.85, glow).toFixed(2),
    };
  });
}

const MAIN = strands(
  [-200, 760, 150, 560, 520, 900, 860, 600, 1200, 300, 1450, 330, 1800, 200],
  [-200, 420, 220, 660, 480, 340, 860, 560, 1240, 780, 1500, 560, 1800, 680],
  46,
  [
    [0.26, 0.09, 0.6],
    [0.74, 0.07, 0.35],
  ],
);

const UPPER = strands(
  [-200, 210, 300, 90, 600, 390, 1000, 270, 1400, 150, 1550, 50, 1800, -30],
  [-200, 50, 260, 270, 640, 130, 1000, 190, 1360, 250, 1600, 210, 1800, 70],
  30,
  [[0.5, 0.14, 0.32]],
);

/** compact — одна лента без свечений (фон финальной панели). */
export function Silk({ compact = false }: { compact?: boolean }) {
  // Свои id градиентов у каждого экземпляра (Silk на странице дважды)
  const id = compact ? "silk-c" : "silk";
  return (
    <div aria-hidden className={compact ? s.silkCompact : s.silk}>
      {!compact && (
        <>
          <div className={s.glowA} />
          <div className={s.glowB} />
          <svg
            className={s.ribbonUpper}
            viewBox="0 0 1600 900"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient
                id={`${id}-upper`}
                x1="0"
                y1="0"
                x2="1600"
                y2="0"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0" stopColor="#d9a9b6" stopOpacity="0" />
                <stop offset="0.35" stopColor="#cfc6cb" />
                <stop offset="0.7" stopColor="#d9a9b6" />
                <stop offset="1" stopColor="#d9a9b6" stopOpacity="0" />
              </linearGradient>
            </defs>
            <g fill="none" stroke={`url(#${id}-upper)`} strokeWidth="1">
              {UPPER.map((l) => (
                <path key={l.d} d={l.d} strokeOpacity={l.opacity} />
              ))}
            </g>
          </svg>
        </>
      )}
      <svg
        className={s.ribbonMain}
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient
            id={`${id}-main`}
            x1="0"
            y1="0"
            x2="1600"
            y2="0"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="#e2a8b8" stopOpacity="0" />
            <stop offset="0.18" stopColor="#e2a8b8" />
            <stop offset="0.45" stopColor="#f6f0f2" />
            <stop offset="0.62" stopColor="#c98a9c" />
            <stop offset="0.85" stopColor="#efe6ea" />
            <stop offset="1" stopColor="#e2a8b8" stopOpacity="0" />
          </linearGradient>
          <filter
            id={`${id}-soft`}
            x="-10%"
            y="-30%"
            width="120%"
            height="160%"
          >
            <feGaussianBlur stdDeviation="28" />
          </filter>
        </defs>
        {/* Мягкое свечение ткани под нитями: размыто один раз при растеризации,
            дальше слой только сдвигается */}
        {!compact && (
          <g
            fill="none"
            stroke={`url(#${id}-main)`}
            filter={`url(#${id}-soft)`}
          >
            <path d={MAIN[12].d} strokeWidth="70" strokeOpacity="0.16" />
            <path d={MAIN[34].d} strokeWidth="50" strokeOpacity="0.1" />
          </g>
        )}
        <g fill="none" stroke={`url(#${id}-main)`} strokeWidth="1.15">
          {MAIN.map((l) => (
            <path key={l.d} d={l.d} strokeOpacity={l.opacity} />
          ))}
        </g>
      </svg>
      {!compact && <div className={s.vignette} />}
    </div>
  );
}
