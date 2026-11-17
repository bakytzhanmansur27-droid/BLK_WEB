import { Geologica } from "next/font/google";

/**
 * Заголовки лендинга — Geologica 700 (широкий гротеск с полным казахским
 * набором: ә ғ қ ң ө ұ ү һ і; у Unbounded, Manrope и JetBrains Mono этих букв
 * нет). Один статический вес, latin + cyrillic; казахские буквы — отдельный
 * cyrillic-ext в app/kk/page.tsx. Подписи — Geist Mono корневого layout.
 */
export const landingDisplay = Geologica({
  variable: "--font-landing-display",
  subsets: ["latin", "cyrillic"],
  weight: "700",
  display: "swap",
});
