/**
 * Своё фото фона на устройстве: Cache Storage (blk-bg-v1) по пути и версии
 * фото — открыли кабинет, вернулись, перезагрузили страницу — фото из кеша,
 * без новой загрузки и без мигания. Версия сменилась (заменили на другом
 * устройстве) — один раз качаем по временной ссылке и кладём в кеш, прежние
 * версии удаляются. В памяти страницы — готовый blob: URL (повторный показ —
 * сразу). Выход (useSignOut) удаляет кеш целиком: компьютер бывает общим.
 * Без Cache Storage (не HTTPS, приватный режим) — сама временная ссылка.
 */
import type { BackgroundPhoto } from "./background-prefs";

export const PHOTO_CACHE = "blk-bg-v1";

const memory = new Map<string, string>();

export const photoKey = (p: BackgroundPhoto) => `${p.path}#${p.version}`;

const cacheUrl = (p: BackgroundPhoto) =>
  `${window.location.origin}/__blk-bg/${encodeURIComponent(p.path)}?v=${p.version}`;

function openCache(): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return Promise.resolve(null);
    return caches.open(PHOTO_CACHE).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

function remember(p: BackgroundPhoto, src: string) {
  const key = photoKey(p);
  // Прежние версии — освободить
  for (const [k, url] of memory)
    if (k !== key) {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      memory.delete(k);
    }
  memory.set(key, src);
  return src;
}

/** Уже готовое в памяти страницы (синхронно — первый кадр без ожидания). */
export function photoSrcInMemory(p: BackgroundPhoto | null): string | null {
  return p ? (memory.get(photoKey(p)) ?? null) : null;
}

async function dropOtherVersions(cache: Cache, keep: string) {
  try {
    for (const req of await cache.keys())
      if (req.url !== keep) await cache.delete(req);
  } catch {
    // Не удалилось — удалит следующая замена или выход
  }
}

/** Только что сжатое и загруженное фото — сразу в кеш, без скачивания. */
export async function storePhoto(p: BackgroundPhoto, blob: Blob) {
  const cache = await openCache();
  if (cache) {
    const url = cacheUrl(p);
    try {
      await cache.put(
        url,
        new Response(blob, { headers: { "Content-Type": blob.type } }),
      );
      await dropOtherVersions(cache, url);
    } catch {
      // Переполнено — покажем из памяти, в следующий раз скачаем
    }
  }
  return remember(p, URL.createObjectURL(blob));
}

/**
 * Адрес для <img>: память → кеш устройства → временная ссылка (и в кеш).
 * signedUrl — api.getBackgroundPhotoUrl.
 */
export async function loadPhoto(
  p: BackgroundPhoto,
  signedUrl: (path: string) => Promise<string>,
): Promise<string> {
  const ready = photoSrcInMemory(p);
  if (ready) return ready;
  const cache = await openCache();
  const url = cache ? cacheUrl(p) : "";
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return remember(p, URL.createObjectURL(await hit.blob()));
    } catch {
      // Кеш недоступен — скачаем
    }
  }
  const remote = await signedUrl(p.path);
  // data: (демо) и без кеша — как есть
  if (!cache || !/^https?:/.test(remote)) return remember(p, remote);
  try {
    const res = await fetch(remote);
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    try {
      await cache.put(
        url,
        new Response(blob, { headers: { "Content-Type": blob.type } }),
      );
      await dropOtherVersions(cache, url);
    } catch {
      // Не поместилось — покажем из памяти
    }
    return remember(p, URL.createObjectURL(blob));
  } catch {
    return remember(p, remote);
  }
}

/** Выход: кеш фото и память страницы. */
export async function clearPhotoCache() {
  for (const url of memory.values())
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  memory.clear();
  try {
    if (typeof caches !== "undefined") await caches.delete(PHOTO_CACHE);
  } catch {
    // Недоступно — чистить нечего
  }
}

// ─── Порог затемнения по самому фото ────────────────────────────────────────

const floors = new Map<string, number>();
const floorListeners = new Set<() => void>();

/** Наименьшее затемнение фото (%), если оно уже измерено; иначе null. */
export function photoFloor(p: BackgroundPhoto | null): number | null {
  return p ? (floors.get(photoKey(p)) ?? null) : null;
}

export function subscribePhotoFloors(onChange: () => void) {
  floorListeners.add(onChange);
  return () => {
    floorListeners.delete(onChange);
  };
}

/**
 * Измерить загруженное фото: 95-й перцентиль яркости на миниатюре 48 × 48
 * → photoFloorDim(). Не вышло (canvas недоступен) — самое строгое: белый лист.
 */
export function measurePhotoFloor(
  p: BackgroundPhoto,
  img: HTMLImageElement,
  floorOf: (p95: number) => number,
) {
  const key = photoKey(p);
  if (floors.has(key)) return;
  let p95 = 255;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(img, 0, 0, 48, 48);
      const data = ctx.getImageData(0, 0, 48, 48).data;
      const values: number[] = [];
      for (let i = 0; i < data.length; i += 4)
        values.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
      values.sort((a, b) => a - b);
      p95 = values[Math.floor(values.length * 0.95)] ?? 255;
    }
  } catch {
    // Чужой источник или нет canvas — строгий порог
  }
  floors.set(key, floorOf(p95));
  floorListeners.forEach((onChange) => onChange());
}
