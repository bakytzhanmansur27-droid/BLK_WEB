"use client";

import type { ReactNode } from "react";
import type { Locale } from "@/lib/i18n";

/**
 * Язык серверного рендера клиентских компонентов (в браузере язык задаёт
 * скрипт словаря). Редкая гонка запросов на границе Suspense даёт только
 * перерисовку на клиенте.
 */
export function I18nScope({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  if (typeof window === "undefined") globalThis.__blkRenderLocale = locale;
  return children;
}
