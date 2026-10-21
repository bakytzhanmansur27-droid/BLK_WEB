import type { Metadata } from "next";
import { SITE_URL } from "@/lib/supabase/env";
import { LANDING, LANDING_HREF, type LandingLang } from "./content";

/**
 * Метаданные лендинга: индексируется (кабинеты — noindex, корневой layout),
 * canonical и hreflang ru/kk, Open Graph. Картинка OG — файлы
 * app/opengraph-image.png и app/kk/opengraph-image.png
 * (node scripts/og-image.mjs).
 */
export function landingMetadata(lang: LandingLang): Metadata {
  const t = LANDING[lang].meta;
  return {
    title: { absolute: t.title },
    description: t.description,
    robots: { index: true, follow: true },
    alternates: {
      canonical: LANDING_HREF[lang],
      languages: {
        ru: LANDING_HREF.ru,
        kk: LANDING_HREF.kk,
        "x-default": LANDING_HREF.ru,
      },
    },
    openGraph: {
      type: "website",
      siteName: "Blvck.App",
      title: t.title,
      description: t.description,
      url: LANDING_HREF[lang],
      locale: t.locale,
      alternateLocale: lang === "ru" ? ["kk_KZ"] : ["ru_RU"],
    },
    twitter: {
      card: "summary_large_image",
      title: t.title,
      description: t.description,
    },
  };
}

/** Структурированные данные (schema.org) — данные, не скрипт: nonce ради CSP-проверок. */
export function LandingJsonLd({
  lang,
  nonce,
}: {
  lang: LandingLang;
  nonce?: string;
}) {
  const t = LANDING[lang].meta;
  const data = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Blvck.App",
    applicationCategory: "EducationalApplication",
    operatingSystem: "Web, iOS, Android",
    description: t.description,
    url: `${SITE_URL}${LANDING_HREF[lang]}`,
    inLanguage: lang,
  };
  return (
    <script
      type="application/ld+json"
      nonce={nonce}
      // JSON.stringify не экранирует «<» — закрываем «</script>» вручную
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
