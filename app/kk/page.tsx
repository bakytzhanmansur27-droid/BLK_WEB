import { Geist } from "next/font/google";
import { headers } from "next/headers";
import { Landing } from "@/components/landing/landing";
import { LandingJsonLd, landingMetadata } from "@/components/landing/seo";
import { NONCE_HEADER } from "@/lib/security/csp";

// Казахские буквы (ә, ғ, қ, ң, ө, ұ, ү, һ, і): остальной текст — Geist из
// корневого layout. Без предзагрузки: файл не должен отнимать канал у CSS.
const kazakh = Geist({
  variable: "--font-landing-ext",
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
      <Landing lang="kk" fontClass={kazakh.variable} />
    </>
  );
}
