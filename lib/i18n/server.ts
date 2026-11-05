import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { LOCALE_COOKIE, type Locale, readLocale } from "./config";

const storage = new AsyncLocalStorage<Locale>();
globalThis.__blkRequestLocale = () => storage.getStore();

/** Язык запроса — из куки. */
export function requestLocale(request: Request): Locale {
  const cookies = request.headers.get("cookie") ?? "";
  const found = cookies
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${LOCALE_COOKIE}=`));
  return readLocale(found?.slice(LOCALE_COOKIE.length + 1));
}

/**
 * Первая строка обработчика: дальше tr() отвечает на языке пользователя.
 * Синхронно: после await контекст не дошёл бы до вызывающей функции.
 * Глобальная переменная не подошла бы — параллельные запросы её перезапишут.
 */
export function enterRequestLocale(request: Request) {
  storage.enterWith(requestLocale(request));
}
