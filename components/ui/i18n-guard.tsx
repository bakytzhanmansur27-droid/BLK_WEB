"use client";

import { useEffect } from "react";
import { dictionaryOutdated, I18N_VERSION } from "@/lib/i18n";
import { reportError } from "@/lib/sentry/bridge";

/** Отметка «уже перезагружали ради этой версии»: без петли перезагрузок. */
const RELOAD_KEY = "blk-i18n-reload";

/**
 * Словарь страницы должен быть от того же кода, что и сама страница: иначе
 * новые тексты (ключи, которых в старом словаре нет) рисуются пустыми —
 * заголовок без названия, кнопка без надписи. Так бывает со вкладкой,
 * открытой до обновления, или словарём из кеша. Такую страницу
 * перезагружаем один раз на версию; не помогло — только событие в Sentry.
 */
export function I18nGuard() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    const page = window.__blkI18n;
    if (!dictionaryOutdated(page, I18N_VERSION)) return;
    let reloaded: string | null = null;
    try {
      reloaded = sessionStorage.getItem(RELOAD_KEY);
      sessionStorage.setItem(RELOAD_KEY, I18N_VERSION);
    } catch {
      // Нет хранилища — одну перезагрузку всё равно делаем
    }
    if (reloaded === I18N_VERSION) {
      reportError(
        new Error(
          `i18n: словарь ${page?.version ?? "-"} не совпал с кодом ${I18N_VERSION} после перезагрузки`,
        ),
      );
      return;
    }
    window.location.reload();
  }, []);
  return null;
}
