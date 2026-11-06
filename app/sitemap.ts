import type { MetadataRoute } from "next";
import {
  LANDING_HREF,
  LANDING_LANGS,
} from "@/components/landing/config";
import { SITE_URL } from "@/lib/supabase/env";

/** Публичные страницы — только лендинг на трёх языках (hreflang). */
export default function sitemap(): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(
    LANDING_LANGS.map((lang) => [lang, `${SITE_URL}${LANDING_HREF[lang]}`]),
  );
  return LANDING_LANGS.map((lang) => ({
    url: languages[lang],
    changeFrequency: "monthly",
    priority: lang === "ru" ? 1 : 0.9,
    alternates: { languages },
  }));
}
