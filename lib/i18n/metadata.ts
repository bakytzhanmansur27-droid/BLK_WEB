import "server-only";

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { serverMessage } from "./catalog";
import { LOCALE_COOKIE, readLocale } from "./config";

/** Заголовок вкладки на языке пользователя: generateMetadata страницы. */
export async function pageMetadata(
  key: string,
  extra: Metadata = {},
): Promise<Metadata> {
  const locale = readLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { ...extra, title: serverMessage(locale, key) };
}
