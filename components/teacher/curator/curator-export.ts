/**
 * «Скачать Excel» кураторской группы: студенты с контактами, успеваемость по
 * дисциплинам, посещаемость, оплата (если куратору видны планы). Только то,
 * что куратору и так показывает раздел «Моя группа». Подгружается по кнопке.
 */
import {
  academicYear,
  activeTerm,
  almatyDate,
  fundingText,
  groupLine,
  passScore,
  semesterLabel,
  type Database,
  type Group,
} from "@/lib/data";
import { paymentsApi } from "@/lib/data/payments-api";
import { groupPayments, type StudentContact, type StudentProgress } from "@/lib/curator/data";
import { downloadWorkbook } from "@/components/ui/bulk-bar";
import { valueLabel } from "@/lib/i18n/values";
import { tr } from "@/lib/i18n";
import type { Cell, Sheet } from "@/lib/xlsx";
import { filePart } from "../report-export";

const num = (v: number | null): Cell => (v === null ? "" : Math.round(v * 10) / 10);

export async function downloadCuratorWorkbook({
  db,
  group,
  progress,
  contacts,
}: {
  db: Database;
  group: Group;
  progress: StudentProgress[];
  contacts: StudentContact[];
}) {
  const today = almatyDate(new Date().toISOString());
  const line = groupLine(db, group.id);
  const term = semesterLabel(activeTerm());
  const preamble = (title: string) => [
    { text: db.institution.name || "", title: false },
    { text: title, title: true },
    { text: line },
    { text: tr("teacher.curator.xlsx_date", { date: today }) },
  ].filter((p) => p.text);
  const byId = new Map(contacts.map((c) => [c.studentId, c]));
  const students = progress.map((p) => p.student);

  const sheets: Sheet[] = [
    {
      name: tr("teacher.curator.part_students"),
      preamble: preamble(tr("teacher.curator.xlsx_students")),
      header: [
        tr("teacher.curator.col_student"),
        "ID",
        tr("teacher.curator.col_status"),
        tr("teacher.curator.col_funding"),
        tr("teacher.curator.login_email"),
        tr("teacher.curator.phone"),
        tr("teacher.curator.contact_email"),
      ],
      textColumns: [1, 5],
      rows: students.map((s) => [
        s.name,
        s.id,
        valueLabel(s.status),
        s.funding ? valueLabel(fundingText(s.funding)) : "",
        s.email,
        byId.get(s.id)?.phone ?? "",
        byId.get(s.id)?.email ?? "",
      ]),
    },
  ];

  // Успеваемость: строка — студент × дисциплина
  sheets.push({
    name: tr("teacher.curator.part_progress"),
    preamble: preamble(`${tr("teacher.curator.xlsx_progress")} · ${term}`),
    header: [
      tr("teacher.curator.col_student"),
      tr("teacher.curator.col_subject"),
      tr("teacher.curator.rk1"),
      tr("teacher.curator.rk2"),
      tr("teacher.curator.exam"),
      tr("teacher.curator.col_final"),
      tr("teacher.curator.col_attendance"),
    ],
    danger: { columns: [2, 3, 4, 5], below: passScore() },
    rows: progress.flatMap((p) =>
      p.results.map((r) => [
        p.student.name,
        r.subject,
        num(r.rk1),
        num(r.rk2),
        num(r.exam),
        num(r.final),
        r.total ? Math.floor((r.attended / r.total) * 100) : "",
      ]),
    ),
  });

  sheets.push({
    name: tr("teacher.curator.xlsx_attendance_sheet"),
    preamble: preamble(`${tr("teacher.curator.xlsx_attendance")} · ${term}`),
    header: [
      tr("teacher.curator.col_student"),
      tr("teacher.curator.marked"),
      tr("teacher.curator.attended"),
      tr("teacher.curator.late"),
      tr("teacher.curator.col_absent"),
      tr("teacher.curator.col_attendance"),
      tr("teacher.curator.col_risk"),
    ],
    rows: progress.map((p) => [
      p.student.name,
      p.attendance.total,
      p.attendance.attended,
      p.attendance.late,
      p.attendance.absent,
      p.attendance.total ? p.attendance.percent : "",
      p.risk
        .map((r) => (r === "grade" ? tr("teacher.curator.risk_grade") : tr("teacher.curator.risk_attendance")))
        .join(", "),
    ]),
  });

  // Оплата — если планы куратору доступны (иначе лист не добавляется)
  try {
    const ids = new Set(students.map((s) => s.id));
    const [plans, payments] = await Promise.all([paymentsApi.listPlans(), paymentsApi.listPayments()]);
    const year = academicYear();
    const rows = groupPayments(
      students,
      plans.filter((p) => ids.has(p.studentId)),
      payments.filter((p) => ids.has(p.studentId)),
      year,
      today,
    );
    if (rows.length)
      sheets.push({
        name: tr("teacher.curator.part_payments"),
        preamble: preamble(tr("teacher.curator.payments_year", { from: year, to: year + 1 })),
        header: [
          tr("teacher.curator.col_student"),
          tr("teacher.curator.col_due"),
          tr("teacher.curator.col_paid"),
          tr("teacher.curator.col_left"),
          tr("teacher.curator.col_overdue"),
        ],
        rows: rows.map(({ student, summary }) => [
          student.name,
          summary?.due ?? "",
          summary?.paid ?? "",
          summary?.remaining ?? "",
          summary?.overdueAmount ?? "",
        ]),
      });
  } catch {
    // без листа оплаты
  }

  downloadWorkbook(`${filePart(tr("teacher.curator.xlsx_file"))}_${filePart(group.id)}`, sheets);
}
