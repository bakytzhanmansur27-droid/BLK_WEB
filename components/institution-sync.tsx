"use client";

import { useEffect } from "react";
import {
  ACCENT_STORAGE_KEY,
  ACCENTS,
  setActiveInstitution,
  type AccentId,
} from "@/lib/data";
import { useDataStatus, useDatabase } from "@/lib/data/provider";

export function applyAccent(id: AccentId) {
  const a = ACCENTS[id] ?? ACCENTS.rose;
  const style = document.documentElement.style;
  style.setProperty("--color-blk-accent", a.accent);
  style.setProperty("--blk-accent-hover", a.hover);
  style.setProperty("--blk-accent-deep", a.deep);
}

/**
 * Настройки учреждения из снимка базы → активные (slots(), letter(),
 * finalScore() читают их). Рендерится в DataProvider раньше остального
 * дерева, поэтому дети уже видят новые значения. Плюс акцентный цвет.
 */
export function InstitutionSync() {
  const db = useDatabase();
  const status = useDataStatus();
  // Идемпотентно и до рендера детей — см. lib/data/institution.ts
  setActiveInstitution(db.institution);

  const ready = status.state === "ready";
  const accent = db.institution.accent;
  useEffect(() => {
    // Пока данные не загружены — оставляем акцент из кеша
    if (!ready) return;
    applyAccent(accent);
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch {
      // Хранилище недоступно — акцент применится после загрузки данных
    }
  }, [ready, accent]);

  return null;
}
