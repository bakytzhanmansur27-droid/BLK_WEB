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

const PAGE_SIZE = 10;

const card = "rounded-2xl border border-blk-border bg-blk-card";

const shortDate = (iso: string) =>
  parseIsoDate(iso).toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** «12 оценок», «1 студент» */
function plural(n: number, forms: [string, string, string]) {
  const m10 = n % 10;
  const m100 = n % 100;
  const i =
    m10 === 1 && m100 !== 11
      ? 0
      : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)
        ? 1
        : 2;
  return `${n} ${forms[i]}`;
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
      прогноз по текущим баллам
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
        <p className="mt-2 text-lg text-blk-muted">нет данных</p>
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
  const word = forecast ? "текущих баллов" : "итогов";
  return (
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <KpiTile
        label="Студентов"
        value={kpis.students}
        hint="без отчисленных и архива"
      />
      <KpiTile
        label={forecast ? "Текущий средний" : "Средний итог"}
        value={kpis.average}
        hint={`по дисциплинам, из ${word}`}
      />
      <KpiTile
        label="Успеваемость"
        value={kpis.passRate}
        suffix="%"
        hint={`все баллы ≥ ${passScore()}`}
      />
      <KpiTile
        label="Качество"
        value={kpis.quality}
        suffix="%"
        hint={`все баллы ≥ ${qualityScore()}`}
      />
      <KpiTile
        label="Посещаемость"
        value={kpis.attendance}
        suffix="%"
        hint="от отмеченных пар"
      />
      <KpiTile
        label={forecast ? "В зоне риска" : "Должников"}
        value={kpis.debtors}
        tone="danger"
        hint={
          <>
            балл &lt; {passScore()}
            {attendanceMin() > 0 && ` или посещ. < ${attendanceMin()}%`}
            {forecast && (
              <span className="mt-1 block text-amber-300">прогноз</span>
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
  const scoreLabel = mode === "final" ? "Итог" : "Текущий";
  const href = (id: string) => `/students#${encodeURIComponent(id)}`;

  if (!rows.length)
    return (
      <p className="px-5 py-10 text-center text-sm text-blk-muted">
        Студентов в зоне риска нет — или по фильтру ещё нет баллов и отметок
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
                  {scoreLabel}: <Score value={r.score} />
                  <span className="text-blk-muted"> · посещ. </span>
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
              <th className="px-5 py-3 font-medium">Студент</th>
              <th className="px-3 py-3 font-medium">Группа</th>
              <th className="px-3 py-3 font-medium">Проблемная дисциплина</th>
              <th className="px-3 py-3 text-right font-medium">{scoreLabel}</th>
              <th className="px-3 py-3 text-right font-medium">Посещаемость</th>
              <th className="px-5 py-3 font-medium">Причина</th>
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
    return <span className="text-xs text-blk-muted">пар не было</span>;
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
        Нет данных: у преподавателей нет пар в выбранном фильтре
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
                отмечено {t.marked} из {t.expected} (QR {t.qr} · вручную{" "}
                {t.manual})
              </span>
              <Stat icon={ClipboardCheck}>тестов {t.tests}</Stat>
              <span>
                проверено {t.reviewed}
                {t.pending > 0 && (
                  <span className="text-amber-300"> · ждут {t.pending}</span>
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
              <th className="px-5 py-3 font-medium">Преподаватель</th>
              <th className="px-3 py-3 text-right font-medium">Отмечено пар</th>
              <th className="px-3 py-3 text-right font-medium">QR / вручную</th>
              <th className="px-3 py-3 font-medium">Заполненность журнала</th>
              <th className="px-3 py-3 text-right font-medium">Тесты</th>
              <th className="px-5 py-3 text-right font-medium">
                Проверено работ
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
                  <span className="text-blk-muted"> из {t.expected}</span>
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
                      {" "}
                      · ждут {t.pending}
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
    ? "период ещё не начался"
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
      ? "все"
      : specialty === NO_SPECIALTY
        ? "не указана"
        : (db.specialties.find((s) => s.id === specialty)?.name ?? "—");
  const filterText = [
    `Семестр: ${filter.semester} (${shortDate(semesters[filter.semester - 1].start)} — ${shortDate(semesters[filter.semester - 1].end)})`,
    `Период: ${ANALYTICS_PERIOD_LABEL[filter.period]}, ${rangeText}`,
    `Специальность: ${specialtyText}`,
    `Группа: ${filter.group === "all" ? "все" : filter.group}`,
    `Дисциплина: ${filter.subjectId === "all" ? "все" : subjectName(db, filter.subjectId)}`,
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
      toast.success("Аналитика выгружена", { description: filename });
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
  const scoreWord = forecast ? "текущих баллов" : "итогов";
  const countStudents = (n: number) =>
    plural(n, ["студент", "студента", "студентов"]) + " с баллами";
  const countGrades = (n: number) =>
    forecast
      ? plural(n, ["студент", "студента", "студентов"])
      : plural(n, ["итог", "итога", "итогов"]);
  const noScores = forecast
    ? "Нет данных: за период нет баллов за занятия, задания и тесты"
    : "Нет данных: итоговых оценок ещё нет — переключитесь на «Текущие»";

  return (
    <main className="flex min-w-0 flex-1 flex-col px-4 py-6 sm:px-8 sm:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 text-[28px] leading-tight font-semibold tracking-tight sm:text-[34px]">
            Аналитика
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            Успеваемость, посещаемость и работа преподавателей · {rangeText}
          </p>
        </div>
        <button
          type="button"
          onClick={exportExcel}
          disabled={exporting}
          className="flex items-center gap-2 rounded-xl border border-blk-border bg-blk-card px-4 py-2.5 text-sm text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text disabled:pointer-events-none disabled:opacity-50"
        >
          <FileSpreadsheet className="size-4 text-blk-accent" />
          Скачать Excel
        </button>
      </header>

      {/* Фильтры */}
      <section className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-blk-border bg-blk-card p-3 sm:gap-3">
        <select
          value={filter.semester}
          onChange={(e) =>
            patch({ semester: Number(e.target.value) === 2 ? 2 : 1 })
          }
          aria-label="Семестр"
          className={`${selectClass} max-sm:flex-1`}
        >
          {semesters.map((s, i) => (
            <option key={i} value={i + 1}>
              {i + 1} семестр
            </option>
          ))}
        </select>
        <select
          value={filter.period}
          onChange={(e) => patch({ period: e.target.value as AnalyticsPeriod })}
          aria-label="Период"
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
            aria-label="Специальность"
            className={`${selectClass} max-w-full max-sm:flex-1 sm:max-w-64`}
          >
            <option value="all">Все специальности</option>
            {db.specialties.map((s) => (
              <option key={s.id} value={s.id}>
                {specialtyLabel(s)}
              </option>
            ))}
            {db.groups.some((g) => !g.specialtyId) && (
              <option value={NO_SPECIALTY}>Без специальности</option>
            )}
          </select>
        )}
        <select
          value={filter.group}
          onChange={(e) => patch({ group: e.target.value })}
          aria-label="Группа"
          className={`${selectClass} max-sm:flex-1`}
        >
          <option value="all">Все группы</option>
          {groupOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {g.id}
            </option>
          ))}
        </select>
        <select
          value={filter.subjectId}
          onChange={(e) => patch({ subjectId: e.target.value })}
          aria-label="Дисциплина"
          className={`${selectClass} max-w-full max-sm:flex-1 sm:max-w-64`}
        >
          <option value="all">Все дисциплины</option>
          {subjectOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <div
          role="radiogroup"
          aria-label="Какие баллы"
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
            Сбросить
          </button>
        )}
      </section>

      {forecast && (
        <p className="mt-3 flex items-start gap-2 text-sm text-amber-300">
          <Info className="mt-0.5 size-4 shrink-0" />
          Прогноз по текущим баллам: средние, успеваемость, качество и зона
          риска считаются по баллам за занятия, задания и тесты за период, а не
          по итогам ведомости.
        </p>
      )}

      <Kpis kpis={kpis} mode={mode} />

      {/* Графики */}
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Section
          title="Посещаемость по неделям"
          description={`Доля присутствий от отмеченных пар${
            attendanceMin() > 0 ? ` · порог ${attendanceMin()}%` : ""
          }`}
        >
          {weeks.some((w) => w.percent !== null) ? (
            <WeeklyLineChart points={weeks} threshold={attendanceMin()} />
          ) : (
            <ChartEmpty>
              {range.empty
                ? "Нет данных: период ещё не начался"
                : "Нет данных: за период нет отметок посещаемости"}
            </ChartEmpty>
          )}
        </Section>
        <Section
          title="Средний балл по группам"
          description={`Из ${scoreWord} · проходной ${pass}`}
        >
          {groups.some((g) => g.value !== null) ? (
            <ColumnChart
              data={groups}
              threshold={pass}
              thresholdLabel={`проходной ${pass}`}
              countLabel={countStudents}
            />
          ) : (
            <ChartEmpty>{noScores}</ChartEmpty>
          )}
        </Section>
      </div>

      <div className="mt-5">
        <Section
          title="Средний балл по дисциплинам"
          description={`По убыванию, из ${scoreWord} · пунктир — проходной ${pass}`}
        >
          {subjects.some((s) => s.value !== null) ? (
            <BarList
              data={subjects}
              threshold={pass}
              countLabel={countGrades}
            />
          ) : (
            <ChartEmpty>{noScores}</ChartEmpty>
          )}
        </Section>
      </div>

      {/* Группы риска */}
      <section className={`${card} mt-5 min-w-0`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-medium">
              <TriangleAlert className="size-4 text-[#ff8fae]" />
              Группы риска
              {risks.length > 0 && (
                <span className="rounded-full bg-[#ff5c8a]/10 px-2 py-0.5 text-xs text-[#ff8fae] tabular-nums">
                  {risks.length}
                </span>
              )}
              {forecast && <ForecastBadge />}
            </h2>
            <p className="mt-0.5 text-sm text-blk-muted">
              {forecast ? "Текущий балл" : "Итог"} ниже {pass}
              {attendanceMin() > 0 &&
                ` или посещаемость ниже ${attendanceMin()}% (от ${RISK_MIN_MARKED} отмеченных пар)`}
              . Нажмите на студента — откроется карточка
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
            Активность преподавателей
          </h2>
          <p className="mt-0.5 text-sm text-blk-muted">
            За период: пары по расписанию, которые уже прошли, и сколько из них
            отмечено в журнале; тесты и проверенные работы
          </p>
        </div>
        <TeacherTable rows={teachers} />
      </section>
    </main>
  );
}
