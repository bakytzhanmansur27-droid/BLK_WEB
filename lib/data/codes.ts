import { tr } from "@/lib/i18n";

/**
 * Коды справочников и людей — свободный текст: группа «ИС 2-23 (каз)»,
 * студент «ST-24001» или «2024/017», преподаватель «T-013».
 * Общие правила (те же — check *_id_format и уникальные индексы
 * *_id_ci_key в базе, миграции 20261026120000_free_group_codes и
 * 20261027120000_free_person_codes):
 *   * без пробелов по краям и двойных пробелов, без управляющих символов;
 *   * 1–CODE_MAX символов;
 *   * уникален в учреждении без учёта регистра.
 * Из кода ничего не вычисляется — только автонумерация ищет свои коды.
 */

export const CODE_MAX = 30;

/** Как код хранит база: без пробелов по краям и двойных пробелов. */
export function normalizeCode(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

/** Коды совпадают без учёта регистра, как lower() в базе. */
export function sameCode(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Ошибка в коде или null: пусто, длиннее CODE_MAX, управляющие символы,
 * занят (`taken` — существующие коды; `exceptId` — свой при правке).
 * `label` — что за код в тексте ошибки («Код группы», «ID»).
 */
export function codeError(
  label: string,
  taken: { id: string }[],
  value: string,
  exceptId?: string,
): string | null {
  const code = normalizeCode(value);
  if (!code) return tr("errors.codes.ne_ukazan", { label });
  // Символы, как char_length() в базе (не UTF-16 единицы)
  if ([...code].length > CODE_MAX)
    return tr("errors.codes.ne_dlinnee_simvolov", { label, code, CODE_MAX });
  if (/[\u0000-\u001f\u007f]/.test(code))
    return tr("errors.codes.nedopustimye_simvoly", { label, code });
  const busy = taken.find((x) => x.id !== exceptId && sameCode(x.id, code));
  return busy ? tr("errors.codes.uzhe_zanyat", { label, id: busy.id }) : null;
}

// ─── Автонумерация ──────────────────────────────────────────────────────────

/** Студент: ST-{год 2 цифры}{номер}; номер — 4+ цифры (было 3: ST-24002). */
const STUDENT_AUTO = /^ST-\d{2}(\d{3,})$/i;
/** Преподаватель: T-{номер}, номер — 3+ цифры (T-001 … T-999, T-1000 …). */
const TEACHER_AUTO = /^T-(\d{3,})$/i;
const STUDENT_DIGITS = 4;
const TEACHER_DIGITS = 3;

/** Наибольший номер среди автокодов (коды вида импорта «2024/017» — мимо). */
function maxCounter(taken: string[], pattern: RegExp) {
  return taken.reduce((acc, id) => {
    const m = pattern.exec(id);
    return m ? Math.max(acc, Number(m[1])) : acc;
  }, 0);
}

/**
 * Свободные коды для новых записей: номер — следующий после наибольшего
 * (сквозной, без предела), год студента — текущий. Занятые без учёта
 * регистра пропускаются.
 */
export function assignIds(
  kind: "students" | "teachers",
  taken: string[],
  count: number,
  now = new Date(),
): string[] {
  const busy = new Set(taken.map((id) => id.toLowerCase()));
  const year = String(now.getFullYear()).slice(-2);
  let n = maxCounter(taken, kind === "students" ? STUDENT_AUTO : TEACHER_AUTO);
  const out: string[] = [];
  while (out.length < count) {
    n++;
    const id =
      kind === "students"
        ? `ST-${year}${String(n).padStart(STUDENT_DIGITS, "0")}`
        : `T-${String(n).padStart(TEACHER_DIGITS, "0")}`;
    if (busy.has(id.toLowerCase())) continue;
    busy.add(id.toLowerCase());
    out.push(id);
  }
  return out;
}
