import type { Metadata } from "next";
import { CONTACTS } from "@/lib/contacts";
import { APP_ICONS } from "@/lib/pwa";
import { SITE_URL } from "@/lib/supabase/env";
import {
  LANDING_HREF,
  LANDING_INSTAGRAM_URL,
  LANDING_LANGS,
  OG_LOCALE,
  type LandingLang,
} from "./config";
import { landingTr } from "./text";

/**
 * Метаданные лендинга: индексируется (кабинеты — noindex, корневой layout),
 * canonical и hreflang, Open Graph. Картинка OG — файлы opengraph-image.png
 * рядом со страницами (node scripts/og-image.mjs).
 */
export function landingMetadata(lang: LandingLang): Metadata {
  const tr = landingTr(lang);
  const title = tr("landing.meta.title");
  const description = tr("landing.meta.description");
  return {
    title: { absolute: title },
    description,
    robots: { index: true, follow: true },
    alternates: {
      canonical: LANDING_HREF[lang],
      languages: {
        ...LANDING_HREF,
        "x-default": LANDING_HREF.ru,
      },
    },
    openGraph: {
      type: "website",
      siteName: "Blvck.App",
      title,
      description,
      url: LANDING_HREF[lang],
      locale: OG_LOCALE[lang],
      alternateLocale: LANDING_LANGS.filter((l) => l !== lang).map(
        (l) => OG_LOCALE[l],
      ),
    },
    twitter: { card: "summary_large_image", title, description },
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
  const tr = landingTr(lang);
  const url = `${SITE_URL}${LANDING_HREF[lang]}`;
  const organization = `${SITE_URL}/#organization`;
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organization,
        name: "Blvck.App",
        url: SITE_URL,
        logo: `${SITE_URL}${APP_ICONS.any512}`,
        description: tr("landing.meta.org_description"),
        email: CONTACTS.email,
        founder: { "@type": "Person", name: tr("landing.founder.name") },
        sameAs: [
          CONTACTS.telegram.href,
          ...(LANDING_INSTAGRAM_URL ? [LANDING_INSTAGRAM_URL] : []),
        ],
      },
      {
        "@type": "SoftwareApplication",
        name: "Blvck.App",
        applicationCategory: "EducationalApplication",
        operatingSystem: "Web, iOS, Android",
        description: tr("landing.meta.description"),
        url,
        inLanguage: lang,
        publisher: { "@id": organization },
      },
    ],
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
