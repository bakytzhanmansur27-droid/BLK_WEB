import { format, type Locale, type Params } from "@/lib/i18n";
import { serverMessage } from "@/lib/i18n/catalog";

/**
 * Текст лендинга на языке его адреса. Лендинг рендерится на сервере и словаря
 * в браузер не получает, поэтому переводит сам: язык берётся из адреса, а не
 * из куки. Клиентские компоненты получают готовые строки в props.
 *
 * В компонентах функция называется tr: так её ключи проверяет check:i18n.
 */
export type LandingTr = (key: string, params?: Params) => string;

export const landingTr =
  (lang: Locale): LandingTr =>
  (key, params) => {
    const text = serverMessage(lang, key) ?? key;
    return params ? format(text, params, lang) : text;
  };
