import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, type Locale, readLocale } from "./config";

const storage = new AsyncLocalStorage<Locale>();
globalThis.__blkRequestLocale = () => storage.getStore();

/** Язык запроса — из куки. */
export async function requestLocale(): Promise<Locale> {
  return readLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

/**
 * Обработчик запроса: tr() дальше отвечает на языке пользователя. Глобальная
 * переменная здесь не подошла бы: параллельные запросы её перезаписывают.
 */
export async function enterRequestLocale() {
  storage.enterWith(await requestLocale());
}
