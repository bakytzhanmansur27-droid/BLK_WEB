"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { backgroundById, type BackgroundPrefs } from "@/lib/backgrounds";
import {
  setPersonalBackground,
  usePersonalBackground,
} from "@/lib/data/personal-background";
import { useDataApi, useDataStatus } from "@/lib/data/provider";

/**
 * Фон кабинета студента (Настройки → «Фоны»): один фиксированный слой под всем
 * интерфейсом, поверх Aurora. Размытие и затемнение — на самом слое, не на
 * карточках; пока фон виден, у стекла подложка плотнее (html[data-student-bg]).
 * «Без фона» (по умолчанию) — слоя нет, вид прежний. Сначала миниатюра, потом
 * полная картинка с проявлением; полная не загрузилась — «Без фона».
 */
export function StudentBackground() {
  const prefs = usePersonalBackground();
  useBackgroundSync();
  return <BackgroundLayer prefs={prefs} />;
}

/** Выбор из базы → кеш на устройстве (один раз на вход). */
function useBackgroundSync() {
  const api = useDataApi();
  const status = useDataStatus();
  const userId = status.state === "ready" ? status.user?.id : null;
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    api
      .getMyBackground()
      .then((prefs) => {
        if (alive) setPersonalBackground(prefs);
      })
      // Нет сети — остаётся фон из кеша
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, userId]);
}

/**
 * Слой фона. preview — внутри рамки предпросмотра (position: absolute вместо
 * fixed, картинка телефона).
 */
export function BackgroundLayer({
  prefs,
  preview = false,
  scale = 1,
}: {
  prefs: BackgroundPrefs;
  preview?: boolean;
  /** Рамка меньше экрана: размытие — в той же доле, что на телефоне */
  scale?: number;
}) {
  const bg = backgroundById(prefs.backgroundId);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const shown = Boolean(bg) && failed !== bg?.id;
  // Стекло плотнее и подписи светлее, пока фон под кабинетом виден (glass.css)
  useEffect(() => {
    if (preview || !shown) return;
    const root = document.documentElement;
    root.setAttribute("data-student-bg", "");
    return () => root.removeAttribute("data-student-bg");
  }, [preview, shown]);
  if (!bg || !shown) return null;

  const style = {
    "--g-bg-blur": `${(prefs.blur * scale).toFixed(1)}px`,
    "--g-bg-dim": prefs.dim / 100,
  } as CSSProperties;
  return (
    <div
      aria-hidden
      className={preview ? "g-bg g-bg-preview" : "g-bg"}
      data-background={bg.id}
      style={style}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- фон из public как есть, без пережатия */}
      <img className="g-bg-img" src={bg.thumb} alt="" decoding="async" />
      <picture>
        {!preview && <source media="(min-aspect-ratio: 1/1)" srcSet={bg.web} />}
        <img
          className="g-bg-img g-bg-full"
          data-loaded={loaded === bg.id}
          src={bg.mobile}
          alt=""
          decoding="async"
          onLoad={() => setLoaded(bg.id)}
          onError={() => setFailed(bg.id)}
        />
      </picture>
      <div className="g-bg-dim" />
      <div className="g-bg-edges" />
    </div>
  );
}
