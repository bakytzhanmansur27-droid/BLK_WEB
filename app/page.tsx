import { Montserrat } from "next/font/google";
import { headers } from "next/headers";
import { Landing } from "@/components/landing/landing";
import { LandingJsonLd, landingMetadata } from "@/components/landing/seo";
import { NONCE_HEADER } from "@/lib/security/csp";

// Кириллица лендинга — без cyrillic-ext (он нужен только казахской версии).
// Без предзагрузки: на медленном 4G она отнимала канал у CSS (Lighthouse
// mobile: LCP 3,0 → 2,7 с); до загрузки — подогнанный fallback (swap).
const cyrillic = Montserrat({
  variable: "--font-landing-cyrillic",
  subsets: ["cyrillic"],
  preload: false,
});

/** Лендинг (ru). Вошедшего proxy уводит в его кабинет до рендера. */
export const metadata = landingMetadata("ru");

export default async function HomePage() {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <>
      <LandingJsonLd lang="ru" nonce={nonce} />
      <Landing lang="ru" fontClass={cyrillic.variable} />
    </>
  );
}
