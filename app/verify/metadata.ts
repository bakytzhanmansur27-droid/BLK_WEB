import type { Metadata } from "next";

/** Страница проверки не индексируется (и X-Robots-Tag из proxy.ts). */
export const verifyMetadata: Metadata = {
  title: "Проверка справки",
  description: "Проверка подлинности справки, выданной в Blvck.App",
  robots: { index: false, follow: false },
};
