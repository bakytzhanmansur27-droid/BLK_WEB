"use client";

import { useState } from "react";
import { type Locale, LOCALE_NAMES, LOCALES, locale, tr } from "@/lib/i18n";
import { saveLocale } from "@/lib/i18n/client";

/** Список языков для настроек: Русский / Қазақша / English. */
export function LanguageList() {
  const current = locale();
  const [saving, setSaving] = useState(false);
  return (
    <div role="radiogroup" aria-label={tr("common.language.title")}>
      {LOCALES.map((id: Locale, i) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === current}
          disabled={saving}
          onClick={() => {
            if (id === current) return;
            setSaving(true);
            void saveLocale(id);
          }}
          className={`flex w-full items-center justify-between px-4 py-3 text-sm disabled:opacity-60 ${
            i > 0 ? "border-t border-blk-border" : ""
          }`}
        >
          <span lang={id}>{LOCALE_NAMES[id]}</span>
          {id === current && (
            <span className="text-sm text-blk-accent">
              {tr("common.language.selected")}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Строка языков: экран входа, настройки на широком экране. */
export function LanguageRow({ className = "" }: { className?: string }) {
  const current = locale();
  return (
    <div
      role="radiogroup"
      aria-label={tr("common.language.title")}
      className={`flex flex-wrap items-center justify-center gap-1 ${className}`}
    >
      {LOCALES.map((id: Locale) => (
        <button
          key={id}
          type="button"
          role="radio"
          lang={id}
          aria-checked={id === current}
          onClick={() => id !== current && void saveLocale(id)}
          className={`rounded-lg px-2.5 py-1 text-xs transition-colors ${
            id === current
              ? "bg-[#1f1f24] text-blk-text"
              : "text-blk-muted hover:text-blk-text"
          }`}
        >
          {LOCALE_NAMES[id]}
        </button>
      ))}
    </div>
  );
}
