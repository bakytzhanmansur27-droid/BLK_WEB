"use client";

import { useEffect } from "react";
import {
  ACCENT_ATTR,
  accentGlow,
  accentNeon,
  ACCENT_STORAGE_KEY,
  ACCENTS,
  accentOn,
  resolveAccent,
  setActiveInstitution,
  type AccentId,
} from "@/lib/data";
import {
  personalAccentVersion,
  setPersonalAccent,
  usePersonalAccent,
} from "@/lib/data/personal-accent";
import { useDataApi, useDataStatus, useDatabase } from "@/lib/data/provider";

export function applyAccent(id: AccentId) {
  const key = ACCENTS[id] ? id : "rose";
  const a = ACCENTS[key];
  const root = document.documentElement;
  const style = root.style;
  style.setProperty("--color-blk-accent", a.accent);
  style.setProperty("--blk-accent-hover", a.hover);
  style.setProperty("--blk-accent-deep", a.deep);
  style.setProperty("--blk-on-accent", accentOn(key));
  // Неон бренда — свои сердцевина и свечение, у остальных — от accent (glass.css)
  style.setProperty("--blk-accent-neon", accentNeon(key));
  style.setProperty("--blk-accent-glow", accentGlow(key));
  // Неон и заливки Серого / Белого / Чёрного — переопределения в glass.css
  root.setAttribute(ACCENT_ATTR, key);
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
    const asked = personalAccentVersion();
    api
      .getMyAccent()
      .then((id) => {
        // Пока шёл ответ, акцент выбрали в настройках — ответ устарел
        if (alive && personalAccentVersion() === asked) setPersonalAccent(id);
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
