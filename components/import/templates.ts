import { downloadWorkbook } from "@/components/ui/bulk-bar";
import {
  DEPARTMENTS,
  IMPORT_COLUMNS,
  POSITIONS,
  STUDENT_STATUSES,
  TEACHER_STATUSES,
  type Database,
  type ImportKind,
  type ImportReport,
} from "@/lib/data";
import type { Cell } from "@/lib/xlsx";

/** Колонки «как текст», чтобы Excel не съедал ведущие нули. */
const TEXT_COLUMNS: Record<ImportKind, string[]> = {
  students: ["ID", "ИИН"],
  teachers: ["ID", "Телефон"],
};

const textColumns = (kind: ImportKind) =>
  TEXT_COLUMNS[kind].map((c) =>
    (IMPORT_COLUMNS[kind] as readonly string[]).indexOf(c),
  );

/** Справочник рядом: столбцы разной длины на одном листе. */
function lookupSheet(columns: [string, string[]][]) {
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
        ["Программа", db.groups.map((g) => g.program)],
        ["Статус", [...STUDENT_STATUSES]],
        [
          "Подсказка",
          [
            "Обязательно: ФИО, Email, Группа",
            "ID — оставьте пустым, выдаст система",
            "ИИН — 12 цифр, необязательно",
            "Курс — можно не заполнять (берётся из группы)",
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
        ["Кафедра", DEPARTMENTS],
        ["Должность", POSITIONS],
        ["Дисциплины", db.subjects.map((s) => s.name)],
        ["Статус", [...TEACHER_STATUSES]],
        [
          "Подсказка",
          [
            "Обязательно: ФИО, Email, Кафедра, Должность",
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
