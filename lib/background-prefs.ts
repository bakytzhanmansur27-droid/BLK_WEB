/**
 * Фон кабинета студента — типы, константы и правила ползунков без кода
 * браузера: этот модуль импортирует слой данных (lib/data/api.ts,
 * supabase.ts), который есть в каждом маршруте.
 *
 * Готовой коллекции больше нет (миграция 20261208120000_student_background_photo):
 * «Без фона» или «Своё фото» (приватный бакет student-backgrounds,
 * {uid}/bg.webp). Выбор и путь фото — public.ui_prefs.
 */

/** Размытие слоя, CSS px. */
export const BLUR_MIN = 0;
export const BLUR_MAX = 30;
export const BLUR_DEFAULT = 6;
/** Затемнение слоя, %. */
export const DIM_MAX = 75;
export const DIM_DEFAULT = 40;
/**
 * Наименьшее затемнение своего фото, %: фото может быть любым (белый лист,
 * снег), с этим затемнением и плотным стеклом (html[data-student-bg]) текст
 * карточек держит контраст ≥ 4,5:1 и на белой картинке.
 */
export const PHOTO_MIN_DIM = 25;

/**
 * Модель контраста над фото (scripts/glass.test.ts сверяет с app/glass.css):
 * пока фото видно, у карточек затемнение --g-scrim = CARD_SCRIM, у острова —
 * ISLAND_SCRIM, сверху — светлая заливка стекла (~5–7 %).
 */
export const CARD_SCRIM = 0.4;
export const ISLAND_SCRIM = 0.7;
const CARD_FILL = 0.05;
/** Яркость фона карточки, при которой белый текст держит ≥ 4,5:1 с запасом. */
const CARD_MAX_LUMINANCE = 0.14;

/** Относительная яркость серого 0–255 (WCAG). */
export function grayLuminance(v: number) {
  const c = Math.min(255, Math.max(0, v)) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Цвет слоя (0–255) при затемнении dim %: rgba(5, 5, 9, dim) поверх фото. */
export const dimmedLayer = (v: number, dim: number) =>
  v * (1 - dim / 100) + 5 * (dim / 100);

/** Фон карточки над слоем: затемнение CARD_SCRIM и заливка стекла. */
export function cardOver(layer: number) {
  const card = layer * (1 - CARD_SCRIM) + 6 * CARD_SCRIM;
  return card + (255 - card) * CARD_FILL;
}

/**
 * Наименьшее затемнение для этого фото, %: p95 — 95-й перцентиль яркости
 * (0–255). Белый лист — 40 %, тёмная ночь — PHOTO_MIN_DIM.
 */
export function photoFloorDim(p95: number) {
  for (let dim = PHOTO_MIN_DIM; dim < DIM_MAX; dim += 1)
    if (grayLuminance(cardOver(dimmedLayer(p95, dim))) <= CARD_MAX_LUMINANCE)
      return dim;
  return DIM_MAX;
}

/** Значение background_id «Своё фото». */
export const PHOTO_BACKGROUND = "photo";

/** Загруженное фото: путь в бакете и версия (мс загрузки) — ключ кеша. */
export type BackgroundPhoto = { path: string; version: number };

/**
 * Выбор пользователя: фон (null — «Без фона», "photo" — своё фото), размытие
 * px, затемнение %, загруженное фото (есть и при «Без фона»: выбрать снова
 * можно без новой загрузки).
 */
export type BackgroundPrefs = {
  backgroundId: typeof PHOTO_BACKGROUND | null;
  blur: number;
  dim: number;
  photo: BackgroundPhoto | null;
};

export const NO_BACKGROUND: BackgroundPrefs = {
  backgroundId: null,
  blur: BLUR_DEFAULT,
  dim: DIM_DEFAULT,
  photo: null,
};

/** Кеш выбора на устройстве (lib/data/personal-background.ts); blk:* — стирается при выходе. */
export const BACKGROUND_STORAGE_KEY = "blk:background";

/** Путь фото в бакете: только своя папка, webp или jpg (как check в базе). */
export const photoPath = (uid: string, ext: "webp" | "jpg") => `${uid}/bg.${ext}`;
const PATH_RE = /^[0-9a-f-]{36}\/bg\.(webp|jpg)$/;
/** Демо (localStorage) — фото data: URL, путь условный. */
export const DEMO_PHOTO_PATH = "demo/bg.webp";

function readPhoto(value: unknown): BackgroundPhoto | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (
    typeof v.path !== "string" ||
    !(PATH_RE.test(v.path) || v.path === DEMO_PHOTO_PATH) ||
    typeof v.version !== "number" ||
    !Number.isFinite(v.version) ||
    v.version <= 0
  )
    return null;
  return { path: v.path, version: Math.round(v.version) };
}

/**
 * Сохранённое (база, кеш) как есть, только форма: фон — "photo" или null,
 * числа — числа. Границы проверяет normalizePrefs().
 */
export function rawPrefs(value: unknown): BackgroundPrefs {
  if (!value || typeof value !== "object") return NO_BACKGROUND;
  const v = value as Record<string, unknown>;
  const num = (x: unknown, fallback: number) =>
    typeof x === "number" && Number.isFinite(x) ? x : fallback;
  return {
    backgroundId: v.backgroundId === PHOTO_BACKGROUND ? PHOTO_BACKGROUND : null,
    blur: num(v.blur, BLUR_DEFAULT),
    dim: num(v.dim, DIM_DEFAULT),
    photo: readPhoto(v.photo),
  };
}

const round = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback;

/** Нижняя граница затемнения: у фото — PHOTO_MIN_DIM, без фона — 0. */
export const dimMin = (on: boolean) => (on ? PHOTO_MIN_DIM : 0);

export const clampBlur = (v: unknown) =>
  Math.min(BLUR_MAX, Math.max(BLUR_MIN, round(v, BLUR_DEFAULT)));

export const clampDim = (v: unknown, on = true) =>
  Math.min(DIM_MAX, Math.max(dimMin(on), round(v, DIM_DEFAULT)));

/**
 * Привести сохранённое к допустимому: прежний готовый фон (id из удалённой
 * коллекции) или «Своё фото» без фото — «Без фона»; ползунки — в границах.
 */
export function normalizePrefs(
  raw: Partial<Record<keyof BackgroundPrefs, unknown>> | null | undefined,
): BackgroundPrefs {
  const r = rawPrefs(raw);
  const on = r.backgroundId === PHOTO_BACKGROUND && r.photo !== null;
  return {
    backgroundId: on ? PHOTO_BACKGROUND : null,
    blur: clampBlur(r.blur),
    dim: clampDim(r.dim, on),
    photo: r.photo,
  };
}

/** Показывается ли фото (выбрано и загружено). */
export const photoShown = (p: BackgroundPrefs) =>
  p.backgroundId === PHOTO_BACKGROUND && p.photo !== null;

export const samePrefs = (a: BackgroundPrefs, b: BackgroundPrefs) =>
  a.backgroundId === b.backgroundId &&
  a.photo?.path === b.photo?.path &&
  a.photo?.version === b.photo?.version &&
  (a.backgroundId === null || (a.blur === b.blur && a.dim === b.dim));
