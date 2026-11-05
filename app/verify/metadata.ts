import type { Metadata } from "next";
import { pageMetadata } from "@/lib/i18n/metadata";

/** Страница проверки не индексируется (и X-Robots-Tag из proxy.ts). */
export const verifyMetadata = (): Promise<Metadata> =>
  pageMetadata("common.titles.proverka_spravki", {
    description: "Blvck.App",
    robots: { index: false, follow: false },
  });
