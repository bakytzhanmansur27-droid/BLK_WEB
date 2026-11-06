"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AccentOptions } from "@/components/ui/accent-options";
import { DataError, type AccentId } from "@/lib/data";
import {
  setPersonalAccent,
  usePersonalAccent,
} from "@/lib/data/personal-accent";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";

/**
 * Личный акцент: применяется сразу (InstitutionSync), сохраняется в профиле.
 * Не сохранилось — возвращается прежний. Заголовок — у карточки настроек.
 */
export function AccentPicker() {
  const api = useDataApi();
  const personal = usePersonalAccent();
  const institution = useDatabase().institution.accent;
  const [saving, setSaving] = useState(false);

  async function choose(next: AccentId | null) {
    if (saving || next === personal) return;
    const before = personal;
    setPersonalAccent(next);
    setSaving(true);
    try {
      await api.setMyAccent(next);
    } catch (e) {
      setPersonalAccent(before);
      toast.error(
        e instanceof DataError
          ? e.message
          : tr("common.accent_picker.ne_sohranilos"),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <AccentOptions
      label={tr("common.accent_picker.title")}
      value={personal}
      onChange={(id) => void choose(id)}
      inherit={{
        label: tr("common.accent_picker.as_institution"),
        accent: institution,
      }}
    />
  );
}
