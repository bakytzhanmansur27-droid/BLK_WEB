import { Geologica } from "next/font/google";

/**
 * Заголовки лендинга — Geologica 700 (широкий гротеск с полным казахским
 * набором: ә ғ қ ң ө ұ ү һ і; у Unbounded, Manrope и JetBrains Mono этих букв
 * нет). Один статический вес, latin + cyrillic; казахские буквы — отдельный
 * cyrillic-ext в app/kk/page.tsx. Подписи — Geist Mono корневого layout.
 *
 * Без предзагрузки: с ней три файла на медленном 4G отнимали канал у CSS, и
 * первый кадр (он же LCP) приходил на ~0,7 с позже (docs/perf/lighthouse-
 * landing-motion-*.json). Первый кадр рисуется запасным шрифтом с метриками
 * под Geologica (next/font), потом подменяется без сдвига вёрстки.
 */
export const landingDisplay = Geologica({
  variable: "--font-landing-display",
  subsets: ["latin", "cyrillic"],
  weight: "700",
  display: "swap",
  preload: false,
});
