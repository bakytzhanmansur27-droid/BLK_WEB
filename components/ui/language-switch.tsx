"use client";

import { useState } from "react";
import { type Locale, LOCALE_NAMES, LOCALES, locale, tr } from "@/lib/i18n";
import { saveLocale } from "@/lib/i18n/client";

const SYSTEM_FONT = { fontFamily: "system-ui, sans-serif" };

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
      role="group"
      aria-label={tr("common.language.title")}
      className={`flex flex-wrap items-center justify-center gap-1 ${className}`}
    >
      {LOCALES.map((id: Locale) => (
        <button
          key={id}
          type="button"
          lang={id}
          aria-pressed={id === current}
          // «Қ» — в подмножестве cyrillic-ext: на другом языке не грузим ради
          // одной подписи лишний файл шрифта и не сдвигаем экран при подмене
          style={id === "kk" && current !== "kk" ? SYSTEM_FONT : undefined}
          onClick={() => id !== current && void saveLocale(id)}
          className={`rounded-lg px-2.5 py-1 text-xs transition-colors ${
            id === current
              ? "bg-(--blk-surface-2) text-blk-text"
              : "text-blk-muted hover:text-blk-text"
          }`}
        >
          {LOCALE_NAMES[id]}
        </button>
      ))}
    </div>
  );
}
