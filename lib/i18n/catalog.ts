/**
 * Все словари на сервере. В браузер этот модуль не попадает: tr() подключает
 * его только под typeof window === "undefined", а браузер получает один
 * скрипт нужного языка и набора (app/i18n/[file]/route.ts).
 */
import { createHash } from "node:crypto";
import enAdmin from "./messages/en/admin.json";
import enAuth from "./messages/en/auth.json";
import enCommon from "./messages/en/common.json";
import enEmails from "./messages/en/emails.json";
import enErrors from "./messages/en/errors.json";
import enExport from "./messages/en/export.json";
import enLanding from "./messages/en/landing.json";
import enStudent from "./messages/en/student.json";
import enTeacher from "./messages/en/teacher.json";
import kkAdmin from "./messages/kk/admin.json";
import kkAuth from "./messages/kk/auth.json";
import kkCommon from "./messages/kk/common.json";
import kkEmails from "./messages/kk/emails.json";
import kkErrors from "./messages/kk/errors.json";
import kkExport from "./messages/kk/export.json";
import kkLanding from "./messages/kk/landing.json";
import kkStudent from "./messages/kk/student.json";
import kkTeacher from "./messages/kk/teacher.json";
import ruAdmin from "./messages/ru/admin.json";
import ruAuth from "./messages/ru/auth.json";
import ruCommon from "./messages/ru/common.json";
import ruEmails from "./messages/ru/emails.json";
import ruErrors from "./messages/ru/errors.json";
import ruExport from "./messages/ru/export.json";
import ruLanding from "./messages/ru/landing.json";
import ruStudent from "./messages/ru/student.json";
import ruTeacher from "./messages/ru/teacher.json";
import {
  type Bundle,
  BUNDLES,
  DEFAULT_LOCALE,
  type Locale,
  LOCALES,
  LOGIN_KEYS,
  type Section,
  textHash,
} from "./config";

type Dictionary = Record<string, string>;

/** Ключи в файлах — без раздела: «login.title» в auth.json = auth.login.title. */
const DICTIONARIES: Record<Locale, Record<Section, Dictionary>> = {
  ru: {
    common: ruCommon,
    auth: ruAuth,
    errors: ruErrors,
    student: ruStudent,
    teacher: ruTeacher,
    admin: ruAdmin,
    export: ruExport,
    emails: ruEmails,
    landing: ruLanding,
  },
  kk: {
    common: kkCommon,
    auth: kkAuth,
    errors: kkErrors,
    student: kkStudent,
    teacher: kkTeacher,
    admin: kkAdmin,
    export: kkExport,
    emails: kkEmails,
    landing: kkLanding,
  },
  en: {
    common: enCommon,
    auth: enAuth,
    errors: enErrors,
    student: enStudent,
    teacher: enTeacher,
    admin: enAdmin,
    export: enExport,
    emails: enEmails,
    landing: enLanding,
  },
};

/** Перевод поверх русского: нет ключа или он пустой — русский текст. */
export function withFallback(ru: Dictionary, own: Dictionary): Dictionary {
  return Object.fromEntries(
    Object.entries(ru).map(([key, text]) => [key, own[key] || text]),
  );
}

/** Значение перевода, а если его нет или оно пустое — русское. */
export function serverMessage(locale: Locale, key: string): string | undefined {
  const dot = key.indexOf(".");
  const section = key.slice(0, dot) as Section;
  const rest = key.slice(dot + 1);
  return (
    DICTIONARIES[locale][section]?.[rest] ||
    DICTIONARIES[DEFAULT_LOCALE][section]?.[rest]
  );
}

/** Плоский словарь набора: перевод поверх русского, ключи — полные. */
export function bundleMessages(locale: Locale, bundle: Bundle): Dictionary {
  const messages: Dictionary = {};
  for (const section of BUNDLES[bundle]) {
    const merged = withFallback(
      DICTIONARIES[DEFAULT_LOCALE][section],
      DICTIONARIES[locale][section],
    );
    for (const [key, text] of Object.entries(merged))
      if (
        bundle !== "login" ||
        LOGIN_KEYS.some((p) => `${section}.${key}`.startsWith(p))
      )
        messages[`${section}.${key}`] = text;
  }
  return messages;
}

/** Имя файла включает хэш: у новой версии словаря — новый адрес. */
const FILE_NAMES = new Map<string, string>();
function dictionaryFile(locale: Locale, bundle: Bundle) {
  const id = `${locale}-${bundle}`;
  let name = FILE_NAMES.get(id);
  if (!name) {
    const hash = createHash("sha256")
      .update(JSON.stringify(bundleMessages(locale, bundle)))
      .digest("hex")
      .slice(0, 12);
    name = `${id}.${hash}.js`;
    FILE_NAMES.set(id, name);
  }
  return name;
}

export const dictionaryUrl = (locale: Locale, bundle: Bundle) =>
  `/i18n/${dictionaryFile(locale, bundle)}`;

/** Все файлы словарей: статическая генерация маршрута. */
export const dictionaryFiles = () =>
  LOCALES.flatMap((locale) =>
    (Object.keys(BUNDLES) as Bundle[]).map((bundle) => ({
      file: dictionaryFile(locale, bundle),
    })),
  );

/** Текст скрипта: дополняет то, что уже загружено на странице. */
export function dictionaryScript(file: string): string | null {
  for (const locale of LOCALES)
    for (const bundle of Object.keys(BUNDLES) as Bundle[])
      if (dictionaryFile(locale, bundle) === file) {
        const urls = Object.fromEntries(
          (Object.keys(BUNDLES) as Bundle[]).map((b) => [
            b,
            dictionaryUrl(locale, b),
          ]),
        );
        const data = JSON.stringify({
          locale,
          bundles: [bundle],
          urls,
          messages: Object.fromEntries(
            Object.entries(bundleMessages(locale, bundle)).map(([k, v]) => [
              textHash(k),
              v,
            ]),
          ),
        });
        return `(function(d){var s=self.__blkI18n;if(s){Object.assign(s.messages,d.messages);s.bundles.push(d.bundles[0])}else self.__blkI18n=d})(${data});`;
      }
  return null;
}
