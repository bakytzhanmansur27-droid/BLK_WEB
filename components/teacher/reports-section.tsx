"use client";

import {
  CalendarCheck,
  FileSpreadsheet,
  FileText,
  History,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { fieldClass } from "@/components/ui/modal";
import { qualityScore, subjectName } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { FEATURES } from "@/lib/features";
import { useCurrentTeacher } from "./data";
import { exportExcel, exportPdf, reportFileName } from "./report-export";
import {
  attendance,
  buildReport,
  performance,
  reportPeriod,
  scopesOf,
  sessionSummary,
  teacherScopes,
  type ReportContext,
  type ReportKind as Kind,
  type ReportScope,
} from "./reports-data";
import { tr, lazyList, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";
type Format = "pdf" | "excel";

type ReportCard = {
  kind: Kind;
  title: string;
  description: string;
  icon: LucideIcon;
  allowAllGroups: boolean;
};

const cards: ReportCard[] = lazyList(() => ([
  {
    kind: "performance",
    title: tr("common.teacher_reports_data.vedomost_uspevaemosti"),
    description: tr("teacher.reports_section.rk1_rk2_ekzamen_i_itogovaya"),
    icon: Trophy,
    allowAllGroups: false,
  },
  {
    kind: "attendance",
    title: tr("teacher.reports_section.zhurnal_poseschaemosti_za_mesyac"),
    description: tr("teacher.reports_section.posescheniya_i_propuski_na_vashih"),
    icon: CalendarCheck,
    allowAllGroups: false,
  },
  {
    kind: "session",
    title: tr("common.teacher_reports_data.itogovyy_otchet_sessii"),
    description: tr("teacher.reports_section.sredniy_ball_uspevaemost_kachestvo_znani"),
    icon: FileText,
    allowAllGroups: true,
  },
]));

type ExportRecord = {
  id: string;
  title: string;
  group: string;
  format: Format;
  time: string;
};

function avg(values: (number | null)[]) {
  const known = values.filter((v): v is number => v !== null);
  return known.length
    ? String(Math.round(known.reduce((a, b) => a + b, 0) / known.length))
    : "—";
}

const percent = (value: string) => (value === "—" ? value : `${value}%`);

function preview(
  ctx: ReportContext,
  kind: Kind,
  scope: ReportScope,
): { label: string; value: string }[] {
  if (kind === "performance") {
    const rows = performance(ctx, scope);
    const finals = rows.flatMap((r) => (r.final === null ? [] : [r.final]));
    return [
      { label: tr("teacher.reports_section.sredniy_itog"), value: avg(finals) },
      {
        label: tr("teacher.reports_section.ocenki_a_b"),
        value: String(finals.filter((f) => f >= qualityScore()).length),
      },
      { label: tr("common.teacher_reports_data.studentov"), value: String(rows.length) },
    ];
  }
  if (kind === "attendance") {
    const rows = attendance(ctx, scope);
    return [
      {
        label: tr("common.teacher_reports_data.poseschaemost_2"),
        value: percent(avg(rows.map((r) => r.percent))),
      },
      {
        label: tr("teacher.reports_section.propuskov"),
        value: String(rows.reduce((a, r) => a + r.missed, 0)),
      },
      {
        label: tr("teacher.reports_section.bez_propuskov"),
        value: String(rows.filter((r) => r.missed === 0).length),
      },
    ];
  }
  const rows = sessionSummary(ctx, scopesOf(ctx, scope.group));
  return [
    { label: tr("common.teacher_reports_data.sredniy_ball"), value: avg(rows.map((r) => r.avg)) },
    { label: tr("teacher.reports_section.uspevaemost"), value: percent(avg(rows.map((r) => r.passRate))) },
    { label: tr("teacher.reports_section.kachestvo"), value: percent(avg(rows.map((r) => r.quality))) },
  ];
}

export function ReportsSection() {
  const db = useDatabase();
  const { id: teacherId, teacher } = useCurrentTeacher();
  const ctx: ReportContext = { db, teacherId };
  // Группы и дисциплины — как teacherSubjectsByGroup() (расписание + учебный план)
  const scopes = teacherScopes(ctx);
  const subjectsOf = (group: string) =>
    scopes.find((g) => g.group === group)?.subjectIds ?? [];
  const first: ReportScope = {
    group: scopes[0]?.group ?? "",
    subjectId: scopes[0]?.subjectIds[0] ?? "",
  };
  const [picked, setPicked] = useState<Record<Kind, ReportScope>>(() => ({
    performance: first,
    attendance: first,
    session: { group: "all", subjectId: "" },
  }));
  /** Выбор карточки; если дисциплины уже нет у группы — первая из её дисциплин. */
  const scopeOf = (kind: Kind): ReportScope => {
    const { group, subjectId } = picked[kind];
    if (kind === "session") return { group, subjectId };
    const ids = subjectsOf(group);
    return {
      group,
      subjectId: ids.includes(subjectId) ? subjectId : (ids[0] ?? ""),
    };
  };
  const [history, setHistory] = useState<ExportRecord[]>([]);

  function handleExport(card: ReportCard, format: Format) {
    const scope = scopeOf(card.kind);
    const report = buildReport(ctx, card.kind, scope);
    let filename = "";
    if (format === "excel") filename = exportExcel(report);
    else exportPdf(report, reportFileName(report), teacher?.name ?? "");

    if (FEATURES.teacherExportHistory)
      setHistory((prev) =>
        [
          {
            id: crypto.randomUUID(),
            title: card.title,
            group:
              scope.group === "all"
                ? tr("teacher.ai_test_wizard.vse_gruppy")
                : card.kind === "session"
                  ? scope.group
                  : `${scope.group} · ${subjectName(db, scope.subjectId)}`,
            format,
            time: new Date().toLocaleTimeString(intlLocale(), {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
          ...prev,
        ].slice(0, 6),
      );
    toast.success(tr("teacher.reports_section.sformirovan", { title: card.title }), {
      description:
        format === "excel"
          ? tr("teacher.reports_section.fayl_sohranen", { filename })
          : tr("teacher.reports_section.v_okne_pechati_vyberite_sohranit"),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          const scope = scopeOf(card.kind);
          const subjectIds =
            card.kind === "session" ? [] : subjectsOf(scope.group);
          // Без группы и дисциплины ведомость и журнал строить не из чего
          const empty = card.kind !== "session" && !scope.subjectId;
          return (
            <section
              key={card.kind}
              className="flex flex-col rounded-2xl border border-blk-border bg-blk-card p-5"
            >
              <div className="flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
                  <Icon className="size-5" />
                </div>
                <div>
                  <h3 className="font-medium">{card.title}</h3>
                  <p className="mt-0.5 text-xs text-blk-muted">
                    {card.description}
                    {card.kind === "attendance" &&
                      !empty &&
                      ` · ${reportPeriod(ctx, scope)}`}
                  </p>
                </div>
              </div>

              <label className="mt-4 flex flex-col gap-1.5">
                <span className="text-xs font-medium text-[#c9c9cf]">
                  {tr("common.value.17z28sn")}
                </span>
                <select
                  value={scope.group}
                  onChange={(e) => {
                    const group = e.target.value;
                    setPicked((prev) => ({
                      ...prev,
                      [card.kind]: {
                        group,
                        subjectId: subjectsOf(group)[0] ?? "",
                      },
                    }));
                  }}
                  className={fieldClass}
                >
                  {card.allowAllGroups && (
                    <option value="all">{tr("teacher.ai_test_wizard.vse_gruppy")}</option>
                  )}
                  {scopes.map((g) => (
                    <option key={g.group}>{g.group}</option>
                  ))}
                </select>
              </label>

              {subjectIds.length > 1 ? (
                <label className="mt-3 flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-[#c9c9cf]">
                    {tr("common.value.1xeg585")}
                  </span>
                  <select
                    value={scope.subjectId}
                    onChange={(e) =>
                      setPicked((prev) => ({
                        ...prev,
                        [card.kind]: {
                          group: scope.group,
                          subjectId: e.target.value,
                        },
                      }))
                    }
                    className={fieldClass}
                  >
                    {subjectIds.map((id) => (
                      <option key={id} value={id}>
                        {subjectName(db, id)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                subjectIds.length === 1 && (
                  <p className="mt-2 truncate text-xs text-blk-muted">
                    {subjectName(db, subjectIds[0])}
                  </p>
                )
              )}

              <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-blk-border bg-[#17171b] p-3">
                {preview(ctx, card.kind, scope).map((s) => (
                  <div key={s.label}>
                    <dt className="text-[11px] text-blk-muted">{s.label}</dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums">
                      {s.value}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="mt-auto grid grid-cols-2 gap-2 pt-5">
                {(
                  [
                    { format: "pdf", label: valueLabel("Скачать PDF"), icon: FileText },
                    {
                      format: "excel",
                      label: valueLabel("Скачать Excel"),
                      icon: FileSpreadsheet,
                    },
                  ] as const
                ).map(({ format, label, icon: BtnIcon }) => (
                  <button
                    key={format}
                    type="button"
                    disabled={empty}
                    onClick={() => handleExport(card, format)}
                    className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      format === "pdf"
                        ? "bg-blk-accent text-[#1a1014] shadow-[0_8px_24px_-12px_color-mix(in_srgb,var(--color-blk-accent)_70%,transparent)] hover:bg-(--blk-accent-hover)"
                        : "border border-blk-border text-[#e4e4e9] hover:border-blk-accent/40 hover:text-blk-accent"
                    }`}
                  >
                    <BtnIcon className="size-4" />
                    {valueLabel(label)}
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {/* Журнала выгрузок преподавателя в базе нет (log_export — только
          админ), а список «этой сессии» пропадает при перезагрузке — скрыт
          (FEATURES.teacherExportHistory) */}
      {FEATURES.teacherExportHistory && (
        <section className="rounded-2xl border border-blk-border bg-blk-card">
          <div className="flex items-center gap-3 border-b border-blk-border px-6 py-4">
            <History className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">{tr("teacher.reports_section.nedavnie_vygruzki")}</h2>
          </div>
          {history.length > 0 ? (
            <ul className="divide-y divide-blk-border">
              {history.map((h) => (
                <li
                  key={h.id}
                  className="flex items-center gap-3 px-6 py-3 text-sm"
                >
                  {h.format === "pdf" ? (
                    <FileText className="size-4 text-blk-accent" />
                  ) : (
                    <FileSpreadsheet className="size-4 text-emerald-300" />
                  )}
                  <span className="flex-1 truncate">
                    {h.title} ·{" "}
                    <span className="text-blk-muted">{h.group}</span>
                  </span>
                  <span className="rounded-md border border-blk-border px-1.5 py-0.5 text-[11px] text-blk-muted uppercase">
                    {h.format === "pdf" ? "PDF" : "XLSX"}
                  </span>
                  <span className="text-xs text-blk-muted tabular-nums">
                    {h.time}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-10 text-center text-sm text-blk-muted">
              {tr("teacher.reports_section.zdes_poyavyatsya_otchety_vygruzhennye_v")}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
