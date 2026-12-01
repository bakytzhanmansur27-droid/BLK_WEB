/**
 * Фоны кабинета студента (Настройки → «Фоны»). Картинки и minDim собирает
 * `npm run backgrounds:build` (scripts/backgrounds-build.mjs) из
 * public/backgrounds/src в lib/backgrounds-data.ts; здесь — названия,
 * категории и правила ползунков. Новый фон: файл в src, сборка, строка в META.
 *
 * Выбор хранится в public.ui_prefs (миграция 20261203120000_ui_prefs):
 * background_id (null — «Без фона», как сейчас), размытие и затемнение.
 * Акцент учреждения и личный акцент — отдельно, фон их не меняет.
 */
import { BACKGROUND_FILES, type BackgroundFile } from "./backgrounds-data";
import type { Locale } from "./i18n/config";

export const BACKGROUND_CATEGORIES = [
  "city",
  "anime",
  "cars",
  "nature",
  "space",
  "mono",
] as const;
export type BackgroundCategory = (typeof BACKGROUND_CATEGORIES)[number];

/** Размытие слоя, CSS px. */
export const BLUR_MIN = 8;
export const BLUR_MAX = 40;
export const BLUR_DEFAULT = 20;
/** Затемнение слоя, %: нижняя граница — minDim фона. */
export const DIM_MAX = 75;
export const DIM_DEFAULT = 35;

type Names = Record<Locale, string>;
const n = (ru: string, kk: string, en: string): Names => ({ ru, kk, en });

const META: Record<string, { category: BackgroundCategory; name: Names }> = {
  // Город и неон
  "0894": {
    category: "city",
    name: n("Неоновый проспект", "Неон даңғылы", "Neon Avenue"),
  },
  "0897": {
    category: "city",
    name: n("Токийский дождь", "Токио жаңбыры", "Tokyo Rain"),
  },
  "0898": {
    category: "city",
    name: n("Огни Синдзюку", "Синдзюку шамдары", "Shinjuku Lights"),
  },
  "0899": {
    category: "city",
    name: n("Неоновый каньон", "Неон шатқалы", "Neon Canyon"),
  },
  "0900": {
    category: "city",
    name: n("Ночной рамэн", "Түнгі рамэн", "Midnight Ramen"),
  },
  "0901": {
    category: "city",
    name: n("Город после дождя", "Жаңбырдан кейінгі қала", "City After Rain"),
  },
  // Аниме
  "0895": {
    category: "anime",
    name: n("Ночной кот", "Түнгі мысық", "Night Cat"),
  },
  "0896": {
    category: "anime",
    name: n("Фиолетовый горизонт", "Күлгін көкжиек", "Violet Skyline"),
  },
  "0902": {
    category: "anime",
    name: n("Сакура-неон", "Сакура-неон", "Sakura Neon"),
  },
  "0919": {
    category: "anime",
    name: n("Улочка сакуры", "Сакура көшесі", "Sakura Lane"),
  },
  "0920": {
    category: "anime",
    name: n("Синий переулок", "Көк тар көше", "Blue Alley"),
  },
  "0921": {
    category: "anime",
    name: n("Красный фонарь", "Қызыл шам", "Red Lantern"),
  },
  "0923": {
    category: "anime",
    name: n("Летний вечер", "Жазғы кеш", "Summer Evening"),
  },
  "0924": {
    category: "anime",
    name: n("Кафе на углу", "Бұрыштағы кафе", "Corner Café"),
  },
  "0925": {
    category: "anime",
    name: n("Луна над Токио", "Токио үстіндегі ай", "Moon over Tokyo"),
  },
  "0926": {
    category: "anime",
    name: n("Вид из окна", "Терезеден көрініс", "Window View"),
  },
  "0927": {
    category: "anime",
    name: n("Комната мечты", "Арман бөлмесі", "Dream Room"),
  },
  "0928": {
    category: "anime",
    name: n("Дождь за окном", "Терезе сыртында жаңбыр", "Rain Outside"),
  },
  "0929": {
    category: "anime",
    name: n("Ночная учёба", "Түнгі оқу", "Late-Night Study"),
  },
  "0932": {
    category: "anime",
    name: n("Фиолетовые облака", "Күлгін бұлттар", "Violet Clouds"),
  },
  // Машины
  "0903": {
    category: "cars",
    name: n("Неоновый гараж", "Неон гараж", "Neon Garage"),
  },
  "0904": {
    category: "cars",
    name: n("Кицунэ-дрифт", "Кицунэ-дрифт", "Kitsune Drift"),
  },
  "0905": {
    category: "cars",
    name: n("Белый спорткар", "Ақ спорткар", "White Sports Car"),
  },
  "0906": {
    category: "cars",
    name: n("Красные огни", "Қызыл оттар", "Red Lights"),
  },
  "0907": {
    category: "cars",
    name: n(
      "Закат над городом",
      "Қала үстіндегі күн батуы",
      "Sunset over the City",
    ),
  },
  // Природа
  "0908": {
    category: "nature",
    name: n("Северное сияние", "Солтүстік шұғыласы", "Northern Lights"),
  },
  "0909": {
    category: "nature",
    name: n("Изумрудное сияние", "Зүмірет шұғыла", "Emerald Aurora"),
  },
  "0910": {
    category: "nature",
    name: n("Ледяная вершина", "Мұзды шың", "Icy Peak"),
  },
  "0911": {
    category: "nature",
    name: n("Озеро под сиянием", "Шұғыла астындағы көл", "Aurora Lake"),
  },
  "0912": {
    category: "nature",
    name: n("Туманный лес", "Тұманды орман", "Misty Forest"),
  },
  "0913": {
    category: "nature",
    name: n("Пагода в облаках", "Бұлттағы пагода", "Pagoda in the Clouds"),
  },
  "0915": {
    category: "nature",
    name: n("Тёмная тайга", "Қараңғы тайга", "Dark Taiga"),
  },
  "0916": {
    category: "nature",
    name: n("Млечный Путь", "Құс жолы", "Milky Way"),
  },
  "0918": {
    category: "nature",
    name: n("Лунная тропа", "Ай соқпағы", "Moonlit Path"),
  },
  // Космос
  "0930": {
    category: "space",
    name: n("Космический берег", "Ғарыш жағалауы", "Cosmic Shore"),
  },
  "0931": {
    category: "space",
    name: n("Фиолетовый океан", "Күлгін мұхит", "Violet Ocean"),
  },
  // Монохром
  "0914": {
    category: "mono",
    name: n(
      "Небоскрёбы в тумане",
      "Тұмандағы зәулім үйлер",
      "Towers in the Fog",
    ),
  },
  "0917": {
    category: "mono",
    name: n("Готический собор", "Готикалық собор", "Gothic Cathedral"),
  },
};

export type Background = {
  id: string;
  category: BackgroundCategory;
  name: Names;
  /** Картинка 9:19.5 для телефона */
  mobile: string;
  /** Картинка 16:9 для широкого экрана */
  web: string;
  /** Миниатюра для сетки и первого кадра */
  thumb: string;
  /** Наименьшее затемнение, % — ниже текст на карточках не читается */
  minDim: number;
};

const toBackground = (f: BackgroundFile): Background => {
  // Нет строки в META — фон всё равно доступен (тест требует строку для всех)
  const meta = META[f.id] ?? {
    category: "city" as const,
    name: n(f.id, f.id, f.id),
  };
  return {
    id: f.id,
    category: meta.category,
    name: meta.name,
    mobile: f.mobile,
    web: f.web,
    thumb: f.thumb,
    minDim: Math.round(f.minDim * 100),
  };
};

export const BACKGROUNDS: readonly Background[] =
  BACKGROUND_FILES.map(toBackground);

/** id, у которых есть название и категория (для проверки каталога). */
export const BACKGROUND_META_IDS = Object.keys(META);

const BY_ID = new Map(BACKGROUNDS.map((b) => [b.id, b]));

export const backgroundById = (id: string | null | undefined) =>
  (id && BY_ID.get(id)) || null;

export const backgroundsOf = (category: BackgroundCategory) =>
  BACKGROUNDS.filter((b) => b.category === category);

export const backgroundName = (b: Background, lang: Locale) =>
  b.name[lang] ?? b.name.ru;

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

/** Нижняя граница затемнения фона, %. */
export const dimMin = (b: Background | null) =>
  b ? Math.min(DIM_MAX, b.minDim) : 0;

/** Затемнение по умолчанию: max(35 %, minDim фона). */
export const defaultDim = (b: Background | null) =>
  Math.max(DIM_DEFAULT, dimMin(b));

const round = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback;

export const clampBlur = (v: unknown) =>
  Math.min(BLUR_MAX, Math.max(BLUR_MIN, round(v, BLUR_DEFAULT)));

export const clampDim = (v: unknown, b: Background | null) =>
  Math.min(DIM_MAX, Math.max(dimMin(b), round(v, defaultDim(b))));

/**
 * Привести сохранённое к допустимому: неизвестный фон (удалён из коллекции) —
 * «Без фона», ползунки — в границах этого фона.
 */
export function normalizePrefs(
  raw: Partial<Record<keyof BackgroundPrefs, unknown>> | null | undefined,
): BackgroundPrefs {
  const b = backgroundById(
    typeof raw?.backgroundId === "string" ? raw.backgroundId : null,
  );
  if (!b) return NO_BACKGROUND;
  return {
    backgroundId: b.id,
    blur: clampBlur(raw?.blur),
    dim: clampDim(raw?.dim, b),
  };
}

/** Выбрали другой фон: размытие остаётся, затемнение — не ниже его minDim. */
export function withBackground(
  prefs: BackgroundPrefs,
  id: string | null,
): BackgroundPrefs {
  const b = backgroundById(id);
  if (!b) return { ...NO_BACKGROUND, blur: prefs.blur };
  return {
    backgroundId: b.id,
    blur: clampBlur(prefs.blur),
    dim: prefs.backgroundId ? clampDim(prefs.dim, b) : defaultDim(b),
  };
}

export const samePrefs = (a: BackgroundPrefs, b: BackgroundPrefs) =>
  a.backgroundId === b.backgroundId &&
  (a.backgroundId === null || (a.blur === b.blur && a.dim === b.dim));

/** Кеш выбора на устройстве (lib/data/personal-background.ts); blk:* — стирается при выходе. */
export const BACKGROUND_STORAGE_KEY = "blk:background";
