import { headers } from "next/headers";
import { Landing } from "@/components/landing/landing";
import { LandingJsonLd, landingMetadata } from "@/components/landing/seo";
import { NONCE_HEADER } from "@/lib/security/csp";

/** Лендинг (ru). Вошедшего proxy уводит в его кабинет до рендера. */
export const metadata = landingMetadata("ru");

export default async function HomePage() {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <>
      <LandingJsonLd lang="ru" nonce={nonce} />
      <Landing lang="ru" />
    </>
  );
}
