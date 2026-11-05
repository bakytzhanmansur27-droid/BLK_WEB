"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { selectClass } from "@/components/ui/modal";
import {
  institutionLocale,
  saveInstitutionLocale,
} from "@/lib/data/institution-locale";
import { useDataApi } from "@/lib/data/provider";
import {
  DEFAULT_LOCALE,
  type Locale,
  LOCALE_NAMES,
  LOCALES,
  tr,
} from "@/lib/i18n";

/** Язык писем-приглашений: письмо уходит до того, как человек выбрал язык. */
export function InviteLocaleSection() {
  const api = useDataApi();
  const remote = api.source !== "local";
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    if (remote) void institutionLocale().then(setLocale);
  }, [remote]);

  async function change(next: Locale) {
    const previous = locale;
    setLocale(next);
    try {
      await saveInstitutionLocale(next);
      toast.success(tr("admin.invite_locale.saved"));
    } catch (e) {
      setLocale(previous);
      toast.error(tr("admin.invite_locale.not_saved"), {
        description: (e as Error).message,
      });
    }
  }

  if (!remote) return null;
  return (
    <label className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span>
        {tr("admin.invite_locale.title")}
        <span className="block text-xs text-blk-muted">
          {tr("admin.invite_locale.hint")}
        </span>
      </span>
      <select
        value={locale}
        onChange={(e) => void change(e.target.value as Locale)}
        className={selectClass}
      >
        {LOCALES.map((id) => (
          <option key={id} value={id}>
            {LOCALE_NAMES[id]}
          </option>
        ))}
      </select>
    </label>
  );
}
