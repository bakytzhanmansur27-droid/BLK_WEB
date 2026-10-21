import type { MetadataRoute } from "next";
import { LANDING_HREF } from "@/components/landing/content";
import { SITE_URL } from "@/lib/supabase/env";

/** Публичные страницы — только лендинг на двух языках (hreflang). */
export default function sitemap(): MetadataRoute.Sitemap {
  const languages = {
    ru: `${SITE_URL}${LANDING_HREF.ru}`,
    kk: `${SITE_URL}${LANDING_HREF.kk}`,
  };
  return (["ru", "kk"] as const).map((lang) => ({
    url: languages[lang],
    changeFrequency: "monthly",
    priority: lang === "ru" ? 1 : 0.9,
    alternates: { languages },
  }));
}
