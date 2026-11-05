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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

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
  v === null ? tr("admin.analytics_export.net_dannyh") : `${v}${suffix}`;

export function riskReason(r: RiskRow) {
  return [
    r.lowScore && tr("admin.analytics_export.ball_nizhe", { passScore: passScore() }),
    r.lowAttendance && tr("admin.analytics_export.poseschaemost_nizhe", { attendanceMin: attendanceMin() }),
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
  const scoreWord = forecast ? tr("admin.analytics_export.tekuschiy_sredniy") : tr("admin.analytics_export.itog");
  const preamble = [
    ...(name ? [{ text: name }] : []),
    { text: tr("admin.analytics_export.analitika_uspevaemosti"), title: true },
    { text: x.filterText },
    {
      text: tr("admin.analytics_export.bally", { toLowerCase: ANALYTICS_MODE_LABEL[x.mode].toLowerCase(), value: valueLabel(forecast ? tr("admin.analytics_export.prognoz_po_tekuschim_ballam") : "") }),
    },
    {
      text: tr("admin.analytics_export.porogi_prohodnoy_ball_kachestvo_ot", { pass, qualityScore: qualityScore(), attendanceMin: attendanceMin() }),
    },
    {
      text: tr("admin.analytics_export.studentov_sredniy_ball_uspevaemost_kache", { orDash: orDash(x.kpis.students), orDash2: orDash(x.kpis.average), orDash3: orDash(x.kpis.passRate, "%"), orDash4: orDash(x.kpis.quality, "%"), orDash5: orDash(x.kpis.attendance, "%"), value: valueLabel(forecast ? tr("admin.analytics_export.v_zone_riska") : tr("admin.analytics_export.dolzhnikov")), orDash6: orDash(x.kpis.debtors) }),
    },
    { text: tr("admin.analytics_export.data_vygruzki", { formatDateTime: formatDateTime(new Date().toISOString()) }) },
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
      name: tr("admin.analytics_export.svodka"),
      preamble,
      header: [
        "Группа",
        tr("admin.analytics_export.studentov"),
        tr("admin.analytics_export.sredniy_ball", { scoreWord: valueLabel(scoreWord) }),
        tr("admin.analytics_export.poseschaemost"),
        forecast ? tr("admin.analytics_export.v_zone_riska_2") : tr("admin.analytics_export.dolzhnikov_2"),
      ],
      rows: groupRows,
      footer: [
        [
          tr("admin.analytics_export.itogo"),
          x.kpis.students ?? 0,
          x.kpis.average,
          x.kpis.attendance,
          x.kpis.debtors,
        ],
      ],
      danger: { columns: [2], below: pass },
    },
    {
      name: valueLabel("Дисциплины"),
      preamble,
      header: ["Дисциплина", tr("admin.analytics_export.sredniy_ball", { scoreWord: valueLabel(scoreWord) }), tr("admin.analytics_export.ocenok")],
      rows: x.subjects.map((s) => [s.label, s.value, s.count]),
      danger: { columns: [1], below: pass },
    },
    {
      name: tr("admin.teachers_view.prepodavateli"),
      preamble,
      header: [
        "Преподаватель",
        tr("admin.analytics_export.par_po_raspisaniyu"),
        tr("admin.analytics_export.otmecheno_par"),
        tr("admin.analytics_export.po_qr"),
        tr("admin.analytics_export.vruchnuyu"),
        tr("admin.analytics_export.zapolnennost_zhurnala"),
        tr("admin.analytics_export.testov"),
        tr("admin.analytics_export.provereno_rabot"),
        tr("admin.analytics_export.zhdut_proverki"),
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
      name: tr("admin.analytics_export.gruppy_riska"),
      preamble,
      header: [
        "№",
        tr("common.verify_view.student"),
        "ID",
        "Группа",
        tr("admin.analytics_export.problemnaya_disciplina"),
        forecast ? tr("admin.analytics_export.tekuschiy_ball") : tr("admin.analytics_export.itog_2"),
        tr("admin.analytics_export.poseschaemost"),
        tr("admin.analytics_export.prichina"),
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
      footer: [[null, tr("admin.analytics_export.vsego", { count: x.risks.length })]],
      textColumns: [2],
      danger: { columns: [5], below: pass },
      warn: x.risks.flatMap((r, i) =>
        r.lowAttendance ? [[i, 6] as [number, number]] : [],
      ),
    },
  ]);

  const filename = `${[
    tr("common.titles.analitika"),
    x.group === "all" ? tr("admin.analytics_export.vse_gruppy") : x.group,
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
