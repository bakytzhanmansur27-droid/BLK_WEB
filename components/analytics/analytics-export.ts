import {
  almatyDate,
  ANALYTICS_MODE_LABEL,
  attendanceMin,
  attendancePercent,
  institution,
  isAtRisk,
  passScore,
  qualityScore,
  subjectName,
  type AnalyticsKpis,
  type AnalyticsMode,
  type BarDatum,
  type Database,
  type RiskRow,
  type StudentSummary,
  type TeacherActivity,
} from "@/lib/data";
import { buildWorkbook, XLSX_MIME, type Cell } from "@/lib/xlsx";
import { download, filePart } from "@/components/teacher/report-export";
import { formatDateTime } from "@/components/teacher/reports-data";

export type AnalyticsExport = {
  db: Database;
  mode: AnalyticsMode;
  /** «Семестр: 1 (…) · Период: … · Группа: … · Дисциплина: …» */
  filterText: string;
  /** Группа фильтра или «all» — для имени файла */
  group: string;
  kpis: AnalyticsKpis;
  summaries: StudentSummary[];
  groups: BarDatum[];
  subjects: BarDatum[];
  teachers: TeacherActivity[];
  risks: RiskRow[];
};

const orDash = (v: number | null, suffix = "") =>
  v === null ? "нет данных" : `${v}${suffix}`;

export function riskReason(r: RiskRow) {
  return [
    r.lowScore && `балл ниже ${passScore()}`,
    r.lowAttendance && `посещаемость ниже ${attendanceMin()}%`,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * Книга .xlsx: «Сводка» (фильтры, пороги, KPI, группы), «Дисциплины»,
 * «Преподаватели», «Группы риска». Баллы ниже проходного — красным,
 * посещаемость ниже порога — жёлтым.
 */
export function analyticsWorkbook(x: AnalyticsExport) {
  const name = institution().name.trim();
  const pass = passScore();
  const forecast = x.mode === "current";
  const scoreWord = forecast ? "текущий средний" : "итог";
  const preamble = [
    ...(name ? [{ text: name }] : []),
    { text: "Аналитика успеваемости", title: true },
    { text: x.filterText },
    {
      text: `Баллы: ${ANALYTICS_MODE_LABEL[x.mode].toLowerCase()}${
        forecast ? " (прогноз по текущим баллам)" : ""
      }`,
    },
    {
      text: `Пороги: проходной балл ${pass}, качество от ${qualityScore()}, посещаемость от ${attendanceMin()}%`,
    },
    {
      text: `Студентов: ${orDash(x.kpis.students)} · средний балл: ${orDash(x.kpis.average)} · успеваемость: ${orDash(x.kpis.passRate, "%")} · качество: ${orDash(x.kpis.quality, "%")} · посещаемость: ${orDash(x.kpis.attendance, "%")} · ${forecast ? "в зоне риска" : "должников"}: ${orDash(x.kpis.debtors)}`,
    },
    { text: `Дата выгрузки: ${formatDateTime(new Date().toISOString())}` },
  ];

  const groupRows: Cell[][] = x.groups.map((g) => {
    const list = x.summaries.filter((s) => s.student.group === g.id);
    const attended = list.reduce((a, s) => a + s.attended, 0);
    const total = list.reduce((a, s) => a + s.total, 0);
    return [
      g.label,
      list.length,
      g.value,
      total ? attendancePercent(attended, total) : null,
      list.filter(isAtRisk).length,
    ];
  });

  const bytes = buildWorkbook([
    {
      name: "Сводка",
      preamble,
      header: [
        "Группа",
        "Студентов",
        `Средний балл (${scoreWord})`,
        "Посещаемость, %",
        forecast ? "В зоне риска" : "Должников",
      ],
      rows: groupRows,
      footer: [
        [
          "Итого",
          x.kpis.students ?? 0,
          x.kpis.average,
          x.kpis.attendance,
          x.kpis.debtors,
        ],
      ],
      danger: { columns: [2], below: pass },
    },
    {
      name: "Дисциплины",
      preamble,
      header: ["Дисциплина", `Средний балл (${scoreWord})`, "Оценок"],
      rows: x.subjects.map((s) => [s.label, s.value, s.count]),
      danger: { columns: [1], below: pass },
    },
    {
      name: "Преподаватели",
      preamble,
      header: [
        "Преподаватель",
        "Пар по расписанию",
        "Отмечено пар",
        "По QR",
        "Вручную",
        "Заполненность журнала, %",
        "Тестов",
        "Проверено работ",
        "Ждут проверки",
      ],
      rows: x.teachers.map((t) => [
        t.name,
        t.expected,
        t.marked,
        t.qr,
        t.manual,
        t.fill,
        t.tests,
        t.reviewed,
        t.pending,
      ]),
    },
    {
      name: "Группы риска",
      preamble,
      header: [
        "№",
        "Студент",
        "ID",
        "Группа",
        "Проблемная дисциплина",
        forecast ? "Текущий балл" : "Итог",
        "Посещаемость, %",
        "Причина",
      ],
      rows: x.risks.map((r, i) => [
        i + 1,
        r.student.name,
        r.student.id,
        r.student.group,
        r.subjectId ? subjectName(x.db, r.subjectId) : null,
        r.score,
        r.attendance,
        riskReason(r),
      ]),
      footer: [[null, `Всего: ${x.risks.length}`]],
      textColumns: [2],
      danger: { columns: [5], below: pass },
      warn: x.risks.flatMap((r, i) =>
        r.lowAttendance ? [[i, 6] as [number, number]] : [],
      ),
    },
  ]);

  const filename = `${[
    "Аналитика",
    x.group === "all" ? "Все_группы" : x.group,
    almatyDate(new Date().toISOString()),
  ]
    .map(filePart)
    .join("_")}.xlsx`;
  download(
    new Blob([bytes.buffer as ArrayBuffer], { type: XLSX_MIME }),
    filename,
  );
  return filename;
}
