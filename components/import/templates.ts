import { filePart } from "@/components/teacher/report-export";
import { downloadWorkbook } from "@/components/ui/bulk-bar";
import {
  academicYearLabel,
  CONTROL_FORMS,
  COURSES,
  CREDITS_MAX,
  CREDITS_MIN,
  DAYS,
  HOURS_PER_CREDIT,
  SEMESTERS,
  FUNDINGS,
  groupSpecialty,
  IMPORT_COLUMNS,
  LESSON_TYPES,
  POSITIONS,
  scheduleExportRows,
  slots,
  SPECIALTY_LEVELS,
  STUDENT_STATUSES,
  TEACHER_STATUSES,
  TUITION_IMPORT_COLUMNS,
  type CurriculumImportReport,
  type Database,
  type GroupImportReport,
  type ImportKind,
  type ImportReport,
  type SpecialtyImportReport,
} from "@/lib/data";
import type { Cell } from "@/lib/xlsx";

/** Колонки «как текст», чтобы Excel не съедал ведущие нули. */
const TEXT_COLUMNS: Record<ImportKind, string[]> = {
  students: ["ID", "ИИН", "Группа"],
  teachers: ["ID", "Телефон"],
};

const textColumns = (kind: ImportKind) =>
  TEXT_COLUMNS[kind].map((c) =>
    (IMPORT_COLUMNS[kind] as readonly string[]).indexOf(c),
  );

/** Справочник рядом: столбцы разной длины на одном листе. */
export function lookupSheet(columns: [string, string[]][]) {
  const height = Math.max(...columns.map(([, values]) => values.length));
  const rows: Cell[][] = Array.from({ length: height }, (_, r) =>
    columns.map(([, values]) => values[r] ?? ""),
  );
  return { name: "Справочник", header: columns.map(([h]) => h), rows };
}

/**
 * Шаблон для импорта: лист с колонками экспорта (ID и служебные колонки
 * можно оставить пустыми) + лист «Справочник» с допустимыми значениями.
 */
export function downloadTemplate(kind: ImportKind, db: Database) {
  const header = [...IMPORT_COLUMNS[kind]];
  if (kind === "students") {
    downloadWorkbook("template-students", [
      { name: "Студенты", header, rows: [], textColumns: textColumns(kind) },
      lookupSheet([
        ["Группа", db.groups.map((g) => `${g.id}`)],
        ["Курс группы", db.groups.map((g) => String(g.course))],
        [
          "Специальность группы",
          db.groups.map((g) => groupSpecialty(db, g.id)?.name ?? ""),
        ],
        ["Статус", [...STUDENT_STATUSES]],
        ["Основа обучения", [...FUNDINGS]],
        [
          "Подсказка",
          [
            "Обязательно: ФИО, Email, Группа",
            "Если группы нет — она будет создана",
            "Курс новой группы — из колонки «Курс» (у всех её студентов один)",
            "ID — оставьте пустым, выдаст система",
            "ИИН — 12 цифр, необязательно",
            "Основа обучения — Грант или Платное, необязательно",
            "Курс существующей группы можно не заполнять",
            "Статус по умолчанию — Активен",
          ],
        ],
      ]),
    ]);
  } else {
    downloadWorkbook("template-teachers", [
      {
        name: "Преподаватели",
        header,
        rows: [],
        textColumns: textColumns(kind),
      },
      lookupSheet([
        ["Кафедра", db.departments.map((d) => d.name)],
        ["Должность", POSITIONS],
        ["Дисциплины", db.subjects.map((s) => s.name)],
        ["Статус", [...TEACHER_STATUSES]],
        [
          "Подсказка",
          [
            "Обязательно: ФИО, Email, Должность",
            "Кафедра — как в справочнике, можно пусто",
            "ID — оставьте пустым, выдаст система",
            "Дисциплины — через запятую, как в справочнике",
            "Пар в неделю — не заполнять (считается по расписанию)",
            "Статус по умолчанию — Активен",
          ],
        ],
      ]),
    ]);
  }
}

/**
 * Шаблон импорта групп: Группа, Курс, Специальность (код или название из
 * справочника), Куратор (ID или email преподавателя) + «Справочник» —
 * курсы, специальности и работающие преподаватели.
 */
export function downloadGroupsTemplate(db: Database) {
  const working = db.teachers.filter((t) => !t.archivedAt);
  downloadWorkbook("template-groups", [
    {
      name: "Группы",
      header: [...IMPORT_COLUMNS.groups],
      rows: [],
      // Код группы, специальности и куратора — как текст: «01», «2-23»,
      // «06130100» Excel не превратит в число/дату и не съест ведущий ноль
      textColumns: [0, 2, 3],
    },
    lookupSheet([
      ["Курс", COURSES.map(String)],
      ["Код специальности", db.specialties.map((s) => s.code)],
      ["Специальность", db.specialties.map((s) => s.name)],
      ["ID преподавателя", working.map((t) => t.id)],
      ["Преподаватель", working.map((t) => t.name)],
      ["Email преподавателя", working.map((t) => t.email)],
      [
        "Подсказка",
        [
          "Обязательно: Группа, Курс",
          `Курс — от ${Math.min(...COURSES)} до ${Math.max(...COURSES)}`,
          "Группа — любое название до 30 символов, не повторяется",
          "Специальность — код или название из справочника, можно пусто",
          "Куратор — ID или email преподавателя, можно пусто",
          "Студентов добавьте импортом студентов",
        ],
      ],
    ]),
  ]);
}

/**
 * Шаблон импорта специальностей: Код, Специальность, Уровень, Срок
 * обучения, Кафедра + «Справочник» — уровни, примеры срока, кафедры.
 */
export function downloadSpecialtiesTemplate(db: Database) {
  downloadWorkbook("template-specialties", [
    {
      name: "Специальности",
      header: [...IMPORT_COLUMNS.specialties],
      rows: [],
      // Код — как текст: «06130100» Excel не превратит в число без нуля
      textColumns: [0],
    },
    lookupSheet([
      ["Уровень", [...SPECIALTY_LEVELS]],
      [
        "Срок обучения",
        ["4 года", "3 г. 10 мес.", "2 г. 10 мес.", "1 г. 10 мес."],
      ],
      ["Кафедра", db.departments.map((d) => d.name)],
      [
        "Подсказка",
        [
          "Обязательно: Специальность, Уровень, Срок обучения",
          "Код — по классификатору (6B06102, 06130100), можно пусто",
          "Срок — «4 года», «3 г. 10 мес.» или число лет",
          "Кафедра — как в справочнике, можно пусто",
          "Код и название не повторяются",
        ],
      ],
    ]),
  ]);
}

/**
 * Шаблон импорта учебного плана: Группа, Семестр, Дисциплина, Кредиты,
 * Часы, Форма контроля, Преподаватель + «Справочник» — группы, дисциплины,
 * формы контроля и работающие преподаватели.
 */
export function downloadCurriculumTemplate(db: Database) {
  const working = db.teachers.filter((t) => !t.archivedAt);
  downloadWorkbook("template-curriculum", [
    {
      name: "Учебный план",
      header: [...IMPORT_COLUMNS.curriculum],
      rows: [],
      // Группа — как текст: «2-23» Excel не превратит в дату
      textColumns: [0],
    },
    lookupSheet([
      ["Группа", db.groups.map((g) => g.id)],
      ["Курс группы", db.groups.map((g) => String(g.course))],
      ["Дисциплина", db.subjects.map((s) => s.name)],
      ["Форма контроля", [...CONTROL_FORMS]],
      ["Преподаватель", working.map((t) => t.name)],
      ["Email преподавателя", working.map((t) => t.email)],
      [
        "Подсказка",
        [
          "Одна строка — дисциплина в плане группы на семестр",
          "Обязательно: Группа, Семестр, Дисциплина, Кредиты",
          `Семестр — номер семестра обучения от ${Math.min(...SEMESTERS)} до ${Math.max(...SEMESTERS)} (курс 1 — семестры 1 и 2)`,
          `Кредиты — от ${CREDITS_MIN} до ${CREDITS_MAX}`,
          `Часы — пусто: кредиты × ${HOURS_PER_CREDIT}`,
          "Дисциплины, которой нет в справочнике, — будет создана",
          "Дисциплина уже есть в плане группы на семестр — обновится",
          "Форма контроля и преподаватель пусто — у существующей не меняются",
          "Преподаватель — ФИО, email или ID (ведущий даёт доступ к журналу группы)",
          "Группа должна существовать (Группы → Импорт из Excel)",
        ],
      ],
    ]),
  ]);
}

/** Ошибки импорта учебного плана в .xlsx. */
export function downloadCurriculumErrors(report: CurriculumImportReport) {
  downloadWorkbook("import-errors-curriculum", [
    {
      name: "Пропущено",
      header: ["Строка файла", "Дисциплина", "Причины"],
      rows: report.skipped.map((s) => [s.row, s.title, s.reasons.join("; ")]),
    },
  ]);
}

/** Ошибки импорта специальностей в .xlsx. */
export function downloadSpecialtyErrors(report: SpecialtyImportReport) {
  downloadWorkbook("import-errors-specialties", [
    {
      name: "Пропущено",
      header: ["Строка файла", "Специальность", "Причины"],
      rows: report.skipped.map((s) => [s.row, s.name, s.reasons.join("; ")]),
    },
  ]);
}

/** Ошибки импорта групп в .xlsx. */
export function downloadGroupErrors(report: GroupImportReport) {
  downloadWorkbook("import-errors-groups", [
    {
      name: "Пропущено",
      header: ["Строка файла", "Группа", "Причины"],
      rows: report.skipped.map((s) => [s.row, s.id, s.reasons.join("; ")]),
    },
  ]);
}

/** Ошибки импорта в .xlsx: пропущенные строки и неотправленные приглашения. */
export function downloadErrors(report: ImportReport) {
  const failedInvites = report.added.filter((a) => a.invite.status === "error");
  downloadWorkbook(`import-errors-${report.kind}`, [
    {
      name: "Пропущено",
      header: ["Строка файла", "ФИО", "Email", "Причины"],
      rows: report.skipped.map((s) => [
        s.row,
        s.name,
        s.email,
        s.reasons.join("; "),
      ]),
    },
    {
      name: "Приглашения",
      header: ["Строка файла", "ID", "ФИО", "Email", "Причина"],
      rows: failedInvites.map((a) => [
        a.row,
        a.id,
        a.name,
        a.invite.email,
        a.invite.message ?? "",
      ]),
    },
  ]);
}

/** Строки расписания (scheduleExportRows) → ячейки в порядке колонок шаблона. */
const scheduleCells = (rows: Record<string, string>[]): Cell[][] =>
  rows.map((r) => IMPORT_COLUMNS.schedule.map((c) => r[c] ?? ""));

/** Справочник расписания: группы, дисциплины, преподаватели, аудитории, звонки. */
function scheduleLookup(db: Database) {
  const working = db.teachers.filter((t) => !t.archivedAt);
  return lookupSheet([
    ["Группа", db.groups.map((g) => g.id)],
    ["Дисциплина", db.subjects.map((s) => s.name)],
    ["ID преподавателя", working.map((t) => t.id)],
    ["Преподаватель", working.map((t) => t.name)],
    ["Email преподавателя", working.map((t) => t.email)],
    ["Аудитория", db.rooms.map((r) => r.name)],
    ["Мест", db.rooms.map((r) => String(r.capacity))],
    ["Пара №", slots().map((_, i) => String(i + 1))],
    ["Начало", slots().map((s) => s.start)],
    ["Конец", slots().map((s) => s.end)],
    ["День недели", DAYS.map((d) => `${d.short} — ${d.full}`)],
    ["Тип занятия", [...LESSON_TYPES]],
    [
      "Подсказка",
      [
        "Одна строка — одна пара",
        "Обязательно: Группа, День недели, Пара № или Начало, Дисциплина, Преподаватель, Аудитория",
        "День — Пн…Сб или полностью",
        "Пара № — номер по звонкам учреждения; можно вместо него время начала",
        "Преподаватель — ID, email или ФИО (должен быть в системе)",
        "Новые дисциплины и аудитории будут созданы после подтверждения",
        "Тип — лекция, практика или лаб; пусто — лекция",
        "Группа должна существовать (Группы → Импорт из Excel)",
      ],
    ],
  ]);
}

/** Шаблон «Расписание»: пустой лист + справочник. */
export function downloadScheduleTemplate(db: Database) {
  downloadWorkbook("template-schedule", [
    {
      name: "Расписание",
      header: [...IMPORT_COLUMNS.schedule],
      rows: [],
      // Группа и аудитория — как текст: «2-23» и «101» Excel не испортит
      textColumns: [0, 6],
    },
    scheduleLookup(db),
  ]);
}

/**
 * Текущее расписание (групп `groups` или всех) в формате шаблона —
 * выгрузить → поправить → загрузить обратно.
 */
export function downloadSchedule(db: Database, groups?: string[]) {
  downloadWorkbook(
    groups?.length === 1 ? `schedule-${filePart(groups[0])}` : "schedule",
    [
      {
        name: "Расписание",
        header: [...IMPORT_COLUMNS.schedule],
        rows: scheduleCells(scheduleExportRows(db, groups)),
        textColumns: [0, 6],
      },
      scheduleLookup(db),
    ],
  );
}

/**
 * Шаблон плана оплаты: строка на студента на платной основе (ID и учебный
 * год уже заполнены), «Сумма», «Скидка», пары «Дата N» / «Сумма N».
 */
export function downloadTuitionTemplate(db: Database, year: number) {
  const paid = db.students
    .filter((s) => s.funding === "Платное" && !s.archivedAt)
    .sort(
      (a, b) =>
        a.group.localeCompare(b.group) || a.name.localeCompare(b.name, "ru"),
    );
  const dateColumns = TUITION_IMPORT_COLUMNS.flatMap((c, i) =>
    c.startsWith("Дата") ? [i] : [],
  );
  downloadWorkbook("template-tuition", [
    {
      name: "Оплата",
      header: [...TUITION_IMPORT_COLUMNS],
      rows: paid.map((s) => [s.id, academicYearLabel(year)]),
      // ID и даты — как текст: Excel не превратит «01.09.2026» в число
      textColumns: [0, 1, ...dateColumns],
    },
    lookupSheet([
      ["Студент (ID)", paid.map((s) => s.id)],
      ["ФИО", paid.map((s) => s.name)],
      ["Группа", paid.map((s) => s.group)],
      [
        "Подсказка",
        [
          "Одна строка — план студента на учебный год",
          "Обязательно: Студент (ID), Учебный год, Сумма",
          "Учебный год — 2026 или 2026–2027 (год начала 1-го семестра)",
          "Сумма — всего к оплате за год, в тенге; Скидка — необязательно",
          "Дата N / Сумма N — платежи графика, дата ДД.ММ.ГГГГ",
          "Сумма платежей = Сумма − Скидка (или без графика)",
          "План на этот год уже есть — заменится целиком",
          "Только студенты на платной основе; строки с ошибками пропускаются",
        ],
      ],
    ]),
  ]);
}
