"use client";

import { useEffect } from "react";
import {
  ACCENT_STORAGE_KEY,
  ACCENTS,
  resolveAccent,
  setActiveInstitution,
  type AccentId,
} from "@/lib/data";
import {
  setPersonalAccent,
  usePersonalAccent,
} from "@/lib/data/personal-accent";
import { useDataApi, useDataStatus, useDatabase } from "@/lib/data/provider";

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
 * дерева, поэтому дети уже видят новые значения. Плюс акцентный цвет:
 * resolveAccent() — личный, иначе учреждения. Выбор в настройках меняет
 * usePersonalAccent(), поэтому применяется без перезагрузки.
 */
export function InstitutionSync() {
  const api = useDataApi();
  const db = useDatabase();
  const status = useDataStatus();
  const personal = usePersonalAccent();
  // Идемпотентно и до рендера детей — см. lib/data/institution.ts
  setActiveInstitution(db.institution);

  const ready = status.state === "ready";
  const userId = status.state === "ready" ? status.user?.id : null;
  const accent = db.institution.accent;

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    api
      .getMyAccent()
      .then((id) => {
        if (alive) setPersonalAccent(id);
      })
      // Нет сети — остаётся акцент из кеша
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, userId]);

  useEffect(() => {
    // Пока данные не загружены — оставляем акцент из кеша
    if (!ready) return;
    applyAccent(resolveAccent(personal, accent));
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch {
      // Хранилище недоступно — акцент применится после загрузки данных
    }
  }, [ready, accent, personal]);

  return null;
}
