/**
 * Языки интерфейса. Без зависимостей: модуль читают proxy, сервер и браузер.
 * Как устроены переводы — docs/i18n.md.
 */
export const LOCALES = ["ru", "kk", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** Основной язык: источник истины и запасной вариант для всех ключей. */
export const DEFAULT_LOCALE: Locale = "ru";

/** Кука языка: работает до входа и на странице логина. */
export const LOCALE_COOKIE = "blk_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/**
 * Отметка «язык выбран на экране входа»: только такой выбор переносится в
 * профиль. Иначе кука прошлого пользователя устройства заменила бы язык
 * следующего. Живёт час, вход её снимает.
 */
export const LOCALE_PICK_COOKIE = "blk_locale_pick";

/** Названия языков — на самих языках, поэтому не в словаре. */
export const LOCALE_NAMES: Record<Locale, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
};

/** Локаль Intl для дат, чисел и валюты. */
export const INTL_LOCALE: Record<Locale, string> = {
  ru: "ru-RU",
  kk: "kk-KZ",
  en: "en-GB",
};

export const isLocale = (value: unknown): value is Locale =>
  typeof value === "string" && (LOCALES as readonly string[]).includes(value);

export const readLocale = (value: unknown): Locale =>
  isLocale(value) ? value : DEFAULT_LOCALE;

/** Разделы словаря: файл lib/i18n/messages/<язык>/<раздел>.json. */
export const SECTIONS = [
  "common",
  "auth",
  "errors",
  "student",
  "teacher",
  "admin",
  "export",
  "emails",
] as const;
export type Section = (typeof SECTIONS)[number];

/** Что уходит в браузер: только нужное роли. Письма — только на сервере. */
const BASE: Section[] = ["common", "auth", "errors"];
export const BUNDLES = {
  base: BASE,
  student: [...BASE, "student", "export"],
  teacher: [...BASE, "teacher", "export"],
  admin: [...BASE, "admin", "export"],
} as const satisfies Record<string, readonly Section[]>;
export type Bundle = keyof typeof BUNDLES;
