/**
 * Код группы — свободное название: «ПО-21», «ИС 2-23», «Бух-101 (каз)».
 * Те же правила в базе — check groups_id_format и уникальный индекс
 * groups_id_ci_key (миграция 20261026120000_free_group_codes).
 * Из кода ничего не вычисляется: курс и программа — отдельные поля.
 */

export const GROUP_CODE_MAX = 30;
export const GROUP_CODE_PLACEHOLDER = "Например: ПО-21";

/** Как код хранит база: без пробелов по краям и двойных пробелов. */
export function normalizeGroupCode(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

/** Коды совпадают без учёта регистра («по-21» = «ПО-21»), как lower() в базе. */
export function sameGroupCode(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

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
  if (!code) return "Укажите код группы";
  // Символы, как char_length() в базе (не UTF-16 единицы)
  if ([...code].length > GROUP_CODE_MAX)
    return `Код группы — не длиннее ${GROUP_CODE_MAX} символов`;
  if (/[\u0000-\u001f\u007f]/.test(code))
    return "В коде группы есть недопустимые символы";
  const taken = groups.find(
    (g) => g.id !== exceptId && sameGroupCode(g.id, code),
  );
  if (taken) return `Группа ${taken.id} уже существует`;
  return null;
}

/** Естественная сортировка кодов: «ПО-2» раньше «ПО-10», регистр не важен. */
export function compareGroupCodes(a: string, b: string) {
  return a.localeCompare(b, "ru", { numeric: true, sensitivity: "base" });
}
