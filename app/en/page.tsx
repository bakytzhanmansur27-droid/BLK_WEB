import { headers } from "next/headers";
import { Landing } from "@/components/landing/landing";
import { LandingJsonLd, landingMetadata } from "@/components/landing/seo";
import { NONCE_HEADER } from "@/lib/security/csp";

/** Лендинг (en). Вошедшего proxy уводит в его кабинет до рендера. */
export const metadata = landingMetadata("en");

export default async function EnglishHomePage() {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <>
      <LandingJsonLd lang="en" nonce={nonce} />
      <Landing lang="en" />
    </>
  );
}
