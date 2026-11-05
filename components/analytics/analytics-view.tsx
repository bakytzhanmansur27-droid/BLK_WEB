"use client";

import {
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  Info,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  almatyDate,
  ANALYTICS_MODE_LABEL,
  ANALYTICS_PERIOD_LABEL,
  analyticsBase,
  analyticsGroupFilter,
  analyticsKpis,
  attendanceMin,
  averageByGroup,
  averageBySubject,
  currentSemester,
  hasFinals,
  NO_SPECIALTY,
  parseIsoDate,
  passScore,
  qualityScore,
  riskRows,
  RISK_MIN_MARKED,
  compareGroupCodes,
  specialtyLabel,
  studentSummaries,
  subjectName,
  teacherActivity,
  weeklyAttendance,
  type AnalyticsFilter,
  type AnalyticsKpis,
  type AnalyticsMode,
  type AnalyticsPeriod,
  type RiskRow,
  type TeacherActivity,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { Avatar } from "@/components/ui/avatar";
import { selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { useNow } from "@/components/ui/use-now";
import { analyticsWorkbook, riskReason } from "./analytics-export";
import { BarList, ChartEmpty, ColumnChart, WeeklyLineChart } from "./charts";
import { pluralForm, tr, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 10;

const card = "rounded-2xl border border-blk-border bg-blk-card";

const shortDate = (iso: string) =>
  parseIsoDate(iso).toLocaleDateString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** «12 оценок», «1 студент» */
function plural(n: number, forms: [string, string, string]) {
  return `${n} ${pluralForm(n, ...forms)}`;
}

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`${card} min-w-0`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-blk-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-base font-medium">{title}</h2>
          {description && (
            <p className="mt-0.5 text-sm text-blk-muted">{description}</p>
          )}
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function ForecastBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-xs text-amber-300">
      <Info className="size-3" />
      {tr("admin.analytics_view.prognoz_po_tekuschim_ballam")}
    </span>
  );
}

// ─── KPI ───────────────────────────────────────────────────────────────────

function KpiTile({
  label,
  value,
  suffix = "",
  hint,
  tone,
}: {
  label: string;
  value: number | null;
  suffix?: string;
  hint: ReactNode;
  tone?: "danger";
}) {
  return (
    <div className={`${card} min-w-0 p-4`}>
      <p className="text-sm text-blk-muted">{label}</p>
      {value === null ? (
        <p className="mt-2 text-lg text-blk-muted">{tr("admin.analytics_export.net_dannyh")}</p>
      ) : (
        <p
          className={`mt-1 text-3xl font-semibold tracking-tight tabular-nums ${
            tone === "danger" && value > 0 ? "text-[#ff8fae]" : ""
          }`}
        >
          {value}
          {suffix && <span className="text-xl">{suffix}</span>}
        </p>
      )}
      <p className="mt-1 text-xs text-blk-muted">{hint}</p>
    </div>
  );
}

function Kpis({ kpis, mode }: { kpis: AnalyticsKpis; mode: AnalyticsMode }) {
  const forecast = mode === "current";
  const word = forecast ? tr("admin.analytics_view.tekuschih_ballov") : tr("admin.analytics_view.itogov");
  return (
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <KpiTile
        label={tr("admin.analytics_export.studentov")}
        value={kpis.students}
        hint={tr("admin.analytics_view.bez_otchislennyh_i_arhiva")}
      />
      <KpiTile
        label={forecast ? tr("admin.analytics_view.tekuschiy_sredniy") : tr("admin.analytics_view.sredniy_itog")}
        value={kpis.average}
        hint={tr("admin.analytics_view.po_disciplinam_iz", { word: valueLabel(word) })}
      />
      <KpiTile
        label={tr("admin.analytics_view.uspevaemost")}
        value={kpis.passRate}
        suffix="%"
        hint={tr("admin.analytics_view.vse_bally", { passScore: passScore() })}
      />
      <KpiTile
        label={tr("admin.analytics_view.kachestvo")}
        value={kpis.quality}
        suffix="%"
        hint={tr("admin.analytics_view.vse_bally_2", { qualityScore: qualityScore() })}
      />
      <KpiTile
        label={tr("admin.analytics_view.poseschaemost")}
        value={kpis.attendance}
        suffix="%"
        hint={tr("admin.analytics_view.ot_otmechennyh_par")}
      />
      <KpiTile
        label={forecast ? tr("admin.analytics_export.v_zone_riska_2") : tr("admin.analytics_export.dolzhnikov_2")}
        value={kpis.debtors}
        tone="danger"
        hint={
          <>
            {tr("admin.analytics_view.ball", { passScore: passScore(), value: attendanceMin() > 0 && tr("admin.analytics_view.ili_posesch", { attendanceMin: attendanceMin() }) })}
            {forecast && (
              <span className="mt-1 block text-amber-300">{tr("admin.analytics_view.prognoz")}</span>
            )}
          </>
        }
      />
    </div>
  );
}

// ─── Группы риска ──────────────────────────────────────────────────────────

function Percent({ value, low }: { value: number | null; low: boolean }) {
  if (value === null) return <span className="text-blk-muted">—</span>;
  return (
    <span className={`tabular-nums ${low ? "text-amber-300" : ""}`}>
      {value}%
    </span>
  );
}

function Score({ value }: { value: number | null }) {
  if (value === null) return <span className="text-blk-muted">—</span>;
  return (
    <span
      className={`font-medium tabular-nums ${value < passScore() ? "text-[#ff8fae]" : ""}`}
    >
      {value}
    </span>
  );
}

function RiskTable({
  rows,
  mode,
  subject,
}: {
  rows: RiskRow[];
  mode: AnalyticsMode;
  subject: (id: string) => string;
}) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * PAGE_SIZE;
  const pageRows = rows.slice(start, start + PAGE_SIZE);
  const scoreLabel = mode === "final" ? tr("admin.analytics_export.itog_2") : tr("admin.analytics_view.tekuschiy");
  const href = (id: string) => `/students#${encodeURIComponent(id)}`;

  if (!rows.length)
    return (
      <p className="px-5 py-10 text-center text-sm text-blk-muted">
        {tr("admin.analytics_view.studentov_v_zone_riska_net")}
      </p>
    );

  return (
    <>
      {/* Телефон — карточки */}
      <ul className="divide-y divide-blk-border md:hidden">
        {pageRows.map((r) => (
          <li key={r.student.id}>
            <Link
              href={href(r.student.id)}
              className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[#16161a]"
            >
              <Avatar seed={r.student.id} name={r.student.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.student.name}</p>
                <p className="truncate text-xs text-blk-muted">
                  {r.student.group}
                  {r.subjectId && ` · ${subject(r.subjectId)}`}
                </p>
                <p className="mt-1 text-xs">
                  {valueLabel(scoreLabel)}: <Score value={r.score} />
                  <span className="text-blk-muted">{" "}{tr("admin.analytics_view.posesch")}{" "}</span>
                  <Percent value={r.attendance} low={r.lowAttendance} />
                </p>
              </div>
              <ChevronRight className="size-4 shrink-0 text-blk-muted" />
            </Link>
          </li>
        ))}
      </ul>

      {/* Планшет и ПК — таблица */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-blk-border text-left text-xs text-blk-muted">
              <th className="px-5 py-3 font-medium">{tr("common.verify_view.student")}</th>
              <th className="px-3 py-3 font-medium">{tr("common.value.17z28sn")}</th>
              <th className="px-3 py-3 font-medium">{tr("admin.analytics_export.problemnaya_disciplina")}</th>
              <th className="px-3 py-3 text-right font-medium">{valueLabel(scoreLabel)}</th>
              <th className="px-3 py-3 text-right font-medium">{tr("admin.analytics_view.poseschaemost")}</th>
              <th className="px-5 py-3 font-medium">{tr("admin.analytics_export.prichina")}</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr
                key={r.student.id}
                className="border-b border-blk-border/60 last:border-0 hover:bg-[#16161a]"
              >
                <td className="px-5 py-2.5">
                  <Link
                    href={href(r.student.id)}
                    className="flex items-center gap-3 hover:text-blk-accent"
                  >
                    <Avatar seed={r.student.id} name={r.student.name} />
                    <span className="truncate">{r.student.name}</span>
                  </Link>
                </td>
                <td className="px-3 py-2.5 text-[#c9c9cf]">
                  {r.student.group}
                </td>
                <td className="max-w-56 truncate px-3 py-2.5 text-[#c9c9cf]">
                  {r.subjectId ? subject(r.subjectId) : "—"}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Score value={r.score} />
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Percent value={r.attendance} low={r.lowAttendance} />
                </td>
                <td className="px-5 py-2.5 text-xs text-blk-muted">
                  {riskReason(r)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > PAGE_SIZE && (
        <Pagination
          page={current}
          totalPages={totalPages}
          rangeStart={start + 1}
          rangeEnd={start + pageRows.length}
          total={rows.length}
          onPageChange={setPage}
        />
      )}
    </>
  );
}

// ─── Преподаватели ─────────────────────────────────────────────────────────

function FillBar({ value }: { value: number | null }) {
  if (value === null)
    return <span className="text-xs text-blk-muted">{tr("admin.analytics_view.par_ne_bylo")}</span>;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 rounded-full bg-[#26262c]">
        <div
          style={{ width: `${Math.max(value, 2)}%` }}
          className={`h-full rounded-full ${value < 80 ? "bg-amber-300" : "bg-blk-accent"}`}
        />
      </div>
      <span className="tabular-nums">{value}%</span>
    </div>
  );
}

function Stat({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className="size-3.5 text-blk-muted" />
      {children}
    </span>
  );
}

function TeacherTable({ rows }: { rows: TeacherActivity[] }) {
  if (!rows.length)
    return (
      <p className="px-5 py-10 text-center text-sm text-blk-muted">
        {tr("admin.analytics_view.net_dannyh_u_prepodavateley_net")}
      </p>
    );
  return (
    <>
      <ul className="divide-y divide-blk-border md:hidden">
        {rows.map((t) => (
          <li key={t.teacherId} className="px-5 py-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-medium">{t.name}</p>
              <FillBar value={t.fill} />
            </div>
            <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#c9c9cf]">
              <span>
                {tr("admin.analytics_view.otmecheno_iz_qr_vruchnuyu", { marked: t.marked, expected: t.expected, qr: t.qr, manual: t.manual })}
              </span>
              <Stat icon={ClipboardCheck}>{tr("admin.analytics_view.testov", { tests: t.tests })}</Stat>
              <span>
                {tr("admin.analytics_view.provereno", { reviewed: t.reviewed })}
                {t.pending > 0 && (
                  <span className="text-amber-300">{" "}{tr("admin.analytics_view.zhdut", { pending: t.pending })}</span>
                )}
              </span>
            </p>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-blk-border text-left text-xs text-blk-muted">
              <th className="px-5 py-3 font-medium">{tr("common.value.ls9ua4")}</th>
              <th className="px-3 py-3 text-right font-medium">{tr("admin.analytics_export.otmecheno_par")}</th>
              <th className="px-3 py-3 text-right font-medium">{tr("admin.analytics_view.qr_vruchnuyu")}</th>
              <th className="px-3 py-3 font-medium">{tr("admin.analytics_view.zapolnennost_zhurnala")}</th>
              <th className="px-3 py-3 text-right font-medium">{tr("admin.analytics_view.testy")}</th>
              <th className="px-5 py-3 text-right font-medium">
                {tr("admin.analytics_export.provereno_rabot")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr
                key={t.teacherId}
                className="border-b border-blk-border/60 last:border-0"
              >
                <td className="px-5 py-2.5">{t.name}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {t.marked}
                  <span className="text-blk-muted">{" "}{tr("admin.analytics_view.iz", { expected: t.expected })}</span>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-[#c9c9cf]">
                  {t.qr} / {t.manual}
                </td>
                <td className="px-3 py-2.5">
                  <FillBar value={t.fill} />
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {t.tests}
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">
                  {t.reviewed}
                  {t.pending > 0 && (
                    <span className="text-xs text-amber-300">
                      {" "}{tr("admin.analytics_view.zhdut", { pending: t.pending })}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ─── Экран ─────────────────────────────────────────────────────────────────

export function AnalyticsView() {
  const now = useNow();
  if (!now)
    return (
      <main className="flex min-w-0 flex-1 flex-col px-4 py-6 sm:px-8 sm:py-7">
        <div className="h-10 w-56 animate-pulse rounded-xl bg-blk-card" />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl bg-blk-card"
            />
          ))}
        </div>
      </main>
    );
  return <Analytics now={now} />;
}

const DEFAULT_FILTER = (now: Date): AnalyticsFilter => ({
  semester: currentSemester(now).index === 2 ? 2 : 1,
  period: "semester",
  group: "all",
  specialty: "all",
  subjectId: "all",
});

function Analytics({ now }: { now: Date }) {
  const db = useDatabase();
  const api = useDataApi();
  const today = almatyDate(now.toISOString());
  const [filter, setFilter] = useState<AnalyticsFilter>(() =>
    DEFAULT_FILTER(now),
  );
  const [pickedMode, setMode] = useState<AnalyticsMode | null>(null);
  const [exporting, setExporting] = useState(false);

  const base = useMemo(
    () => analyticsBase(db, filter, today),
    [db, filter, today],
  );
  // По умолчанию — итоги, если они есть; иначе текущие баллы
  const mode = pickedMode ?? (hasFinals(base) ? "final" : "current");
  const forecast = mode === "current";
  const summaries = useMemo(() => studentSummaries(base, mode), [base, mode]);
  const kpis = analyticsKpis(base, summaries, mode);
  const weeks = useMemo(() => weeklyAttendance(db, base), [db, base]);
  const groups = averageByGroup(base, mode);
  const subjects = averageBySubject(db, base, mode);
  const risks = riskRows(summaries, mode);
  const teachers = useMemo(
    () => teacherActivity(db, filter, base, now),
    // now меняется раз в 30 с — пересчёт «закончившихся пар» не чаще
    [db, filter, base, now],
  );

  const { semesters } = db.institution;
  const inGroups = analyticsGroupFilter(db, filter);
  const subjectOptions = [
    ...new Set(
      db.lessons.filter((l) => inGroups(l.group)).map((l) => l.subjectId),
    ),
  ]
    .map((id) => ({ id, name: subjectName(db, id) }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  // Группы — выбранной специальности
  const inSpecialty = analyticsGroupFilter(db, { ...filter, group: "all" });
  const groupOptions = db.groups
    .filter((g) => inSpecialty(g.id))
    .sort((a, b) => compareGroupCodes(a.id, b.id));
  const specialty = filter.specialty ?? "all";
  const range = base.range;
  const rangeText = range.empty
    ? tr("admin.analytics_view.period_esche_ne_nachalsya")
    : `${shortDate(range.from)} — ${shortDate(range.to)}`;
  const isDefault =
    filter.period === "semester" &&
    filter.group === "all" &&
    specialty === "all" &&
    filter.subjectId === "all" &&
    filter.semester === DEFAULT_FILTER(now).semester;

  const patch = (p: Partial<AnalyticsFilter>) =>
    setFilter((f) => {
      const next = { ...f, ...p };
      // Группа не этой специальности — сбросить
      if (
        p.specialty !== undefined &&
        next.group !== "all" &&
        !analyticsGroupFilter(db, next)(next.group)
      )
        next.group = "all";
      // Дисциплины нет в выбранных группах — сбросить
      const inNext = analyticsGroupFilter(db, next);
      if (
        (p.group !== undefined || p.specialty !== undefined) &&
        next.subjectId !== "all" &&
        !db.lessons.some(
          (l) => inNext(l.group) && l.subjectId === next.subjectId,
        )
      )
        next.subjectId = "all";
      return next;
    });

  const specialtyText =
    specialty === "all"
      ? tr("admin.analytics_view.vse")
      : specialty === NO_SPECIALTY
        ? tr("admin.analytics_view.ne_ukazana")
        : (db.specialties.find((s) => s.id === specialty)?.name ?? "—");
  const filterText = [
    `Семестр: ${filter.semester} (${shortDate(semesters[filter.semester - 1].start)} — ${shortDate(semesters[filter.semester - 1].end)})`,
    `Период: ${ANALYTICS_PERIOD_LABEL[filter.period]}, ${rangeText}`,
    `Специальность: ${specialtyText}`,
    `Группа: ${filter.group === "all" ? tr("admin.analytics_view.vse") : filter.group}`,
    `Дисциплина: ${filter.subjectId === "all" ? tr("admin.analytics_view.vse") : subjectName(db, filter.subjectId)}`,
  ].join(" · ");

  async function exportExcel() {
    setExporting(true);
    try {
      const filename = analyticsWorkbook({
        db,
        mode,
        filterText,
        group: filter.group,
        kpis,
        summaries,
        groups,
        subjects,
        teachers,
        risks,
      });
      toast.success(tr("admin.analytics_view.analitika_vygruzhena"), { description: filename });
      await api
        .logExport(
          "analytics",
          risks.map((r) => r.student.id),
        )
        .catch(() => undefined);
    } finally {
      setExporting(false);
    }
  }

  const pass = passScore();
  const scoreWord = forecast ? tr("admin.analytics_view.tekuschih_ballov") : tr("admin.analytics_view.itogov");
  const countStudents = (n: number) =>
    plural(n, [tr("common.role_gate.student"), tr("common.role_gate.studenta"), tr("common.admin_import.studentov")]) + tr("admin.analytics_view.s_ballami");
  const countGrades = (n: number) =>
    forecast
      ? plural(n, [tr("common.role_gate.student"), tr("common.role_gate.studenta"), tr("common.admin_import.studentov")])
      : plural(n, [tr("admin.analytics_export.itog"), tr("admin.analytics_view.itoga"), tr("admin.analytics_view.itogov")]);
  const noScores = forecast
    ? tr("admin.analytics_view.net_dannyh_za_period_net")
    : tr("admin.analytics_view.net_dannyh_itogovyh_ocenok_esche");

  return (
    <main className="flex min-w-0 flex-1 flex-col px-4 py-6 sm:px-8 sm:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 text-[28px] leading-tight font-semibold tracking-tight sm:text-[34px]">
            {tr("admin.sidebar.analitika")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.analytics_view.uspevaemost_poseschaemost_i_rabota_prepo", { rangeText })}
          </p>
        </div>
        <button
          type="button"
          onClick={exportExcel}
          disabled={exporting}
          className="flex items-center gap-2 rounded-xl border border-blk-border bg-blk-card px-4 py-2.5 text-sm text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text disabled:pointer-events-none disabled:opacity-50"
        >
          <FileSpreadsheet className="size-4 text-blk-accent" />
          {tr("common.value.txtck0")}
        </button>
      </header>

      {/* Фильтры */}
      <section className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-blk-border bg-blk-card p-3 sm:gap-3">
        <select
          value={filter.semester}
          onChange={(e) =>
            patch({ semester: Number(e.target.value) === 2 ? 2 : 1 })
          }
          aria-label={valueLabel("Семестр")}
          className={`${selectClass} max-sm:flex-1`}
        >
          {semesters.map((s, i) => (
            <option key={i} value={i + 1}>
              {tr("admin.analytics_view.semestr", { value: i + 1 })}
            </option>
          ))}
        </select>
        <select
          value={filter.period}
          onChange={(e) => patch({ period: e.target.value as AnalyticsPeriod })}
          aria-label={tr("admin.analytics_view.period")}
          className={`${selectClass} max-sm:flex-1`}
        >
          {(Object.keys(ANALYTICS_PERIOD_LABEL) as AnalyticsPeriod[]).map(
            (p) => (
              <option key={p} value={p}>
                {ANALYTICS_PERIOD_LABEL[p]}
              </option>
            ),
          )}
        </select>
        {db.specialties.length > 0 && (
          <select
            value={specialty}
            onChange={(e) => patch({ specialty: e.target.value })}
            aria-label={valueLabel("Специальность")}
            className={`${selectClass} max-w-full max-sm:flex-1 sm:max-w-64`}
          >
            <option value="all">{tr("admin.analytics_view.vse_specialnosti")}</option>
            {db.specialties.map((s) => (
              <option key={s.id} value={s.id}>
                {specialtyLabel(s)}
              </option>
            ))}
            {db.groups.some((g) => !g.specialtyId) && (
              <option value={NO_SPECIALTY}>{tr("admin.analytics_view.bez_specialnosti")}</option>
            )}
          </select>
        )}
        <select
          value={filter.group}
          onChange={(e) => patch({ group: e.target.value })}
          aria-label={valueLabel("Группа")}
          className={`${selectClass} max-sm:flex-1`}
        >
          <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
          {groupOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {g.id}
            </option>
          ))}
        </select>
        <select
          value={filter.subjectId}
          onChange={(e) => patch({ subjectId: e.target.value })}
          aria-label={valueLabel("Дисциплина")}
          className={`${selectClass} max-w-full max-sm:flex-1 sm:max-w-64`}
        >
          <option value="all">{tr("admin.analytics_view.vse_discipliny")}</option>
          {subjectOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <div
          role="radiogroup"
          aria-label={tr("admin.analytics_view.kakie_bally")}
          className="flex rounded-xl border border-blk-border bg-[#17171b] p-1 max-sm:w-full sm:ml-auto"
        >
          {(["final", "current"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-lg px-3 py-1.5 text-sm transition-colors max-sm:flex-1 ${
                mode === m
                  ? "bg-blk-accent text-[#1a1014]"
                  : "text-[#c9c9cf] hover:text-blk-text"
              }`}
            >
              {ANALYTICS_MODE_LABEL[m]}
            </button>
          ))}
        </div>
        {!isDefault && (
          <button
            type="button"
            onClick={() => setFilter(DEFAULT_FILTER(now))}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
      </section>

      {forecast && (
        <p className="mt-3 flex items-start gap-2 text-sm text-amber-300">
          <Info className="mt-0.5 size-4 shrink-0" />
          {tr("admin.analytics_view.prognoz_po_tekuschim_ballam_srednie")}
        </p>
      )}

      <Kpis kpis={kpis} mode={mode} />

      {/* Графики */}
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Section
          title={tr("admin.charts.poseschaemost_po_nedelyam")}
          description={tr("admin.analytics_view.dolya_prisutstviy_ot_otmechennyh_par", { value: attendanceMin() > 0 ? tr("admin.analytics_view.porog", { attendanceMin: attendanceMin() }) : "" })}
        >
          {weeks.some((w) => w.percent !== null) ? (
            <WeeklyLineChart points={weeks} threshold={attendanceMin()} />
          ) : (
            <ChartEmpty>
              {valueLabel(range.empty
                ? tr("admin.analytics_view.net_dannyh_period_esche_ne")
                : tr("admin.analytics_view.net_dannyh_za_period_net_2"))}
            </ChartEmpty>
          )}
        </Section>
        <Section
          title={tr("admin.analytics_view.sredniy_ball_po_gruppam")}
          description={tr("admin.analytics_view.iz_prohodnoy", { scoreWord: valueLabel(scoreWord), pass })}
        >
          {groups.some((g) => g.value !== null) ? (
            <ColumnChart
              data={groups}
              threshold={pass}
              thresholdLabel={tr("admin.analytics_view.prohodnoy", { pass })}
              countLabel={countStudents}
            />
          ) : (
            <ChartEmpty>{valueLabel(noScores)}</ChartEmpty>
          )}
        </Section>
      </div>

      <div className="mt-5">
        <Section
          title={tr("admin.analytics_view.sredniy_ball_po_disciplinam")}
          description={tr("admin.analytics_view.po_ubyvaniyu_iz_punktir_prohodnoy", { scoreWord: valueLabel(scoreWord), pass })}
        >
          {subjects.some((s) => s.value !== null) ? (
            <BarList
              data={subjects}
              threshold={pass}
              countLabel={countGrades}
            />
          ) : (
            <ChartEmpty>{valueLabel(noScores)}</ChartEmpty>
          )}
        </Section>
      </div>

      {/* Группы риска */}
      <section className={`${card} mt-5 min-w-0`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-medium">
              <TriangleAlert className="size-4 text-[#ff8fae]" />
              {tr("admin.analytics_export.gruppy_riska")}
              {risks.length > 0 && (
                <span className="rounded-full bg-[#ff5c8a]/10 px-2 py-0.5 text-xs text-[#ff8fae] tabular-nums">
                  {risks.length}
                </span>
              )}
              {forecast && <ForecastBadge />}
            </h2>
            <p className="mt-0.5 text-sm text-blk-muted">
              {valueLabel(forecast ? tr("admin.analytics_export.tekuschiy_ball") : tr("admin.analytics_export.itog_2"))}{" "}{tr("admin.analytics_view.nizhe_nazhmite_na_studenta_otkroetsya", { pass, value: attendanceMin() > 0 &&
                tr("admin.analytics_view.ili_poseschaemost_nizhe_ot_otmechennyh", { attendanceMin: attendanceMin(), RISK_MIN_MARKED }) })}
            </p>
          </div>
        </div>
        <RiskTable
          key={`${JSON.stringify(filter)}:${mode}`}
          rows={risks}
          mode={mode}
          subject={(id) => subjectName(db, id)}
        />
      </section>

      {/* Преподаватели */}
      <section className={`${card} mt-5 min-w-0`}>
        <div className="border-b border-blk-border px-5 py-4">
          <h2 className="flex items-center gap-2 text-base font-medium">
            <ChartNoAxesCombined className="size-4 text-blk-accent" />
            {tr("admin.analytics_view.aktivnost_prepodavateley")}
          </h2>
          <p className="mt-0.5 text-sm text-blk-muted">
            {tr("admin.analytics_view.za_period_pary_po_raspisaniyu")}
          </p>
        </div>
        <TeacherTable rows={teachers} />
      </section>
    </main>
  );
}
