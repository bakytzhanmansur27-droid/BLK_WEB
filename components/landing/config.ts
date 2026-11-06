/**
 * Настройки лендинга без текстов: адреса языков, брендовый акцент, ролик.
 * Тексты — lib/i18n/messages/<язык>/landing.json, контакты — lib/contacts.ts.
 */
import type { AccentId } from "@/lib/data/institution";
import type { Locale } from "@/lib/i18n/config";

export type LandingLang = Locale;

export const LANDING_LANGS: LandingLang[] = ["ru", "kk", "en"];

export const LANDING_HREF: Record<LandingLang, string> = {
  ru: "/",
  kk: "/kk",
  en: "/en",
};

/** Подпись переключателя в шапке. */
export const LANG_LABEL: Record<LandingLang, string> = {
  ru: "RU",
  kk: "KZ",
  en: "EN",
};

export const OG_LOCALE: Record<LandingLang, string> = {
  ru: "ru_RU",
  kk: "kk_KZ",
  en: "en_US",
};

/** Акцент страницы: не зависит от личного акцента в браузере посетителя. */
export const LANDING_ACCENT: AccentId = "rose";

/**
 * Ролик о платформе на YouTube. null — блока на странице нет и пункта в
 * навигации тоже.
 */
export const LANDING_VIDEO_URL: string | null = null;

/**
 * Instagram бренда. null — ссылки нет ни в контактах, ни в JSON-LD.
 */
export const LANDING_INSTAGRAM_URL: string | null = null;

/** WhatsApp в блоке основателя и в контактах. Номер — lib/contacts.ts. */
export const LANDING_SHOW_WHATSAPP: boolean = false;
