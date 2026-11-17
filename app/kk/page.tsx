import { Geist, Geist_Mono, Geologica } from "next/font/google";
import { headers } from "next/headers";
import { Landing } from "@/components/landing/landing";
import { LandingJsonLd, landingMetadata } from "@/components/landing/seo";
import { NONCE_HEADER } from "@/lib/security/csp";

// Казахские буквы (ә, ғ, қ, ң, ө, ұ, ү, һ, і): остальной текст — шрифты
// корневого layout и лендинга. Без предзагрузки: файлы не должны отнимать
// канал у CSS.
const kazakh = Geist({
  variable: "--font-landing-ext",
  subsets: ["cyrillic-ext"],
  preload: false,
});

// Заголовки: казахские буквы Geologica (без предзагрузки, как и основной
// файл — components/landing/fonts.ts)
const kazakhDisplay = Geologica({
  variable: "--font-landing-display-ext",
  subsets: ["cyrillic-ext"],
  weight: "700",
  display: "swap",
  preload: false,
});

const kazakhMono = Geist_Mono({
  variable: "--font-landing-mono-ext",
  subsets: ["cyrillic-ext"],
  preload: false,
});

/** Лендинг (kk). Вошедшего proxy уводит в его кабинет до рендера. */
export const metadata = landingMetadata("kk");

export default async function KazakhHomePage() {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <>
      <LandingJsonLd lang="kk" nonce={nonce} />
      <Landing
        lang="kk"
        fontClass={`${kazakh.variable} ${kazakhDisplay.variable} ${kazakhMono.variable}`}
      />
    </>
  );
}
