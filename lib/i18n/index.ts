/**
 * Переводы: tr() — обычная функция, а не хук, поэтому работает и в
 * компонентах, и в проверках lib/data, и в тостах, и в выгрузках Excel.
 * Смена языка перезагружает страницу, подписка на язык не нужна.
 *
 * tr() нельзя вызывать при загрузке модуля: на сервере значение застынет на
 * языке первого запроса. Таблицы текстов — lazyMap() / lazyList(), это
 * проверяет npm run check:i18n. Подробно — docs/i18n.md.
 */
import {
  type Bundle,
  DEFAULT_LOCALE,
  dictionaryPath,
  INTL_LOCALE,
  type Locale,
  textHash,
} from "./config";

export * from "./config";

export type Params = Record<
  string,
  string | number | boolean | null | undefined
>;

/** Что кладёт скрипт словаря (app/i18n/[file]/route.ts). */
export type ClientDictionary = {
  locale: Locale;
  /** Версия словарей сборки (catalogVersion): её сверяет I18nGuard */
  version: string;
  bundles: Bundle[];
  /** Пришёл словарь другой версии: страницу нужно перезагрузить */
  mixed?: boolean;
  /** Ключ — textHash(полный ключ): имена ключей занимали половину словаря */
  messages: Record<string, string>;
};

declare global {
  interface Window {
    __blkI18n?: ClientDictionary;
  }
  // Сервер: язык запроса (lib/i18n/server.ts) и язык рендера страницы
  var __blkRequestLocale: (() => Locale | undefined) | undefined;
  var __blkRenderLocale: Locale | undefined;
}

/** Язык текущего запроса (сервер) или страницы (браузер). */
export function locale(): Locale {
  if (typeof window !== "undefined")
    return window.__blkI18n?.locale ?? DEFAULT_LOCALE;
  return (
    globalThis.__blkRequestLocale?.() ??
    globalThis.__blkRenderLocale ??
    DEFAULT_LOCALE
  );
}

/** Локаль Intl: toLocaleString(intlLocale(), …). */
export const intlLocale = () => INTL_LOCALE[locale()];

function lookup(key: string): string | undefined {
  if (typeof window !== "undefined")
    return window.__blkI18n?.messages[textHash(key)];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { serverMessage } = require("./catalog") as typeof import("./catalog");
  return serverMessage(locale(), key);
}

/** Перевод по ключу без запасного значения: для необязательных текстов. */
export const translation = (key: string) => lookup(key);

/**
 * Ключа нет в словаре. Ключ, которого нет даже в русском словаре, ловит
 * npm run check:i18n; в браузере так бывает, когда словарь страницы не от
 * этого кода или набор ещё не догружен. В разработке виден сам ключ, в
 * продакшене — пусто и одно событие на ключ в Sentry (только имя ключа).
 */
const reported = new Set<string>();
function missing(key: string) {
  if (process.env.NODE_ENV !== "production") return key;
  if (typeof window !== "undefined" && !reported.has(key)) {
    reported.add(key);
    const sentry = (
      window as Window & { __blkSentry?: { report(e: unknown): void } }
    ).__blkSentry;
    sentry?.report(new Error(`i18n: нет ключа ${key} в словаре страницы`));
  }
  return "";
}

/** Текст по ключу с подстановкой {параметров} и {n, plural, …}. */
export function tr(key: string, params?: Params): string {
  const text = lookup(key) ?? missing(key);
  return params ? format(text, params, locale()) : text;
}

/**
 * Форма слова у числа. Формы — как в русском (1 / 2 / 5): в английском
 * остаются «один» и «много», в казахском слово после числа не меняется.
 */
export function pluralForm(n: number, one: string, few: string, many: string) {
  if (locale() === "en") return Math.abs(n) === 1 ? one : many;
  if (locale() === "kk") return one;
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  return last >= 2 && last <= 4 ? few : many;
}

/** Конец {…}, начатой в позиции open. */
function closing(text: string, open: number) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** Варианты plural: { one: "…", other: "…" }. */
function pluralOptions(body: string) {
  const options: Record<string, string> = {};
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf("{", i);
    if (open < 0) break;
    const end = closing(body, open);
    if (end < 0) break;
    options[body.slice(i, open).trim()] = body.slice(open + 1, end);
    i = end + 1;
  }
  return options;
}

const PLURAL_RULE = /^\s*(\w+)\s*,\s*plural\s*,/;

/**
 * Подстановка. {имя} без значения в params остаётся как есть: в текстах
 * бывают свои фигурные скобки (поля шаблона справки).
 */
export function format(text: string, params: Params, lang: Locale): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open < 0) break;
    const end = closing(text, open);
    if (end < 0) break;
    out += text.slice(i, open);
    const inner = text.slice(open + 1, end);
    const rule = PLURAL_RULE.exec(inner);
    if (rule && rule[1] in params) {
      const n = Number(params[rule[1]]);
      const options = pluralOptions(inner.slice(rule[0].length));
      const form = new Intl.PluralRules(INTL_LOCALE[lang]).select(n);
      const body = options[`=${n}`] ?? options[form] ?? options.other ?? "";
      out += format(body.replaceAll("#", String(n)), params, lang);
    } else if (inner in params) {
      const value = params[inner];
      out += typeof value === "boolean" ? "" : (value ?? "");
    } else {
      out += text.slice(open, end + 1);
    }
    i = end + 1;
  }
  return out + text.slice(i);
}

/**
 * От чего зависят тексты таблицы: язык, а в браузере ещё число загруженных
 * наборов словаря. Таблица, собранная до догрузки набора, иначе так и
 * осталась бы с пустыми строками до перезагрузки страницы.
 */
const dictionaryState = () =>
  typeof window === "undefined"
    ? locale()
    : `${locale()}:${window.__blkI18n?.bundles.length ?? 0}`;

/** Прокси таблицы текстов: содержимое собирается заново при смене словаря. */
function lazyTable<T extends object>(target: T, make: () => T): T {
  let cached: T | undefined;
  let state: string | undefined;
  const current = () => {
    const now = dictionaryState();
    if (!cached || state !== now) {
      cached = make();
      state = now;
    }
    return cached;
  };
  return new Proxy(target, {
    get: (_, key) => Reflect.get(current(), key),
    has: (_, key) => Reflect.has(current(), key),
    ownKeys: () => Reflect.ownKeys(current()),
    getOwnPropertyDescriptor: (_, key) => {
      const found = Reflect.getOwnPropertyDescriptor(current(), key);
      if (found && !Array.isArray(target)) found.configurable = true;
      return found;
    },
  });
}

/** Таблица текстов на уровне модуля: const LABEL = lazyMap(() => ({ … })). */
export const lazyMap = <T extends object>(make: () => T): T =>
  lazyTable({} as T, make);

/** Список на уровне модуля: const TABS = lazyList(() => [ … ]). */
export const lazyList = <T extends readonly unknown[]>(make: () => T): T =>
  lazyTable([] as unknown as T, make);

/** Загружен ли в браузере словарь нужного набора. */
export const bundleLoaded = (bundle: Bundle) =>
  typeof window === "undefined" ||
  (window.__blkI18n?.bundles.includes(bundle) ?? false);

/**
 * Догрузить словарь перед переходом в кабинет без перезагрузки страницы
 * (после входа). Сбой не мешает: RoleGate перезагрузит страницу.
 */
export function loadBundle(bundle: Bundle): Promise<void> {
  const page = window.__blkI18n;
  if (bundleLoaded(bundle) || !page) return Promise.resolve();
  // Адрес — той же версии, что словарь страницы (не из старого скрипта):
  // набор другой версии с ним не смешивается (dictionaryScript)
  const url = dictionaryPath(page.locale, bundle, page.version);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = script.onerror = () => resolve();
    document.head.append(script);
  });
}

/**
 * Словарь страницы — не от этого кода: другая версия словарей сборки
 * (вкладка открыта до обновления, ответ из кеша) или в неё пришёл набор
 * другой версии. Тогда новые тексты были бы пустыми — страницу нужно
 * перезагрузить. Вне сборки Next (version пуста) и без словаря — false.
 */
export function dictionaryOutdated(
  page: Pick<ClientDictionary, "version" | "mixed"> | undefined,
  expected: string,
): boolean {
  if (!page || !expected) return false;
  return page.version !== expected || page.mixed === true;
}
