"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  photoFloorDim,
  photoShown,
  type BackgroundPhoto,
  type BackgroundPrefs,
} from "@/lib/background-prefs";
import {
  loadPhoto,
  measurePhotoFloor,
  photoFloor,
  photoKey,
  photoSrcInMemory,
  subscribePhotoFloors,
} from "@/lib/background-photo";
import {
  setPersonalBackground,
  usePersonalBackground,
} from "@/lib/data/personal-background";
import { useDataApi, useDataStatus } from "@/lib/data/provider";

/**
 * Фон кабинета студента (Настройки → «Фоны» → «Своё фото»): один
 * фиксированный слой под всем интерфейсом, поверх Aurora. Размытие и
 * затемнение — на самом слое, не на карточках; пока фото видно — у стекла
 * подложка плотнее (html[data-student-bg]). «Без фона» (по умолчанию) — слоя
 * нет, вид прежний. Фото — из кеша устройства (lib/background-photo.ts): при
 * повторном открытии без загрузки и без мигания.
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
 * Адрес фото для <img>: из памяти страницы — сразу, иначе из кеша
 * устройства или по временной ссылке. null — ещё нет (или не открылось).
 */
export function useBackgroundPhoto(photo: BackgroundPhoto | null) {
  const api = useDataApi();
  const key = photo ? photoKey(photo) : null;
  const [loaded, setLoaded] = useState<{ key: string; src: string } | null>(
    null,
  );
  const ready = photoSrcInMemory(photo);
  useEffect(() => {
    if (!photo || ready) return;
    let alive = true;
    loadPhoto(photo, (path) => api.getBackgroundPhotoUrl(path))
      .then((src) => {
        if (alive) setLoaded({ key: photoKey(photo), src });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // photo — по ключу (путь + версия)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, ready]);
  if (!key) return null;
  return ready ?? (loaded?.key === key ? loaded.src : null);
}

/**
 * Наименьшее затемнение загруженного фото (%): измеряется по самой картинке
 * при первом показе (белый лист — 40 %, ночь — 25 %). null — ещё не измерено.
 */
export function usePhotoFloor(photo: BackgroundPhoto | null) {
  return useSyncExternalStore(
    subscribePhotoFloors,
    () => photoFloor(photo),
    () => null,
  );
}

/**
 * Слой фона. preview — внутри рамки предпросмотра (position: absolute вместо
 * fixed). Слой появляется, когда фото уже декодировано: до этого вид
 * прежний (без фото и без плотного стекла).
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
  const on = photoShown(prefs);
  const src = useBackgroundPhoto(on ? prefs.photo : null);
  const [decoded, setDecoded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const visible = on && !!src && failed !== src;
  const ready = visible && decoded === src;
  const floor = usePhotoFloor(on ? prefs.photo : null);
  // Затемнение не ниже порога фото: текст карточек держит AA и на белом листе
  const dim = Math.max(prefs.dim, floor ?? 0);
  // Стекло плотнее и подписи светлее, пока фото под кабинетом видно (glass.css)
  useEffect(() => {
    if (preview || !ready) return;
    const root = document.documentElement;
    root.setAttribute("data-student-bg", "");
    return () => root.removeAttribute("data-student-bg");
  }, [preview, ready]);
  if (!visible) return null;

  const style = {
    "--g-bg-blur": `${(prefs.blur * scale).toFixed(1)}px`,
    "--g-bg-dim": dim / 100,
  } as CSSProperties;
  return (
    <div
      aria-hidden
      className={preview ? "g-bg g-bg-preview" : "g-bg"}
      data-background="photo"
      data-ready={ready || undefined}
      style={style}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- своё фото из кеша устройства (blob:) */}
      <img
        className="g-bg-img g-bg-full"
        data-loaded={ready}
        src={src}
        alt=""
        decoding="async"
        onLoad={(e) => {
          if (prefs.photo)
            measurePhotoFloor(prefs.photo, e.currentTarget, photoFloorDim);
          setDecoded(src);
        }}
        onError={() => setFailed(src)}
      />
      <div className="g-bg-dim" />
      <div className="g-bg-edges" />
    </div>
  );
}
