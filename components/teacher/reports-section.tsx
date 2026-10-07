"use client";

import {
  CalendarCheck,
  FileSpreadsheet,
  FileText,
  History,
  LoaderCircle,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { fieldClass } from "@/components/ui/modal";
import { QUALITY_SCORE } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { useCurrentTeacher, useTeacherGroups } from "./data";
import { exportExcel, exportPdf } from "./report-export";
import {
  attendance,
  buildReport,
  performance,
  reportPeriod,
  sessionSummary,
  type ReportContext,
} from "./reports-data";

type Kind = "performance" | "attendance" | "session";
type Format = "pdf" | "excel";

type ReportCard = {
  kind: Kind;
  title: string;
  description: string;
  icon: LucideIcon;
  allowAllGroups: boolean;
  slug: string;
};

const cards: ReportCard[] = [
  {
    kind: "performance",
    title: "Ведомость успеваемости",
    description: "РК1, РК2, экзамен и итоговая оценка по каждому студенту",
    icon: Trophy,
    allowAllGroups: false,
    slug: "vedomost",
  },
  {
    kind: "attendance",
    title: "Журнал посещаемости за месяц",
    description: "Посещения и пропуски на ваших парах",
    icon: CalendarCheck,
    allowAllGroups: false,
    slug: "poseshchaemost",
  },
  {
    kind: "session",
    title: "Итоговый отчет сессии",
    description: "Средний балл, успеваемость, качество знаний и посещаемость",
    icon: FileText,
    allowAllGroups: true,
    slug: "itogi-sessii",
  },
];

type ExportRecord = {
  id: string;
  title: string;
  group: string;
  format: Format;
  time: string;
};

function avg(values: number[]) {
  return values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : 0;
}

function preview(
  ctx: ReportContext,
  kind: Kind,
  group: string,
  allGroups: string[],
): { label: string; value: string }[] {
  if (kind === "performance") {
    const rows = performance(ctx, group);
    const finals = rows.flatMap((r) => (r.final === null ? [] : [r.final]));
    return [
      {
        label: "Средний итог",
        value: finals.length ? String(avg(finals)) : "—",
      },
      {
        label: "Оценки A/B",
        value: String(finals.filter((f) => f >= QUALITY_SCORE).length),
      },
      { label: "Студентов", value: String(rows.length) },
    ];
  }
  if (kind === "attendance") {
    const rows = attendance(ctx, group);
    return [
      { label: "Посещаемость", value: `${avg(rows.map((r) => r.percent))}%` },
      {
        label: "Пропусков",
        value: String(rows.reduce((a, r) => a + r.missed, 0)),
      },
      {
        label: "Без пропусков",
        value: String(rows.filter((r) => r.missed === 0).length),
      },
    ];
  }
  const rows = sessionSummary(ctx, group === "all" ? allGroups : [group]);
  return [
    { label: "Средний балл", value: String(avg(rows.map((r) => r.avg))) },
    { label: "Успеваемость", value: `${avg(rows.map((r) => r.passRate))}%` },
    { label: "Качество", value: `${avg(rows.map((r) => r.quality))}%` },
  ];
}

export function ReportsSection() {
  const db = useDatabase();
  const { id: teacherId, teacher } = useCurrentTeacher();
  const teacherGroupIds = useTeacherGroups().map((g) => g.id);
  const ctx: ReportContext = { db, teacherId };
  const period = reportPeriod(ctx);
  const [groups, setGroups] = useState<Record<Kind, string>>(() => ({
    performance: teacherGroupIds[0] ?? "",
    attendance: teacherGroupIds[0] ?? "",
    session: "all",
  }));
  const [busy, setBusy] = useState<`${Kind}:${Format}` | null>(null);
  const [history, setHistory] = useState<ExportRecord[]>([]);

  function handleExport(card: ReportCard, format: Format) {
    if (busy) return;
    const group = groups[card.kind];
    setBusy(`${card.kind}:${format}`);

    // Небольшая пауза — «формирование» отчета; экспорт идет сразу после нее
    setTimeout(() => {
      const report = buildReport(ctx, card.kind, group, teacherGroupIds);
      const groupLabel = group === "all" ? "vse-gruppy" : group;
      const filename = `${card.slug}_${groupLabel}_${new Date().toISOString().slice(0, 10)}`;

      if (format === "excel") exportExcel(report, filename);
      else exportPdf(report, filename, teacher?.name ?? "");

      setBusy(null);
      setHistory((prev) =>
        [
          {
            id: crypto.randomUUID(),
            title: card.title,
            group: group === "all" ? "Все группы" : group,
            format,
            time: new Date().toLocaleTimeString("ru-RU", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
          ...prev,
        ].slice(0, 6),
      );
      toast.success(`${card.title} сформирован`, {
        description:
          format === "excel"
            ? `Файл ${filename}.csv сохранен`
            : "В окне печати выберите «Сохранить как PDF»",
      });
    }, 600);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          const group = groups[card.kind];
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
                    {card.kind === "attendance" && ` · ${period}`}
                  </p>
                </div>
              </div>

              <label className="mt-4 flex flex-col gap-1.5">
                <span className="text-xs font-medium text-[#c9c9cf]">
                  Группа
                </span>
                <select
                  value={group}
                  onChange={(e) =>
                    setGroups((prev) => ({
                      ...prev,
                      [card.kind]: e.target.value,
                    }))
                  }
                  className={fieldClass}
                >
                  {card.allowAllGroups && (
                    <option value="all">Все группы</option>
                  )}
                  {teacherGroupIds.map((id) => (
                    <option key={id}>{id}</option>
                  ))}
                </select>
              </label>

              <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-blk-border bg-[#17171b] p-3">
                {preview(ctx, card.kind, group, teacherGroupIds).map((s) => (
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
                    { format: "pdf", label: "Скачать PDF", icon: FileText },
                    {
                      format: "excel",
                      label: "Скачать Excel",
                      icon: FileSpreadsheet,
                    },
                  ] as const
                ).map(({ format, label, icon: BtnIcon }) => {
                  const loading = busy === `${card.kind}:${format}`;
                  return (
                    <button
                      key={format}
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => handleExport(card, format)}
                      className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition disabled:cursor-wait disabled:opacity-60 ${
                        format === "pdf"
                          ? "bg-blk-accent text-[#1a1014] shadow-[0_8px_24px_-12px_color-mix(in_srgb,var(--color-blk-accent)_70%,transparent)] hover:bg-(--blk-accent-hover)"
                          : "border border-blk-border text-[#e4e4e9] hover:border-blk-accent/40 hover:text-blk-accent"
                      }`}
                    >
                      {loading ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <BtnIcon className="size-4" />
                      )}
                      {label}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <section className="rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex items-center gap-3 border-b border-blk-border px-6 py-4">
          <History className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">Недавние выгрузки</h2>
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
                  {h.title} · <span className="text-blk-muted">{h.group}</span>
                </span>
                <span className="rounded-md border border-blk-border px-1.5 py-0.5 text-[11px] text-blk-muted uppercase">
                  {h.format === "pdf" ? "PDF" : "CSV"}
                </span>
                <span className="text-xs text-blk-muted tabular-nums">
                  {h.time}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-10 text-center text-sm text-blk-muted">
            Здесь появятся отчеты, выгруженные в этой сессии
          </p>
        )}
      </section>
    </div>
  );
}
