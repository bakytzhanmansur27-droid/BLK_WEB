/**
 * Импорт студентов и преподавателей из Excel/CSV: колонки шаблона, разбор
 * шапки и проверка строк. Чистые функции — одни и те же в браузере
 * (предпросмотр) и на сервере (повторная проверка перед записью).
 */
import {
  COURSES,
  POSITIONS,
  SPECIALTY_LEVELS,
  FUNDINGS,
  STUDY_FORMS,
  STUDENT_STATUSES,
  TEACHER_STATUSES,
  type Specialty,
  type SpecialtyInput,
  type Funding,
  type StudyForm,
  type StudentStatus,
  type TeacherStatus,
} from "./types";
import { codeError, normalizeCode, sameCode } from "./codes";
import { findDepartment } from "./departments";
import { findGroupByCode, groupCodeError, normalizeGroupCode } from "./groups";
import {
  DURATION_MAX,
  DURATION_MIN,
  findSpecialty,
  normalizeSpecialtyText,
  parseDuration,
  parseLevel,
  specialtyErrors,
} from "./specialties";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel, matchValue } from "@/lib/i18n/values";

/** Импорт людей (с приглашениями). */
export type ImportKind = "students" | "teachers";
/** Что загружается из файла: люди, группы или расписание. */
export type TableKind =
  ImportKind | "groups" | "schedule" | "specialties" | "curriculum";

/** Колонки шаблона = колонки экспорта (лишние при импорте игнорируются). */
export const IMPORT_COLUMNS = {
  students: [
    "ID",
    "ФИО",
    "Email",
    "ИИН",
    "Группа",
    "Курс",
    "Статус",
    "Основа обучения",
    "В архиве с",
  ],
  teachers: [
    "ID",
    "ФИО",
    "Email",
    "Телефон",
    "Кафедра",
    "Должность",
    "Дисциплины",
    "Пар в неделю",
    "Статус",
    "В архиве с",
  ],
  groups: ["Группа", "Курс", "Специальность", "Форма обучения", "Куратор"],
  specialties: ["Код", "Специальность", "Уровень", "Срок обучения", "Кафедра"],
  // Одна строка — одна пара; «Пара №» или «Начало» (время из звонков)
  schedule: [
    "Группа",
    "День недели",
    "Пара №",
    "Начало",
    "Дисциплина",
    "Преподаватель",
    "Аудитория",
    "Тип занятия",
  ],
  // Одна строка — дисциплина в плане группы на семестр; часы пусто —
  // кредиты × HOURS_PER_CREDIT
  curriculum: [
    "Группа",
    "Семестр",
    "Дисциплина",
    "Кредиты",
    "Часы",
    "Форма контроля",
    "Преподаватель",
  ],
} as const satisfies Record<TableKind, readonly string[]>;

/** Без этих колонок файл не принимается. */
export const REQUIRED_COLUMNS: Record<TableKind, string[]> = {
  students: ["ФИО", "Email", "Группа"],
  teachers: ["ФИО", "Email", "Должность"],
  groups: ["Группа", "Курс"],
  specialties: ["Специальность", "Уровень", "Срок обучения"],
  schedule: [
    "Группа",
    "День недели",
    "Дисциплина",
    "Преподаватель",
    "Аудитория",
  ],
  curriculum: ["Группа", "Семестр", "Дисциплина", "Кредиты"],
};

const KIND_GENITIVE: Record<TableKind, string> = lazyMap(() => ({
  students: tr("common.admin_import.studentov"),
  teachers: tr("common.admin_import.prepodavateley"),
  groups: tr("common.admin_import.grupp"),
  specialties: tr("common.admin_import.specialnostey"),
  schedule: tr("common.admin_import.raspisaniya"),
  curriculum: tr("common.admin_import.uchebnogo_plana"),
}));

/** Какие колонки показывать в предпросмотре (служебные — нет). */
export const PREVIEW_COLUMNS: Record<TableKind, string[]> = {
  students: [
    "ID",
    "ФИО",
    "Email",
    "ИИН",
    "Группа",
    "Курс",
    "Статус",
    "Основа обучения",
  ],
  teachers: [
    "ID",
    "ФИО",
    "Email",
    "Телефон",
    "Кафедра",
    "Должность",
    "Дисциплины",
    "Статус",
  ],
  groups: ["Группа", "Курс", "Специальность", "Форма обучения", "Куратор"],
  specialties: ["Код", "Специальность", "Уровень", "Срок обучения", "Кафедра"],
  schedule: [
    "Группа",
    "День недели",
    "Пара №",
    "Начало",
    "Дисциплина",
    "Преподаватель",
    "Аудитория",
    "Тип занятия",
  ],
  curriculum: [
    "Группа",
    "Семестр",
    "Дисциплина",
    "Кредиты",
    "Часы",
    "Форма контроля",
    "Преподаватель",
  ],
};

const ALIASES: Record<string, string> = {
  id: "ID",
  "№": "ID",
  фио: "ФИО",
  "ф.и.о.": "ФИО",
  имя: "ФИО",
  email: "Email",
  "e-mail": "Email",
  почта: "Email",
  иин: "ИИН",
  iin: "ИИН",
  группа: "Группа",
  курс: "Курс",
  статус: "Статус",
  основа: "Основа обучения",
  финансирование: "Основа обучения",
  "форма оплаты": "Основа обучения",
  "грант / платное": "Основа обучения",
  "оқу негізі": "Основа обучения",
  телефон: "Телефон",
  кафедра: "Кафедра",
  должность: "Должность",
  дисциплины: "Дисциплины",
  предметы: "Дисциплины",
  "код группы": "Группа",
  // У групп «Специальность» — код или название из справочника
  программа: "Специальность",
  "образовательная программа": "Специальность",
  "код специальности": "Код",
  наименование: "Специальность",
  "название специальности": "Специальность",
  "уровень образования": "Уровень",
  срок: "Срок обучения",
  "нормативный срок": "Срок обучения",
  куратор: "Куратор",
  день: "День недели",
  пара: "Пара №",
  "номер пары": "Пара №",
  "№ пары": "Пара №",
  время: "Начало",
  "время начала": "Начало",
  "ауд.": "Аудитория",
  тип: "Тип занятия",
  "вид занятия": "Тип занятия",
  "семестр обучения": "Семестр",
  кредитов: "Кредиты",
  "кредиты ects": "Кредиты",
  часов: "Часы",
  "академических часов": "Часы",
  контроль: "Форма контроля",
  "вид контроля": "Форма контроля",
  "форма итогового контроля": "Форма контроля",
  "ведущий преподаватель": "Преподаватель",
  ведущий: "Преподаватель",
};

function canonicalColumn(header: string, kind: TableKind) {
  const key = header.trim().toLowerCase().replace(/\s+/g, " ");
  const known = (IMPORT_COLUMNS[kind] as readonly string[]).find(
    (c) =>
      c.toLowerCase() === key || valueLabel(c).toLowerCase() === key,
  );
  return known ?? ALIASES[key] ?? null;
}

/** Строка файла: номер как в Excel (с учётом шапки) и значения по колонкам. */
export type RawRow = { row: number; values: Record<string, string> };

export type ParsedTable =
  { ok: true; rows: RawRow[] } | { ok: false; error: string };

/** Таблица из файла → строки по колонкам шаблона. */
export function parseTable(table: string[][], kind: TableKind): ParsedTable {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim()));
  if (headerIndex < 0) return { ok: false, error: tr("common.admin_import.fayl_pustoy") };
  const columns = table[headerIndex].map((h) => canonicalColumn(h, kind));
  const missing = REQUIRED_COLUMNS[kind].filter((c) => !columns.includes(c));
  if (missing.length)
    return {
      ok: false,
      error: tr("common.admin_import.net_kolonok_skachayte_shablon_dlya", { join: missing.join(", "), value: KIND_GENITIVE[kind] }),
    };
  if (
    kind === "schedule" &&
    !columns.includes("Пара №") &&
    !columns.includes("Начало")
  )
    return {
      ok: false,
      error:
        tr("common.admin_import.net_kolonki_para_ili_nachalo"),
    };
  const rows: RawRow[] = [];
  table.slice(headerIndex + 1).forEach((cells, i) => {
    if (!cells.some((c) => c.trim())) return;
    const values: Record<string, string> = {};
    columns.forEach((col, c) => {
      if (col && !values[col]) values[col] = (cells[c] ?? "").trim();
    });
    rows.push({ row: headerIndex + i + 2, values });
  });
  if (!rows.length)
    return { ok: false, error: tr("common.admin_import.v_fayle_net_strok_s") };
  return { ok: true, rows };
}

// ─── Проверки ──────────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Excel хранит ИИН как число и теряет ведущие нули: «012345678901» →
 * «12345678901», у рождённых в 2000–2009 — и два нуля («000101…» → 10
 * цифр). Дополняем нулями до 12 цифр до проверки. Пробелы и «.0» в конце
 * (CSV из Excel) убираем; всё остальное оставляем — iinError() объяснит.
 */
export function normalizeIin(raw: string) {
  const v = raw.replace(/[\s ]/g, "").replace(/\.0+$/, "");
  return /^\d{1,11}$/.test(v) ? v.padStart(12, "0") : v;
}

/** Ошибка в ИИН или null: 12 цифр, дата рождения, контрольная цифра. */
/**
 * «Основа обучения» из файла: «Грант» / «Платное» (без учёта регистра; также
 * «бюджет», «платно», «коммерция», каз. «ақылы»), пусто — null, иначе undefined.
 */
export function parseFunding(raw: string): Funding | null | undefined {
  const v = raw.trim().toLowerCase().replace(/ё/g, "е");
  const label = matchValue(raw, FUNDINGS);
  if (label) return label;
  if (!v) return null;
  if (["грант", "бюджет", "госзаказ", "мемлекеттік грант"].includes(v))
    return "Грант";
  if (
    ["платное", "платно", "платная", "коммерция", "договор", "ақылы"].includes(
      v,
    )
  )
    return "Платное";
  return undefined;
}

/**
 * «Форма обучения» из файла: «Очная» / «Заочная» / «Вечерняя» /
 * «Дистанционная» (без учёта регистра; также «очно», «заочно», каз. «күндізгі»,
 * «сырттай»), пусто — null, иначе undefined.
 */
export function parseStudyForm(raw: string): StudyForm | null | undefined {
  const v = raw.trim().toLowerCase().replace(/ё/g, "е");
  if (!v) return null;
  const aliases: Record<string, StudyForm> = {
    очно: "Очная",
    күндізгі: "Очная",
    заочно: "Заочная",
    сырттай: "Заочная",
    вечерняя: "Вечерняя",
    кешкі: "Вечерняя",
    дистанционно: "Дистанционная",
    қашықтықтан: "Дистанционная",
  };
  return (
    matchValue(raw, STUDY_FORMS) ?? aliases[v] ?? undefined
  );
}

export function iinError(iin: string): string | null {
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(iin))
    return tr("common.admin_import.excel_sokratil_iin_do_vida");
  if (!/^\d{12}$/.test(iin)) return tr("common.admin_import.iin_eto_12_cifr");
  const d = [...iin].map(Number);
  const month = d[2] * 10 + d[3];
  const day = d[4] * 10 + d[5];
  if (month < 1 || month > 12 || day < 1 || day > 31)
    return tr("common.admin_import.v_iin_nevernaya_data_rozhdeniya");
  if (d[6] < 1 || d[6] > 6) return tr("common.admin_import.v_iin_nevernaya_7_ya");
  const sum = (weights: number[]) =>
    weights.reduce((a, w, i) => a + w * d[i], 0) % 11;
  let control = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (control === 10) control = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
  if (control === 10 || control !== d[11])
    return tr("common.admin_import.iin_nedeystvitelen_ne_shoditsya_kontroln");
  return null;
}

/** Что нужно знать о базе для проверки — подмножество Database. */
export type ImportContext = {
  groups: { id: string; course: number }[];
  subjects: { id: string; name: string }[];
  students: {
    id: string;
    email: string;
    iin: string | null;
    archivedAt: string | null;
  }[];
  teachers: { id: string; email: string; archivedAt: string | null }[];
  /** Справочник кафедр учреждения */
  departments: { name: string }[];
  /** Справочник специальностей (группы) */
  specialties: Pick<Specialty, "id" | "code" | "name">[];
};

export type StudentImport = {
  /** Пусто — id выдаст система */
  id: string | null;
  name: string;
  email: string;
  iin: string | null;
  group: string;
  status: StudentStatus;
  /** Пусто — не указана */
  funding: Funding | null;
};

export type TeacherImport = {
  id: string | null;
  name: string;
  email: string;
  phone: string;
  department: string;
  position: string;
  subjectIds: string[];
  status: TeacherStatus;
};

export type ValidatedRow<T> = RawRow & {
  errors: string[];
  /** Готовая запись, если ошибок нет */
  input: T | null;
};

const normalizeName = (v: string) => v.replace(/\s+/g, " ").trim();

/** Дубли внутри файла: значение → первая строка, где оно встретилось. */
function firstSeen() {
  const seen = new Map<string, number>();
  return (value: string, row: number) => {
    const key = value.toLowerCase();
    const first = seen.get(key);
    if (first === undefined) seen.set(key, row);
    return first;
  };
}

/**
 * ID из файла — любой код (codeError: до CODE_MAX символов, свободен в
 * учреждении без учёта регистра) и не повторяется в самом файле.
 * Пустой ID — выдаст система (assignIds).
 */
function idErrors(
  id: string,
  taken: { id: string }[],
  row: number,
  seen: ReturnType<typeof firstSeen>,
): string[] {
  const error = codeError("ID", taken, id);
  if (error) return [error];
  const dup = seen(id, row);
  return dup === undefined ? [] : [tr("common.admin_import.id_povtoryaetsya_stroka", { dup })];
}

const COURSE_MIN = Math.min(...COURSES);
const COURSE_MAX = Math.max(...COURSES);

/** Курс из ячейки: null — пусто, NaN — не число в диапазоне COURSES. */
function parseCourse(raw: string): number | null {
  const v = raw.trim().replace(/\.0+$/, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= COURSE_MIN && n <= COURSE_MAX ? n : NaN;
}

const courseRangeError = (raw: string) =>
  tr("common.admin_import.kurs_celoe_chislo_ot_do", { trim: raw.trim(), COURSE_MIN, COURSE_MAX });

/** Ключ новой группы: код без учёта регистра и лишних пробелов. */
export const groupKey = (code: string) =>
  normalizeGroupCode(code).toLowerCase();

/** Как поступать с группами, которых нет в системе. */
export type NewGroupOptions = {
  /** false — строка с несуществующей группой — ошибка. По умолчанию true */
  create?: boolean;
  /** Курс новой группы, если в колонке «Курс» пусто: ключ — groupKey() */
  courses?: Record<string, number>;
};

/** Группа из файла, которой нет в системе. */
export type NewGroup = {
  key: string;
  /** Код, как он впервые встретился в файле (нормализованный) */
  id: string;
  /** Курс, с которым группа будет создана; null — не задан */
  course: number | null;
  /** Разные курсы в колонке «Курс» — значения */
  fileCourses: number[];
  /** Курс взят из файла (иначе — выбран в предпросмотре) */
  fromFile: boolean;
  /** Строк без ошибок — столько студентов попадёт в группу */
  students: number;
};

export type StudentImportPlan = {
  rows: ValidatedRow<StudentImport>[];
  /** Все новые группы файла; создаются те, где students > 0 */
  newGroups: NewGroup[];
};

/** Новые группы, которые действительно будут созданы. */
export const groupsToCreate = (plan: StudentImportPlan) =>
  plan.newGroups.filter((g) => g.students > 0 && g.course !== null);

/**
 * Проверка строк студентов + группы, которых нет в системе: их создаст
 * импорт (если options.create не false). Курс новой группы — из колонки
 * «Курс» (у всех её студентов один), иначе — options.courses.
 */
export function studentImportPlan(
  ctx: ImportContext,
  rows: RawRow[],
  options: NewGroupOptions = {},
): StudentImportPlan {
  const create = options.create !== false;
  // Сначала — что файл знает о новых группах: код и курсы из колонки «Курс»
  const fresh = new Map<string, NewGroup>();
  for (const raw of rows) {
    const code = normalizeGroupCode(raw.values["Группа"] ?? "");
    if (!code || findGroupByCode(ctx.groups, code)) continue;
    const key = groupKey(code);
    let group = fresh.get(key);
    if (!group) {
      group = {
        key,
        id: code,
        course: null,
        fileCourses: [],
        fromFile: false,
        students: 0,
      };
      fresh.set(key, group);
    }
    const course = parseCourse(raw.values["Курс"] ?? "");
    if (course !== null && !Number.isNaN(course))
      if (!group.fileCourses.includes(course)) group.fileCourses.push(course);
  }
  for (const g of fresh.values()) {
    g.fileCourses.sort((a, b) => a - b);
    const chosen = options.courses?.[g.key];
    if (g.fileCourses.length === 1) {
      g.course = g.fileCourses[0];
      g.fromFile = true;
    } else if (
      !g.fileCourses.length &&
      chosen !== undefined &&
      Number.isInteger(chosen) &&
      chosen >= COURSE_MIN &&
      chosen <= COURSE_MAX
    )
      g.course = chosen;
  }

  const checked = validateRows(ctx, rows, (raw, errors) => {
    const groupCode = normalizeGroupCode(raw.values["Группа"] ?? "");
    const courseRaw = raw.values["Курс"] ?? "";
    const course = parseCourse(courseRaw);
    if (Number.isNaN(course)) errors.push(courseRangeError(courseRaw));
    if (!groupCode) {
      errors.push(tr("common.admin_import.ne_ukazana_gruppa"));
      return null;
    }
    // Регистр и лишние пробелы не важны: «по-21» → «ПО-21» из базы
    const group = findGroupByCode(ctx.groups, groupCode);
    if (group) {
      if (course !== null && !Number.isNaN(course) && course !== group.course)
        errors.push(
          tr("common.admin_import.kurs_ne_sovpadaet_s_kursom", { course, course2: group.course }),
        );
      return group.id;
    }
    if (!create) {
      errors.push(tr("common.admin_import.gruppy_net_v_sisteme", { groupCode }));
      return null;
    }
    const formatError = groupCodeError([], groupCode);
    if (formatError) {
      errors.push(formatError);
      return null;
    }
    const g = fresh.get(groupKey(groupCode))!;
    if (g.fileCourses.length > 1)
      errors.push(
        tr("common.admin_import.u_novoy_gruppy_v_fayle", { id: g.id, join: g.fileCourses.join(", ") }),
      );
    else if (g.course === null)
      errors.push(tr("common.admin_import.ukazhite_kurs_novoy_gruppy", { id: g.id }));
    return g.id;
  });

  for (const r of checked)
    if (r.input) {
      const g = fresh.get(groupKey(r.input.group));
      if (g) g.students += 1;
    }
  return { rows: checked, newGroups: [...fresh.values()] };
}

export function validateStudents(
  ctx: ImportContext,
  rows: RawRow[],
  options: NewGroupOptions = {},
): ValidatedRow<StudentImport>[] {
  return studentImportPlan(ctx, rows, options).rows;
}

/** Общая часть строки студента; группу проверяет `checkGroup` (код или null). */
function validateRows(
  ctx: ImportContext,
  rows: RawRow[],
  checkGroup: (raw: RawRow, errors: string[]) => string | null,
): ValidatedRow<StudentImport>[] {
  const emailSeen = firstSeen();
  const iinSeen = firstSeen();
  const idSeen = firstSeen();
  return rows.map((raw) => {
    const v = raw.values;
    const errors: string[] = [];
    const name = normalizeName(v["ФИО"] ?? "");
    const email = (v["Email"] ?? "").trim().toLowerCase();
    const iinRaw = normalizeIin(v["ИИН"] ?? "");
    const id = normalizeCode(v["ID"] ?? "");
    const statusRaw = (v["Статус"] ?? "").trim();
    const fundingRaw = (v["Основа обучения"] ?? "").trim();
    const funding = parseFunding(fundingRaw);

    if (!name) errors.push(tr("common.admin_import.ne_zapolneno_fio"));
    else if (name.split(" ").length < 2)
      errors.push(tr("common.admin_import.v_fio_nuzhny_hotya_by"));

    if (!email) errors.push(tr("common.admin_import.ne_zapolnen_email"));
    else if (!EMAIL_RE.test(email)) errors.push(tr("common.admin_import.nevernyy_email", { email }));
    else {
      const dup = emailSeen(email, raw.row);
      if (dup !== undefined) errors.push(tr("common.admin_import.email_povtoryaetsya_stroka", { dup }));
      const taken = ctx.students.find((s) => s.email.toLowerCase() === email);
      if (taken)
        errors.push(
          tr("common.admin_import.email_uzhe_est_v_baze", { id: taken.id, value: valueLabel(taken.archivedAt ? tr("common.admin_import.v_arhive") : "") }),
        );
    }

    if (iinRaw) {
      const err = iinError(iinRaw);
      if (err) errors.push(err);
      else {
        const dup = iinSeen(iinRaw, raw.row);
        if (dup !== undefined) errors.push(tr("common.admin_import.iin_povtoryaetsya_stroka", { dup }));
        const taken = ctx.students.find((s) => s.iin === iinRaw);
        if (taken) errors.push(tr("common.admin_import.iin_uzhe_est_v_baze", { id: taken.id }));
      }
    }

    const group = checkGroup(raw, errors);

    const status = (matchValue(statusRaw, STUDENT_STATUSES) ??
      (statusRaw || "Активен")) as StudentStatus;
    if (!STUDENT_STATUSES.includes(status))
      errors.push(
        tr("common.admin_import.status_dopustimo", { statusRaw, join: STUDENT_STATUSES.join(", ") }),
      );

    if (funding === undefined)
      errors.push(
        tr("common.admin_import.osnova_obucheniya_dopustimo_ili_pusto", { fundingRaw, join: FUNDINGS.join(", ") }),
      );

    if (id) errors.push(...idErrors(id, ctx.students, raw.row, idSeen));

    return {
      ...raw,
      errors,
      input: errors.length
        ? null
        : {
            id: id || null,
            name,
            email,
            iin: iinRaw || null,
            group: group!,
            status,
            funding: funding ?? null,
          },
    };
  });
}

export function validateTeachers(
  ctx: ImportContext,
  rows: RawRow[],
): ValidatedRow<TeacherImport>[] {
  const emailSeen = firstSeen();
  const idSeen = firstSeen();
  return rows.map((raw) => {
    const v = raw.values;
    const errors: string[] = [];
    const name = normalizeName(v["ФИО"] ?? "");
    const email = (v["Email"] ?? "").trim().toLowerCase();
    const phone = (v["Телефон"] ?? "").trim();
    const department = normalizeName(v["Кафедра"] ?? "");
    const position = normalizeName(v["Должность"] ?? "");
    const id = normalizeCode(v["ID"] ?? "");
    const statusRaw = (v["Статус"] ?? "").trim();

    if (!name) errors.push(tr("common.admin_import.ne_zapolneno_fio"));
    else if (name.split(" ").length < 2)
      errors.push(tr("common.admin_import.v_fio_nuzhny_hotya_by_2"));

    if (!email) errors.push(tr("common.admin_import.ne_zapolnen_email"));
    else if (!EMAIL_RE.test(email)) errors.push(tr("common.admin_import.nevernyy_email", { email }));
    else {
      const dup = emailSeen(email, raw.row);
      if (dup !== undefined) errors.push(tr("common.admin_import.email_povtoryaetsya_stroka", { dup }));
      const taken = ctx.teachers.find((t) => t.email.toLowerCase() === email);
      if (taken)
        errors.push(
          tr("common.admin_import.email_uzhe_est_v_baze", { id: taken.id, value: valueLabel(taken.archivedAt ? tr("common.admin_import.v_arhive") : "") }),
        );
    }

    if (phone && phone.replace(/\D/g, "").length < 10)
      errors.push(tr("common.admin_import.telefon_nuzhno_ne_menshe_10", { phone }));

    // Кафедра необязательна; указана — из справочника (название — как там)
    const dept = department
      ? findDepartment(ctx.departments, department)?.name
      : "";
    if (dept === undefined)
      errors.push(tr("common.admin_import.kafedry_net_v_spravochnike", { department }));

    const pos = POSITIONS.find(
      (p) => p.toLowerCase() === position.toLowerCase(),
    );
    if (!position) errors.push(tr("common.admin_import.ne_ukazana_dolzhnost"));
    else if (!pos) errors.push(tr("common.admin_import.dolzhnosti_net_v_spravochnike", { position }));

    const subjectIds: string[] = [];
    for (const title of (v["Дисциплины"] ?? "")
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const subject = ctx.subjects.find(
        (s) => s.name.toLowerCase() === title.toLowerCase(),
      );
      if (subject) subjectIds.push(subject.id);
      else errors.push(tr("common.admin_import.discipliny_net_v_spravochnike", { title }));
    }

    const status = (matchValue(statusRaw, TEACHER_STATUSES) ??
      (statusRaw || "Активен")) as TeacherStatus;
    if (!TEACHER_STATUSES.includes(status))
      errors.push(
        tr("common.admin_import.status_dopustimo", { statusRaw, join: TEACHER_STATUSES.join(", ") }),
      );

    if (id) errors.push(...idErrors(id, ctx.teachers, raw.row, idSeen));

    return {
      ...raw,
      errors,
      input: errors.length
        ? null
        : {
            id: id || null,
            name,
            email,
            phone,
            department: dept!,
            position: pos!,
            subjectIds: [...new Set(subjectIds)],
            status,
          },
    };
  });
}

export function validateImport(
  ctx: ImportContext,
  kind: ImportKind,
  rows: RawRow[],
  options: NewGroupOptions = {},
): ValidatedRow<StudentImport | TeacherImport>[] {
  return kind === "students"
    ? validateStudents(ctx, rows, options)
    : validateTeachers(ctx, rows);
}

// ─── Импорт групп ───────────────────────────────────────────────────────────

export type GroupImport = {
  id: string;
  course: number;
  specialtyId: string | null;
  studyForm: StudyForm | null;
  curatorId: string | null;
};

/**
 * Строки файла групп: код (свободен в учреждении и не повторяется в файле),
 * курс из COURSES, специальность — код или название из справочника
 * (необязательно), форма обучения (STUDY_FORMS, необязательно), куратор —
 * ID или email работающего преподавателя.
 */
export function validateGroups(
  ctx: ImportContext,
  rows: RawRow[],
): ValidatedRow<GroupImport>[] {
  const codeSeen = firstSeen();
  return rows.map((raw) => {
    const v = raw.values;
    const errors: string[] = [];
    const id = normalizeGroupCode(v["Группа"] ?? "");
    const courseRaw = v["Курс"] ?? "";
    const course = parseCourse(courseRaw);
    const specialtyRaw = normalizeName(v["Специальность"] ?? "");
    const curatorRaw = (v["Куратор"] ?? "").trim();
    const studyFormRaw = (v["Форма обучения"] ?? "").trim();
    const studyForm = parseStudyForm(studyFormRaw);

    if (!id) errors.push(tr("common.admin_import.ne_ukazana_gruppa"));
    else {
      const err = groupCodeError(ctx.groups, id);
      if (err) errors.push(err);
      else {
        const dup = codeSeen(id, raw.row);
        if (dup !== undefined)
          errors.push(tr("common.admin_import.gruppa_povtoryaetsya_stroka", { dup }));
      }
    }

    if (course === null) errors.push(tr("common.admin_import.ne_ukazan_kurs"));
    else if (Number.isNaN(course)) errors.push(courseRangeError(courseRaw));

    let curatorId: string | null = null;
    if (curatorRaw) {
      const key = curatorRaw.toLowerCase();
      const curator = ctx.teachers.find(
        (t) => sameCode(t.id, curatorRaw) || t.email.toLowerCase() === key,
      );
      if (!curator)
        errors.push(tr("common.admin_import.kurator_ne_nayden_sredi_prepodavateley", { curatorRaw }));
      else if (curator.archivedAt)
        errors.push(tr("common.admin_import.kurator_v_arhive", { id: curator.id }));
      else curatorId = curator.id;
    }

    const specialty = specialtyRaw
      ? findSpecialty(ctx.specialties, specialtyRaw)
      : undefined;
    if (specialtyRaw && !specialty)
      errors.push(tr("common.admin_import.specialnosti_net_v_spravochnike", { specialtyRaw }));
    if (studyForm === undefined)
      errors.push(
        tr("common.admin_import.forma_obucheniya_dopustimo_ili_pusto", { studyFormRaw, join: STUDY_FORMS.join(", ") }),
      );

    return {
      ...raw,
      errors,
      input: errors.length
        ? null
        : {
            id,
            course: course!,
            specialtyId: specialty?.id ?? null,
            studyForm: studyForm ?? null,
            curatorId,
          },
    };
  });
}

export type GroupImportReport = {
  added: { row: number; id: string }[];
  skipped: { row: number; id: string; reasons: string[] }[];
};

// ─── Импорт специальностей ──────────────────────────────────────────────────

/** Что нужно знать о справочниках для проверки специальностей. */
export type SpecialtyImportContext = {
  specialties: Pick<Specialty, "id" | "code" | "name" | "level">[];
  departments: { id: string; name: string }[];
};

/**
 * Строки файла специальностей: название, уровень и срок обязательны,
 * код и кафедра — нет; код и название (на уровне) не повторяются ни в
 * базе, ни в файле — specialtyErrors(), как check и индексы в базе.
 */
export function validateSpecialties(
  ctx: SpecialtyImportContext,
  rows: RawRow[],
): ValidatedRow<SpecialtyInput>[] {
  const codeSeen = firstSeen();
  const nameSeen = firstSeen();
  return rows.map((raw) => {
    const v = raw.values;
    const errors: string[] = [];
    const code = normalizeSpecialtyText(v["Код"] ?? "");
    const name = normalizeSpecialtyText(v["Специальность"] ?? "");
    const levelRaw = (v["Уровень"] ?? "").trim();
    const durationRaw = (v["Срок обучения"] ?? "").trim();
    const departmentRaw = normalizeName(v["Кафедра"] ?? "");

    const level = parseLevel(levelRaw);
    if (!levelRaw) errors.push(tr("common.admin_import.ne_ukazan_uroven"));
    else if (!level)
      errors.push(
        tr("common.admin_import.uroven_dopustimo", { levelRaw, join: SPECIALTY_LEVELS.join(", ") }),
      );
    const duration = parseDuration(durationRaw);
    if (duration === null) errors.push(tr("common.admin_import.ne_ukazan_srok_obucheniya"));
    else if (Number.isNaN(duration))
      errors.push(
        tr("common.admin_import.srok_naprimer_4_goda_ili", { durationRaw, DURATION_MIN, value: DURATION_MAX / 12 }),
      );
    const department = departmentRaw
      ? findDepartment(ctx.departments, departmentRaw)
      : undefined;
    if (departmentRaw && !department)
      errors.push(tr("common.admin_import.kafedry_net_v_spravochnike_2", { departmentRaw }));

    const input: SpecialtyInput = {
      code,
      name,
      departmentId: department?.id ?? null,
      level: level ?? "Бакалавриат",
      durationMonths: Number.isNaN(duration) ? null : duration,
    };
    const fields = specialtyErrors(ctx.specialties, ctx.departments, input);
    if (fields.name) errors.push(fields.name);
    if (fields.code) errors.push(fields.code);
    if (code && !fields.code) {
      const dup = codeSeen(code, raw.row);
      if (dup !== undefined) errors.push(tr("common.admin_import.kod_povtoryaetsya_stroka", { dup }));
    }
    if (name && !fields.name && level) {
      const dup = nameSeen(`${valueLabel(level)}:${name}`, raw.row);
      if (dup !== undefined)
        errors.push(tr("common.admin_import.specialnost_povtoryaetsya_stroka", { dup }));
    }
    return { ...raw, errors, input: errors.length ? null : input };
  });
}

export type SpecialtyImportReport = {
  added: { row: number; name: string }[];
  skipped: { row: number; name: string; reasons: string[] }[];
};

// ─── Приглашения и отчёт ───────────────────────────────────────────────────

export type InviteStatus = "sent" | "resent" | "active" | "demo" | "error";

export type InviteResult = {
  id: string;
  email: string;
  status: InviteStatus;
  /** Причина ошибки — по-русски */
  message?: string;
};

export function inviteText(r: InviteResult) {
  switch (r.status) {
    case "sent":
      return tr("common.admin_import.priglashenie_otpravleno_na", { email: r.email });
    case "resent":
      return tr("common.admin_import.priglashenie_povtorno_otpravleno_na", { email: r.email });
    case "active":
      return tr("common.admin_import.u_uzhe_est_aktivnyy_akkaunt", { email: r.email });
    case "demo":
      return tr("common.admin_import.v_demo_rezhime_pisma_ne");
    case "error":
      return tr("common.admin_import.priglashenie_ne_otpravleno", { value: r.message ?? tr("common.admin_import.neizvestnaya_oshibka") });
  }
}

export type ImportReport = {
  kind: ImportKind;
  added: {
    row: number;
    id: string;
    name: string;
    invite: InviteResult;
    /** Добавлен, но не полностью (например, без дисциплин) */
    note?: string;
  }[];
  skipped: { row: number; name: string; email: string; reasons: string[] }[];
  /** Созданные импортом группы (только студенты) */
  groups?: string[];
};
