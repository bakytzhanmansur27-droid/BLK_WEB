/**
 * Выбор фона кабинета — типы и константы без каталога картинок: этот модуль
 * импортирует слой данных (lib/data/api.ts, supabase.ts), который есть в каждом
 * маршруте, а каталог (lib/backgrounds.ts) нужен только кабинету студента.
 * Проверка по каталогу — normalizePrefs() там.
 */

/** Размытие слоя, CSS px. */
export const BLUR_MIN = 8;
export const BLUR_MAX = 40;
export const BLUR_DEFAULT = 20;
/** Затемнение слоя, %: нижняя граница — minDim фона. */
export const DIM_MAX = 75;
export const DIM_DEFAULT = 35;

/** Выбор пользователя: фон (null — «Без фона»), размытие px, затемнение %. */
export type BackgroundPrefs = {
  backgroundId: string | null;
  blur: number;
  dim: number;
};

export const NO_BACKGROUND: BackgroundPrefs = {
  backgroundId: null,
  blur: BLUR_DEFAULT,
  dim: DIM_DEFAULT,
};

/** Кеш выбора на устройстве (lib/data/personal-background.ts); blk:* — стирается при выходе. */
export const BACKGROUND_STORAGE_KEY = "blk:background";

/**
 * Сохранённое (база, кеш) как есть, только форма: фон — строка или null,
 * числа — числа. Границы и существование фона проверяет normalizePrefs().
 */
export function rawPrefs(value: unknown): BackgroundPrefs {
  if (!value || typeof value !== "object") return NO_BACKGROUND;
  const v = value as Record<string, unknown>;
  const num = (x: unknown, fallback: number) =>
    typeof x === "number" && Number.isFinite(x) ? x : fallback;
  return {
    backgroundId: typeof v.backgroundId === "string" ? v.backgroundId : null,
    blur: num(v.blur, BLUR_DEFAULT),
    dim: num(v.dim, DIM_DEFAULT),
  };
}
