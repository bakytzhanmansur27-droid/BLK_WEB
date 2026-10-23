/**
 * Специальности (образовательные программы) — справочник учреждения
 * (миграция 20261107120100_specialties): код по классификатору, название,
 * уровень, срок обучения, кафедра. Правила — те же, что check и уникальные
 * индексы specialties_* в базе:
 *   * название 1–SPECIALTY_NAME_MAX, без двойных пробелов и управляющих
 *     символов; одно на уровень (без учёта регистра);
 *   * код необязателен (у перенесённых из групп его нет), 1–SPECIALTY_CODE_MAX,
 *     уникален в учреждении без учёта регистра;
 *   * срок — в месяцах, DURATION_MIN…DURATION_MAX («3 г. 10 мес.» = 46).
 */
import { normalizeCode, sameCode } from "./codes";
import {
  SPECIALTY_LEVELS,
  type Specialty,
  type SpecialtyInput,
  type SpecialtyLevel,
} from "./types";

export const SPECIALTY_NAME_MAX = 150;
export const SPECIALTY_CODE_MAX = 20;
export const DURATION_MIN = 6;
export const DURATION_MAX = 72;

/** Как текст хранит база: без пробелов по краям и двойных пробелов. */
export const normalizeSpecialtyText = normalizeCode;

/** «4 г.», «3 г. 10 мес.», «10 мес.»; null — «—». */
export function formatDuration(months: number | null): string {
  if (months === null) return "—";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years ? `${years} г.` : "", rest ? `${rest} мес.` : ""]
    .filter(Boolean)
    .join(" ");
}

/** «3 г. 10 мес.», «3 года 10 месяцев», «4 года», «46 мес», «3 жыл 10 ай». */
const DURATION_TEXT =
  /^(?:(\d+)\s*(?:г|год|года|лет|жыл)\.?)?\s*(?:(\d+)\s*(?:м|мес|месяц|месяца|месяцев|ай)\.?)?$/;

/**
 * Срок из ячейки или поля в месяцах: «4», «4 года», «3,5», «3 г. 10 мес.»,
 * «46 мес.». null — пусто, NaN — не разобрать или вне DURATION_MIN…DURATION_MAX.
 */
export function parseDuration(raw: string): number | null {
  const v = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!v) return null;
  let months: number;
  if (/^\d+([.,]\d+)?$/.test(v))
    months = Math.round(Number(v.replace(",", ".")) * 12);
  else {
    const m = DURATION_TEXT.exec(v);
    if (!m || (m[1] === undefined && m[2] === undefined)) return NaN;
    months = Number(m[1] ?? 0) * 12 + Number(m[2] ?? 0);
  }
  return months >= DURATION_MIN && months <= DURATION_MAX ? months : NaN;
}

/** Уровень из ячейки: «Колледж», «бакалавриат», «Бакалавр». */
export function parseLevel(raw: string): SpecialtyLevel | null {
  const v = raw.trim().toLowerCase();
  if (v.startsWith("колледж") || v === "college") return "Колледж";
  if (v.startsWith("бакалавр") || v === "bachelor") return "Бакалавриат";
  return null;
}

/** Специальность по коду или названию (регистр и лишние пробелы не важны). */
export function findSpecialty<T extends Pick<Specialty, "code" | "name">>(
  specialties: T[],
  value: string,
): T | undefined {
  const v = normalizeSpecialtyText(value);
  if (!v) return undefined;
  return (
    specialties.find((s) => s.code && sameCode(s.code, v)) ??
    specialties.find((s) => sameCode(s.name, v))
  );
}

/** Подпись в списках выбора: «6B06102 · Программная инженерия». */
export const specialtyLabel = (s: Pick<Specialty, "code" | "name">) =>
  s.code ? `${s.code} · ${s.name}` : s.name;

export type SpecialtyErrors = Partial<
  Record<"code" | "name" | "duration" | "department", string>
>;

/**
 * Ошибки полей специальности (пусто — можно сохранить). `input` уже
 * нормализован; `exceptId` — своя запись при правке.
 */
export function specialtyErrors(
  list: Pick<Specialty, "id" | "code" | "name" | "level">[],
  departments: { id: string }[],
  input: SpecialtyInput,
  exceptId?: string,
): SpecialtyErrors {
  const errors: SpecialtyErrors = {};
  const others = list.filter((s) => s.id !== exceptId);
  const bad = (v: string) => /[\u0000-\u001f\u007f]/.test(v);

  if (!input.name) errors.name = "Укажите название специальности";
  else if ([...input.name].length > SPECIALTY_NAME_MAX)
    errors.name = `Название — не длиннее ${SPECIALTY_NAME_MAX} символов`;
  else if (bad(input.name))
    errors.name = "В названии есть недопустимые символы";
  else if (
    others.some((s) => s.level === input.level && sameCode(s.name, input.name))
  )
    errors.name = `Специальность «${input.name}» (${input.level.toLowerCase()}) уже есть`;

  if (input.code) {
    if ([...input.code].length > SPECIALTY_CODE_MAX)
      errors.code = `Код — не длиннее ${SPECIALTY_CODE_MAX} символов`;
    else if (bad(input.code)) errors.code = "В коде есть недопустимые символы";
    else {
      const taken = others.find((s) => s.code && sameCode(s.code, input.code));
      if (taken) errors.code = `Код ${input.code} уже у «${taken.name}»`;
    }
  }

  if (!SPECIALTY_LEVELS.includes(input.level))
    errors.name ??= "Укажите уровень";

  if (input.durationMonths === null) errors.duration = "Укажите срок обучения";
  else if (
    !Number.isInteger(input.durationMonths) ||
    input.durationMonths < DURATION_MIN ||
    input.durationMonths > DURATION_MAX
  )
    errors.duration = `Срок — от ${DURATION_MIN} мес. до ${DURATION_MAX / 12} лет`;

  if (
    input.departmentId &&
    !departments.some((d) => d.id === input.departmentId)
  )
    errors.department = "Кафедра не найдена";
  return errors;
}

/** Порядок в списках: по названию, затем уровень. */
export const compareSpecialties = (
  a: Pick<Specialty, "name" | "level">,
  b: Pick<Specialty, "name" | "level">,
) => a.name.localeCompare(b.name, "ru") || a.level.localeCompare(b.level, "ru");
