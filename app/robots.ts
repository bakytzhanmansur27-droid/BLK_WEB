import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/supabase/env";

/**
 * Обходить можно всё, кроме API: кабинеты без входа уводят на /login, а
 * у всех страниц, кроме лендинга, — noindex (X-Robots-Tag в proxy.ts и
 * meta robots корневого layout). Disallow на кабинеты помешал бы роботу
 * увидеть этот noindex.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
