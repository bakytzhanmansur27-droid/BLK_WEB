import { Montserrat } from "next/font/google";
import { headers } from "next/headers";
import { Landing } from "@/components/landing/landing";
import { LandingJsonLd, landingMetadata } from "@/components/landing/seo";
import { NONCE_HEADER } from "@/lib/security/csp";

// cyrillic-ext — казахские буквы (ә, ғ, қ, ң, ө, ұ, ү, һ, і). Без
// предзагрузки: два файла (~46 КБ) отнимали канал у CSS на медленном 4G
// (Lighthouse mobile: LCP 3,3 → 2,7 с); до их
// загрузки — подогнанный по метрикам fallback (display: swap).
const cyrillic = Montserrat({
  variable: "--font-landing-cyrillic",
  subsets: ["cyrillic", "cyrillic-ext"],
  preload: false,
});

/** Лендинг (kk). Вошедшего proxy уводит в его кабинет до рендера. */
export const metadata = landingMetadata("kk");

export default async function KazakhHomePage() {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <>
      <LandingJsonLd lang="kk" nonce={nonce} />
      <Landing lang="kk" fontClass={cyrillic.variable} />
    </>
  );
}
