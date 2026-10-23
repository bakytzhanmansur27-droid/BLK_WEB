/**
 * Кафедры — справочник учреждения вместо списка в коде (миграция
 * 20261107120000_departments). У преподавателя — название кафедры:
 * teachers.department ссылается на departments.name (on update cascade),
 * поэтому переименование кафедры меняет и преподавателей, а удалить
 * кафедру с преподавателями нельзя. Правила названия — те же, что check
 * departments_name_format и индекс departments_name_ci_key в базе.
 */
import { normalizeCode, sameCode } from "./codes";

export const DEPARTMENT_NAME_MAX = 100;

/** Как название хранит база: без пробелов по краям и двойных пробелов. */
export const normalizeDepartmentName = normalizeCode;

/** Кафедра по введённому названию (регистр и лишние пробелы не важны). */
export function findDepartment<T extends { name: string }>(
  departments: T[],
  value: string,
): T | undefined {
  const name = normalizeDepartmentName(value);
  return departments.find((d) => sameCode(d.name, name));
}

/**
 * Ошибка в названии кафедры или null: пусто, длиннее DEPARTMENT_NAME_MAX,
 * управляющие символы, уже есть (без учёта регистра; `exceptId` — своя
 * при переименовании).
 */
export function departmentNameError(
  departments: { id: string; name: string }[],
  value: string,
  exceptId?: string,
): string | null {
  const name = normalizeDepartmentName(value);
  if (!name) return "Укажите название кафедры";
  // Символы, как char_length() в базе (не UTF-16 единицы)
  if ([...name].length > DEPARTMENT_NAME_MAX)
    return `Название кафедры — не длиннее ${DEPARTMENT_NAME_MAX} символов`;
  if (/[\u0000-\u001f\u007f]/.test(name))
    return "В названии кафедры есть недопустимые символы";
  const taken = departments.find(
    (d) => d.id !== exceptId && sameCode(d.name, name),
  );
  return taken ? `Кафедра «${taken.name}» уже есть` : null;
}

/** Сравнение названий для списков выбора. */
export const compareDepartments = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "ru");
