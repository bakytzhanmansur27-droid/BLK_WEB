import { tr, lazyMap } from "@/lib/i18n";

/**
 * Настройки учреждения — строка своего учреждения (таблица institution_settings,
 * миграции 20261013120000_institution_settings и
 * 20261025120300_institution_settings_per_institution: у каждого учреждения
 * свои). Отсюда читают время пар, шкала букв, веса итога и учебный год.
 *
 * Активные настройки — модульное значение: его выставляет <InstitutionSync>
 * из снимка базы при каждом рендере (до дочерних компонентов), поэтому
 * slots(), letter(), finalScore() и др. можно вызывать без db. На сервере и в
 * скриптах — значения по умолчанию (= прежние константы).
 */

export type InstitutionKind = "college" | "university";

export type BellSlot = { start: string; end: string };

/** Параметры генератора звонков (сами пары — в slots, их можно править). */
export type BellParams = {
  /** Начало первой пары, HH:MM */
  firstStart: string;
  /** Длительность пары, мин */
  duration: number;
  /** Обычная перемена, мин */
  breakMin: number;
  /** Большая перемена, мин */
  longBreak: number;
  /** Большая перемена — после этой пары (1…count-1; 0 — нет) */
  longBreakAfter: number;
  /** Количество пар */
  count: number;
};

export type ScaleRow = { min: number; letter: string; points: number };

/**
 * weighted — Итог = РК1 × w1 + РК2 × w2 + экзамен × w3;
 * admission — рейтинг допуска (РК1 + РК2) / 2 × (100 − w3) + экзамен × w3
 * (то же самое при w1 = w2 — так и хранится).
 */
export type FinalFormula = "weighted" | "admission";

export type Semester = { start: string; end: string };

/**
 * Пресеты акцента. accent — цвет акцента (текст, иконки, рамки, заливка
 * кнопок); on — текст и иконки на заливке; fill — своя заливка, если она не
 * accent (Чёрный: графит с серебристой обводкой, а акцентный текст —
 * серебристый, иначе на тёмном фоне его не видно); neutral — неон и
 * подсветка сдержанные, серебристые (Серый, Белый, Чёрный — app/glass.css,
 * html[data-blk-accent]); neon / glow — свои сердцевина неона и свечение
 * (бренд: светлый и тёмный из BRAND), без них — oklch от accent в glass.css.
 */
/**
 * Розовый бренда — «подмигивание» иконки приложения (книга с «B»). Единственное
 * место трёх значений: пресет rose (по умолчанию и «Как в учреждении»), лендинг,
 * неон, письма, PDF и OG берут их отсюда.
 */
export const BRAND = {
  /** Основной */
  accent: "#f47fc4",
  /** Светлый: hover, подсветка, градиенты, сердцевина неона */
  light: "#f59bd8",
  /** Тёмный: свечение, тени неона, нажатие */
  deep: "#e05aae",
} as const;

export const ACCENTS = {
  rose: {
    label: "Розовый",
    accent: BRAND.accent,
    hover: BRAND.light,
    deep: BRAND.deep,
    neon: BRAND.light,
    glow: BRAND.deep,
  },
  lilac: {
    label: "Лавандовый",
    accent: "#c3b1e1",
    hover: "#d2c4ea",
    deep: "#85789c",
  },
  sky: {
    label: "Небесный",
    accent: "#a8c8e2",
    hover: "#bcd6ec",
    deep: "#788fa0",
  },
  mint: {
    label: "Мятный",
    accent: "#a8dcc4",
    hover: "#bde6d3",
    deep: "#779a8a",
  },
  sand: {
    label: "Песочный",
    accent: "#e2c8a0",
    hover: "#ecd6b6",
    deep: "#9c8a70",
  },
  coral: {
    label: "Коралловый",
    accent: "#eba595",
    hover: "#f2b9ac",
    deep: "#a3786e",
  },
  gray: {
    label: "Серый",
    accent: "#adb0ba",
    hover: "#c1c4cc",
    deep: "#787b84",
    neutral: true,
  },
  white: {
    label: "Белый",
    accent: "#e9e9ee",
    hover: "#f4f4f7",
    deep: "#a2a2aa",
    on: "#121216",
    neutral: true,
  },
  black: {
    label: "Чёрный",
    accent: "#c9cad1",
    hover: "#3a3a42",
    deep: "#1f1f24",
    fill: "#2a2a31",
    on: "#f3f3f5",
    neutral: true,
  },
} as const satisfies Record<
  string,
  {
    label: string;
    accent: string;
    hover: string;
    deep: string;
    on?: string;
    fill?: string;
    neutral?: boolean;
    neon?: string;
    glow?: string;
  }
>;
export type AccentId = keyof typeof ACCENTS;
export const ACCENT_IDS = Object.keys(ACCENTS) as AccentId[];

/** Текст и иконки на заливке акцентом. */
export const DEFAULT_ON_ACCENT = "#1a1014";
type AccentPreset = {
  accent: string;
  hover: string;
  deep: string;
  on?: string;
  fill?: string;
  neutral?: boolean;
  neon?: string;
  glow?: string;
};
export const accentOn = (id: AccentId) =>
  (ACCENTS[id] as AccentPreset).on ?? DEFAULT_ON_ACCENT;
/** Цвет заливки кнопок и чипов (у Чёрного — графит, у остальных — accent). */
export const accentFill = (id: AccentId) =>
  (ACCENTS[id] as AccentPreset).fill ?? ACCENTS[id].accent;
/** Сдержанный серебристый неон (Серый, Белый, Чёрный). */
export const accentNeutral = (id: AccentId) =>
  (ACCENTS[id] as AccentPreset).neutral === true;
/**
 * Сердцевина неона и свечение пресета (--blk-accent-neon / --blk-accent-glow).
 * "initial" — переменной нет, glass.css считает их от accent.
 */
export const accentNeon = (id: AccentId) =>
  (ACCENTS[id] as AccentPreset).neon ?? "initial";
export const accentGlow = (id: AccentId) =>
  (ACCENTS[id] as AccentPreset).glow ?? "initial";
/** CSS-переменные пресета (inline-стиль контейнера: лендинг, AccentDemo). */
export const accentVars = (id: AccentId): Record<string, string> => ({
  "--color-blk-accent": ACCENTS[id].accent,
  "--blk-accent-hover": ACCENTS[id].hover,
  "--blk-accent-deep": ACCENTS[id].deep,
  "--blk-accent-neon": accentNeon(id),
  "--blk-accent-glow": accentGlow(id),
});
/** Атрибут <html> с ключом акцента: переопределения неона и заливок в CSS. */
export const ACCENT_ATTR = "data-blk-accent";

export type Institution = {
  /** Полное название; пусто — не задано (в шапках не показывается) */
  name: string;
  shortName: string;
  /** Путь в бакете branding (в демо — data: URL); null — без логотипа */
  logoPath: string | null;
  accent: AccentId;
  kind: InstitutionKind;
  bell: BellParams;
  slots: BellSlot[];
  scale: ScaleRow[];
  /** Доли итога в процентах (сумма 100) */
  weights: { rk1: number; rk2: number; exam: number };
  formula: FinalFormula;
  semesters: [Semester, Semester];
  /** Неделя РК1 / РК2 (от начала семестра) */
  rk1Week: number;
  rk2Week: number;
  /** Итог «хорошо и отлично» — качество знаний, бейдж «Хорошист» */
  qualityScore: number;
  /** Посещаемость ниже этого % — группа риска в аналитике (0 — не учитывать) */
  attendanceMin: number;
  updatedAt: string | null;
};

export type InstitutionInput = Omit<Institution, "logoPath" | "updatedAt">;

export const KIND_LABEL: Record<InstitutionKind, string> = lazyMap(() => ({
  college: "Колледж",
  university: tr("errors.institution.universitet"),
}));

/** Пресеты генератора звонков. */
export const BELL_PRESETS: Record<InstitutionKind, BellParams> = {
  college: {
    firstStart: "08:30",
    duration: 80,
    breakMin: 10,
    longBreak: 20,
    longBreakAfter: 3,
    count: 6,
  },
  university: {
    firstStart: "08:00",
    duration: 50,
    breakMin: 10,
    longBreak: 30,
    longBreakAfter: 4,
    count: 8,
  },
};

/** Казахстанская кредитная шкала (как было в GRADE_SCALE). */
export const DEFAULT_SCALE: ScaleRow[] = [
  { letter: "A", min: 95, points: 4.0 },
  { letter: "A-", min: 90, points: 3.67 },
  { letter: "B+", min: 85, points: 3.33 },
  { letter: "B", min: 80, points: 3.0 },
  { letter: "B-", min: 75, points: 2.67 },
  { letter: "C+", min: 70, points: 2.33 },
  { letter: "C", min: 65, points: 2.0 },
  { letter: "C-", min: 60, points: 1.67 },
  { letter: "D+", min: 55, points: 1.33 },
  { letter: "D", min: 50, points: 1.0 },
  { letter: "F", min: 0, points: 0 },
];

/** Пределы — те же check в базе. */
export const MAX_SLOTS = 12;
export const MAX_SCALE_ROWS = 20;
export const INSTITUTION_NAME_MAX = 200;
export const INSTITUTION_SHORT_MAX = 40;

/**
 * Значения по умолчанию = прежние константы приложения (сетка пар
 * 08:30–17:50, шкала A…F, 30/30/40, семестр с 31 августа, РК — 7 и 15 недели).
 */
export const DEFAULT_INSTITUTION: Institution = {
  name: "",
  shortName: "",
  logoPath: null,
  accent: "rose",
  kind: "university",
  bell: {
    firstStart: "08:30",
    duration: 80,
    breakMin: 10,
    longBreak: 40,
    longBreakAfter: 3,
    count: 6,
  },
  slots: [
    { start: "08:30", end: "09:50" },
    { start: "10:00", end: "11:20" },
    { start: "11:30", end: "12:50" },
    { start: "13:30", end: "14:50" },
    { start: "15:00", end: "16:20" },
    { start: "16:30", end: "17:50" },
  ],
  scale: DEFAULT_SCALE,
  weights: { rk1: 30, rk2: 30, exam: 40 },
  formula: "weighted",
  semesters: [
    { start: "2026-08-31", end: "2026-12-27" },
    { start: "2027-01-18", end: "2027-05-30" },
  ],
  rk1Week: 7,
  rk2Week: 15,
  qualityScore: 75,
  attendanceMin: 70,
  updatedAt: null,
};

/** Ключ кеша акцента учреждения: вне blk:* — переживает выход, вход в его цветах. */
export const ACCENT_STORAGE_KEY = "blk-accent";
/** Кеш личного акцента (lib/data/personal-accent.ts): удаляется при выходе. */
export const PERSONAL_ACCENT_KEY = "blk:accent";

export const toAccentId = (value: unknown): AccentId | null =>
  (ACCENT_IDS as unknown[]).includes(value) ? (value as AccentId) : null;

/** Какой акцент показать: личный → учреждения → по умолчанию. */
export function resolveAccent(personal: unknown, institution: unknown) {
  return (
    toAccentId(personal) ??
    toAccentId(institution) ??
    DEFAULT_INSTITUTION.accent
  );
}

/**
 * Скрипт в <head>: акцент из кеша до первой отрисовки (без вспышки розового),
 * в том же порядке, что resolveAccent(). Строится из ACCENTS на сервере.
 */
export function accentBootScript() {
  const map = Object.fromEntries(
    ACCENT_IDS.map((id) => {
      const a = ACCENTS[id];
      return [
        id,
        [
          a.accent,
          a.hover,
          a.deep,
          accentOn(id),
          id,
          accentNeon(id),
          accentGlow(id),
        ],
      ];
    }),
  );
  return `try{var a=${JSON.stringify(map)},l=localStorage,m=a[l.getItem(${JSON.stringify(PERSONAL_ACCENT_KEY)})]||a[l.getItem(${JSON.stringify(ACCENT_STORAGE_KEY)})];if(m){var d=document.documentElement,s=d.style;s.setProperty("--color-blk-accent",m[0]);s.setProperty("--blk-accent-hover",m[1]);s.setProperty("--blk-accent-deep",m[2]);s.setProperty("--blk-on-accent",m[3]);s.setProperty("--blk-accent-neon",m[5]);s.setProperty("--blk-accent-glow",m[6]);d.setAttribute(${JSON.stringify(ACCENT_ATTR)},m[4]);}}catch(e){}`;
}

// ─── Активные настройки ────────────────────────────────────────────────────

let active: Institution = DEFAULT_INSTITUTION;

/** Текущие настройки учреждения (вне React — те, что выставил InstitutionSync). */
export function institution(): Institution {
  return active;
}

/** Выставить активные настройки (InstitutionSync, скрипты проверки). */
export function setActiveInstitution(next: Institution) {
  active = next;
}

// ─── Время ────────────────────────────────────────────────────────────────

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const minutesOf = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

export const clockOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Пары по параметрам генератора; null — выходит за полночь. */
export function generateSlots(p: BellParams): BellSlot[] | null {
  if (!TIME_RE.test(p.firstStart)) return null;
  const out: BellSlot[] = [];
  let t = minutesOf(p.firstStart);
  for (let i = 0; i < p.count; i++) {
    const end = t + p.duration;
    if (end >= 24 * 60) return null;
    out.push({ start: clockOf(t), end: clockOf(end) });
    t = end + (i + 1 === p.longBreakAfter ? p.longBreak : p.breakMin);
  }
  return out;
}

/**
 * Индекс пары, после которой самая длинная перемена (большая); -1 — все
 * перемены одинаковые. Считается по самим парам — работает и после ручной правки.
 */
export function longBreakAfterIndex(slots: BellSlot[]): number {
  const gaps = slots
    .slice(1)
    .map((s, i) => minutesOf(s.start) - minutesOf(slots[i].end));
  if (gaps.length < 2) return -1;
  const max = Math.max(...gaps);
  return max > Math.min(...gaps) ? gaps.indexOf(max) : -1;
}

// ─── Итог ─────────────────────────────────────────────────────────────────

/**
 * Итог по долям в процентах. Целочисленно (доли — с шагом 0,5%), с
 * округлением половины вверх — как round(numeric) в public.grade_final().
 */
export function weightedFinal(
  g: { rk1: number; rk2: number; exam: number },
  w: Institution["weights"],
) {
  const n =
    g.rk1 * Math.round(w.rk1 * 10) +
    g.rk2 * Math.round(w.rk2 * 10) +
    g.exam * Math.round(w.exam * 10);
  return Math.floor((n + 500) / 1000);
}

// ─── Проверки (те же правила — триггер institution_settings_validate) ───────

export type InstitutionErrors = Partial<
  Record<
    | "name"
    | "shortName"
    | "bell"
    | "slots"
    | "scale"
    | "thresholds"
    | "weights"
    | "year",
    string
  >
>;

const isHalfStep = (v: number) =>
  Number.isFinite(v) && Math.round(v * 2) === v * 2;

/**
 * Ошибки по разделам; пустой объект — всё в порядке.
 * usedSlots — сколько пар занято в расписании (нельзя убрать занятую пару).
 */
export function institutionErrors(
  i: InstitutionInput,
  usedSlots = 0,
): InstitutionErrors {
  const e: InstitutionErrors = {};
  if (i.name.trim().length > INSTITUTION_NAME_MAX)
    e.name = tr("errors.institution.nazvanie_do_simvolov", {
      INSTITUTION_NAME_MAX,
    });
  if (i.shortName.trim().length > INSTITUTION_SHORT_MAX)
    e.shortName = tr("errors.institution.korotkoe_nazvanie_do_simvolov", {
      INSTITUTION_SHORT_MAX,
    });

  const b = i.bell;
  if (
    !TIME_RE.test(b.firstStart) ||
    ![b.duration, b.breakMin, b.longBreak, b.longBreakAfter, b.count].every(
      Number.isInteger,
    ) ||
    b.duration < 20 ||
    b.duration > 240 ||
    b.breakMin < 0 ||
    b.breakMin > 120 ||
    b.longBreak < 0 ||
    b.longBreak > 180 ||
    b.count < 1 ||
    b.count > MAX_SLOTS ||
    b.longBreakAfter < 0 ||
    b.longBreakAfter >= Math.max(b.count, 1)
  )
    e.bell = tr("errors.institution.proverte_generator_para_20_240");

  if (i.slots.length < 1 || i.slots.length > MAX_SLOTS)
    e.slots = tr("errors.institution.par_ot_1_do", { MAX_SLOTS });
  else if (i.slots.some((s) => !TIME_RE.test(s.start) || !TIME_RE.test(s.end)))
    e.slots = tr("errors.institution.vremya_pary_chch_mm");
  else if (i.slots.some((s) => minutesOf(s.start) >= minutesOf(s.end)))
    e.slots = tr("errors.institution.konec_pary_dolzhen_byt_pozzhe");
  else if (
    i.slots.some(
      (s, k) => k > 0 && minutesOf(s.start) < minutesOf(i.slots[k - 1].end),
    )
  )
    e.slots = tr("errors.institution.pary_idut_po_poryadku_i");
  else if (i.slots.length < usedSlots)
    e.slots = tr("errors.institution.v_raspisanii_est_zanyatiya_na", {
      usedSlots,
    });

  const sc = i.scale;
  if (sc.length < 2 || sc.length > MAX_SCALE_ROWS)
    e.scale = tr("errors.institution.v_shkale_ot_2_do", { MAX_SCALE_ROWS });
  else if (sc.some((r) => !r.letter.trim() || r.letter.trim().length > 3))
    e.scale = tr("errors.institution.bukva_ot_1_do_3");
  else if (new Set(sc.map((r) => r.letter.trim())).size !== sc.length)
    e.scale = tr("errors.institution.bukvy_v_shkale_ne_dolzhny");
  else if (
    sc.some(
      (r) =>
        !Number.isInteger(r.min) ||
        r.min < 0 ||
        r.min > 100 ||
        !Number.isFinite(r.points) ||
        r.points < 0 ||
        r.points > 5,
    )
  )
    e.scale = tr("errors.institution.ball_celoe_0_100_gpa");
  else if (sc.some((r, k) => k > 0 && r.min >= sc[k - 1].min))
    e.scale = tr("errors.institution.bally_ot_idut_po_ubyvaniyu");
  else if (sc.some((r, k) => k > 0 && r.points > sc[k - 1].points))
    e.scale = tr("errors.institution.gpa_ne_mozhet_rasti_pri");
  else if (sc.at(-1)!.min !== 0)
    e.scale = tr("errors.institution.poslednyaya_stroka_shkaly_ot_0");

  if (
    !Number.isInteger(i.qualityScore) ||
    i.qualityScore < 1 ||
    i.qualityScore > 100
  )
    e.thresholds = tr("errors.institution.porog_kachestva_celoe_ot_1");
  else if (
    !Number.isInteger(i.attendanceMin) ||
    i.attendanceMin < 0 ||
    i.attendanceMin > 100
  )
    e.thresholds = tr("errors.institution.porog_poseschaemosti_celoe_ot_0");

  const w = i.weights;
  if (![w.rk1, w.rk2, w.exam].every((v) => isHalfStep(v) && v >= 0 && v <= 100))
    e.weights = tr("errors.institution.doli_ot_0_do_100");
  else if (w.rk1 + w.rk2 + w.exam !== 100)
    e.weights = tr("errors.institution.summa_doley_100_seychas", {
      value: w.rk1 + w.rk2 + w.exam,
    });
  else if (i.formula === "admission" && w.rk1 !== w.rk2)
    e.weights = tr("errors.institution.v_formule_dopuska_rk1_i");

  const [s1, s2] = i.semesters;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  if (![s1.start, s1.end, s2.start, s2.end].every((d) => DATE_RE.test(d)))
    e.year = tr("errors.institution.ukazhite_daty_oboih_semestrov");
  else if (!(s1.start < s1.end && s1.end < s2.start && s2.start < s2.end))
    e.year = tr("errors.institution.semestry_idut_po_poryadku_nachalo");
  else if (
    !Number.isInteger(i.rk1Week) ||
    !Number.isInteger(i.rk2Week) ||
    i.rk1Week < 1 ||
    i.rk1Week >= i.rk2Week ||
    i.rk2Week > 30
  )
    e.year = tr("errors.institution.nedelya_rk1_ranshe_nedeli_rk2");
  return e;
}

/** Первая ошибка текстом — для DataError. */
export function institutionError(i: InstitutionInput, usedSlots = 0) {
  return Object.values(institutionErrors(i, usedSlots))[0] ?? null;
}

/** Изменились правила, по которым считаются итоги и буквы. */
export function gradingChanged(a: InstitutionInput, b: InstitutionInput) {
  return (
    a.formula !== b.formula ||
    a.weights.rk1 !== b.weights.rk1 ||
    a.weights.rk2 !== b.weights.rk2 ||
    a.weights.exam !== b.weights.exam ||
    JSON.stringify(a.scale) !== JSON.stringify(b.scale)
  );
}

// ─── Логотип ──────────────────────────────────────────────────────────────

/** Публичный бакет логотипа (в демо — data: URL прямо в logoPath). */
export const BRANDING_BUCKET = "branding";
export const LOGO_MAX_BYTES = 1024 * 1024;
/** Логотип — только растровые картинки: SVG/HTML исполняют скрипты (бакет branding). */
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Адрес картинки логотипа; null — логотипа нет. */
export function logoUrl(path: string | null, supabaseUrl?: string) {
  if (!path) return null;
  if (path.startsWith("data:")) return path;
  return supabaseUrl
    ? `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${BRANDING_BUCKET}/${path}`
    : null;
}
