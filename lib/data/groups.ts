/**
 * Код группы — свободное название: «ПО-21», «ИС 2-23», «Бух-101 (каз)».
 * Общие правила кодов — codes.ts; в базе — check groups_id_format и
 * уникальный индекс groups_id_ci_key (миграция 20261026120000_free_group_codes).
 * Из кода ничего не вычисляется: курс и программа — отдельные поля.
 */
import { CODE_MAX, normalizeCode, sameCode } from "./codes";
import { tr } from "@/lib/i18n";

export const GROUP_CODE_MAX = CODE_MAX;
export const GROUP_CODE_PLACEHOLDER = () => tr("errors.groups.naprimer_po_21");

/** Как код хранит база: без пробелов по краям и двойных пробелов. */
export const normalizeGroupCode = normalizeCode;

/** Коды совпадают без учёта регистра («по-21» = «ПО-21»), как lower() в базе. */
export const sameGroupCode = sameCode;

/** Группа по введённому коду (регистр и лишние пробелы не важны). */
export function findGroupByCode<T extends { id: string }>(
  groups: T[],
  value: string,
): T | undefined {
  const code = normalizeGroupCode(value);
  return groups.find((g) => sameGroupCode(g.id, code));
}

/**
 * Ошибка в коде группы или null. `exceptId` — текущий код при
 * переименовании (совпадение с собой — не дубль).
 */
export function groupCodeError(
  groups: { id: string }[],
  value: string,
  exceptId?: string,
): string | null {
  const code = normalizeGroupCode(value);
  if (!code) return tr("errors.groups.ukazhite_kod_gruppy");
  // Символы, как char_length() в базе (не UTF-16 единицы)
  if ([...code].length > GROUP_CODE_MAX)
    return tr("errors.groups.kod_gruppy_ne_dlinnee_simvolov", { GROUP_CODE_MAX });
  if (/[\u0000-\u001f\u007f]/.test(code))
    return tr("errors.groups.v_kode_gruppy_est_nedopustimye");
  const taken = groups.find(
    (g) => g.id !== exceptId && sameGroupCode(g.id, code),
  );
  if (taken) return tr("errors.groups.gruppa_uzhe_suschestvuet", { id: taken.id });
  return null;
}

/** Естественная сортировка кодов: «ПО-2» раньше «ПО-10», регистр не важен. */
export function compareGroupCodes(a: string, b: string) {
  return a.localeCompare(b, "ru", { numeric: true, sensitivity: "base" });
}
