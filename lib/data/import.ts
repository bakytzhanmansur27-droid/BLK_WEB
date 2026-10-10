/**
 * Импорт студентов и преподавателей из Excel/CSV: колонки шаблона, разбор
 * шапки и проверка строк. Чистые функции — одни и те же в браузере
 * (предпросмотр) и на сервере (повторная проверка перед записью).
 */
import {
  DEPARTMENTS,
  POSITIONS,
  STUDENT_STATUSES,
  TEACHER_STATUSES,
  type StudentStatus,
  type TeacherStatus,
} from "./types";
import { findGroupByCode, normalizeGroupCode } from "./groups";

export type ImportKind = "students" | "teachers";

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
} as const satisfies Record<ImportKind, readonly string[]>;

/** Без этих колонок файл не принимается. */
export const REQUIRED_COLUMNS: Record<ImportKind, string[]> = {
  students: ["ФИО", "Email", "Группа"],
  teachers: ["ФИО", "Email", "Кафедра", "Должность"],
};

/** Какие колонки показывать в предпросмотре (служебные — нет). */
export const PREVIEW_COLUMNS: Record<ImportKind, string[]> = {
  students: ["ID", "ФИО", "Email", "ИИН", "Группа", "Курс", "Статус"],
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
  телефон: "Телефон",
  кафедра: "Кафедра",
  должность: "Должность",
  дисциплины: "Дисциплины",
  предметы: "Дисциплины",
};

function canonicalColumn(header: string, kind: ImportKind) {
  const key = header.trim().toLowerCase().replace(/\s+/g, " ");
  const known = (IMPORT_COLUMNS[kind] as readonly string[]).find(
    (c) => c.toLowerCase() === key,
  );
  return known ?? ALIASES[key] ?? null;
}

/** Строка файла: номер как в Excel (с учётом шапки) и значения по колонкам. */
export type RawRow = { row: number; values: Record<string, string> };

export type ParsedTable =
  { ok: true; rows: RawRow[] } | { ok: false; error: string };

/** Таблица из файла → строки по колонкам шаблона. */
export function parseTable(table: string[][], kind: ImportKind): ParsedTable {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim()));
  if (headerIndex < 0) return { ok: false, error: "Файл пустой" };
  const columns = table[headerIndex].map((h) => canonicalColumn(h, kind));
  const missing = REQUIRED_COLUMNS[kind].filter((c) => !columns.includes(c));
  if (missing.length)
    return {
      ok: false,
      error: `Нет колонок: ${missing.join(", ")}. Скачайте шаблон для ${
        kind === "students" ? "студентов" : "преподавателей"
      } и заполните его`,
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
    return { ok: false, error: "В файле нет строк с данными — только шапка" };
  return { ok: true, rows };
}

// ─── Проверки ──────────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDENT_ID_RE = /^ST-\d{5}$/;
const TEACHER_ID_RE = /^T-\d{3}$/;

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
export function iinError(iin: string): string | null {
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(iin))
    return "Excel сократил ИИН до вида 1.2E+11 — задайте столбцу формат «Текст» и введите заново";
  if (!/^\d{12}$/.test(iin)) return "ИИН — это 12 цифр";
  const d = [...iin].map(Number);
  const month = d[2] * 10 + d[3];
  const day = d[4] * 10 + d[5];
  if (month < 1 || month > 12 || day < 1 || day > 31)
    return "В ИИН неверная дата рождения";
  if (d[6] < 1 || d[6] > 6) return "В ИИН неверная 7-я цифра (век и пол)";
  const sum = (weights: number[]) =>
    weights.reduce((a, w, i) => a + w * d[i], 0) % 11;
  let control = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (control === 10) control = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
  if (control === 10 || control !== d[11])
    return "ИИН недействителен: не сходится контрольная цифра";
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
};

export type StudentImport = {
  /** Пусто — id выдаст система */
  id: string | null;
  name: string;
  email: string;
  iin: string | null;
  group: string;
  status: StudentStatus;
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

export function validateStudents(
  ctx: ImportContext,
  rows: RawRow[],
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
    const groupCode = normalizeGroupCode(v["Группа"] ?? "");
    const id = (v["ID"] ?? "").trim().toUpperCase();
    const statusRaw = (v["Статус"] ?? "").trim();

    if (!name) errors.push("Не заполнено ФИО");
    else if (name.split(" ").length < 2)
      errors.push("В ФИО нужны хотя бы имя и фамилия");

    if (!email) errors.push("Не заполнен email");
    else if (!EMAIL_RE.test(email)) errors.push(`Неверный email «${email}»`);
    else {
      const dup = emailSeen(email, raw.row);
      if (dup !== undefined) errors.push(`Email повторяется (строка ${dup})`);
      const taken = ctx.students.find((s) => s.email.toLowerCase() === email);
      if (taken)
        errors.push(
          `Email уже есть в базе: ${taken.id}${taken.archivedAt ? " (в архиве)" : ""}`,
        );
    }

    if (iinRaw) {
      const err = iinError(iinRaw);
      if (err) errors.push(err);
      else {
        const dup = iinSeen(iinRaw, raw.row);
        if (dup !== undefined) errors.push(`ИИН повторяется (строка ${dup})`);
        const taken = ctx.students.find((s) => s.iin === iinRaw);
        if (taken) errors.push(`ИИН уже есть в базе: ${taken.id}`);
      }
    }

    // Регистр и лишние пробелы не важны: «по-21» → «ПО-21» из базы
    const group = findGroupByCode(ctx.groups, groupCode);
    if (!groupCode) errors.push("Не указана группа");
    else if (!group) errors.push(`Группы «${groupCode}» нет в системе`);
    const course = (v["Курс"] ?? "").trim();
    if (group && course && Number(course) !== group.course)
      errors.push(
        `Курс ${course} не совпадает с курсом группы (${group.course})`,
      );

    const status = (statusRaw || "Активен") as StudentStatus;
    if (!STUDENT_STATUSES.includes(status))
      errors.push(
        `Статус «${statusRaw}» — допустимо: ${STUDENT_STATUSES.join(", ")}`,
      );

    if (id) {
      if (!STUDENT_ID_RE.test(id))
        errors.push(`ID «${id}» — формат ST-24001 (или оставьте пустым)`);
      else {
        const dup = idSeen(id, raw.row);
        if (dup !== undefined) errors.push(`ID повторяется (строка ${dup})`);
        if (ctx.students.some((s) => s.id === id))
          errors.push(`ID ${id} уже занят`);
      }
    }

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
            group: group!.id,
            status,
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
    const id = (v["ID"] ?? "").trim().toUpperCase();
    const statusRaw = (v["Статус"] ?? "").trim();

    if (!name) errors.push("Не заполнено ФИО");
    else if (name.split(" ").length < 2)
      errors.push("В ФИО нужны хотя бы фамилия и имя");

    if (!email) errors.push("Не заполнен email");
    else if (!EMAIL_RE.test(email)) errors.push(`Неверный email «${email}»`);
    else {
      const dup = emailSeen(email, raw.row);
      if (dup !== undefined) errors.push(`Email повторяется (строка ${dup})`);
      const taken = ctx.teachers.find((t) => t.email.toLowerCase() === email);
      if (taken)
        errors.push(
          `Email уже есть в базе: ${taken.id}${taken.archivedAt ? " (в архиве)" : ""}`,
        );
    }

    if (phone && phone.replace(/\D/g, "").length < 10)
      errors.push(`Телефон «${phone}» — нужно не меньше 10 цифр`);

    const dept = DEPARTMENTS.find(
      (d) => d.toLowerCase() === department.toLowerCase(),
    );
    if (!department) errors.push("Не указана кафедра");
    else if (!dept) errors.push(`Кафедры «${department}» нет в справочнике`);

    const pos = POSITIONS.find(
      (p) => p.toLowerCase() === position.toLowerCase(),
    );
    if (!position) errors.push("Не указана должность");
    else if (!pos) errors.push(`Должности «${position}» нет в справочнике`);

    const subjectIds: string[] = [];
    for (const title of (v["Дисциплины"] ?? "")
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const subject = ctx.subjects.find(
        (s) => s.name.toLowerCase() === title.toLowerCase(),
      );
      if (subject) subjectIds.push(subject.id);
      else errors.push(`Дисциплины «${title}» нет в справочнике`);
    }

    const status = (statusRaw || "Активен") as TeacherStatus;
    if (!TEACHER_STATUSES.includes(status))
      errors.push(
        `Статус «${statusRaw}» — допустимо: ${TEACHER_STATUSES.join(", ")}`,
      );

    if (id) {
      if (!TEACHER_ID_RE.test(id))
        errors.push(`ID «${id}» — формат T-013 (или оставьте пустым)`);
      else {
        const dup = idSeen(id, raw.row);
        if (dup !== undefined) errors.push(`ID повторяется (строка ${dup})`);
        if (ctx.teachers.some((t) => t.id === id))
          errors.push(`ID ${id} уже занят`);
      }
    }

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
): ValidatedRow<StudentImport | TeacherImport>[] {
  return kind === "students"
    ? validateStudents(ctx, rows)
    : validateTeachers(ctx, rows);
}

/**
 * id для новых записей: ST-26NNN / T-NNN после максимального занятого
 * (учитывая id, заданные в самом файле).
 */
export function assignIds(
  kind: ImportKind,
  taken: string[],
  count: number,
  now = new Date(),
) {
  const max = taken.reduce(
    (acc, id) =>
      Math.max(
        acc,
        Number(kind === "students" ? id.slice(-3) : id.slice(2)) || 0,
      ),
    0,
  );
  const year = String(now.getFullYear()).slice(-2);
  return Array.from({ length: count }, (_, i) =>
    kind === "students"
      ? `ST-${year}${String(max + i + 1).padStart(3, "0")}`
      : `T-${String(max + i + 1).padStart(3, "0")}`,
  );
}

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
      return `Приглашение отправлено на ${r.email}`;
    case "resent":
      return `Приглашение повторно отправлено на ${r.email}`;
    case "active":
      return `У ${r.email} уже есть активный аккаунт — он привязан`;
    case "demo":
      return "В демо-режиме письма не отправляются — подключите Supabase";
    case "error":
      return `Приглашение не отправлено: ${r.message ?? "неизвестная ошибка"}`;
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
};
