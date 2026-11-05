"use client";

import {
  CalendarCheck,
  ChartLine,
  Check,
  FileText,
  Lightbulb,
  ListChecks,
  MessageSquareText,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  addDays,
  almatyDate,
  averageScore,
  finalFormulaLabel,
  formatShortDate,
  GRADE_PART_LABEL,
  GRADE_PARTS,
  gradePeriodWeeks,
  gradeInsight,
  gradePeriod,
  isoDate,
  letter,
  parseIsoDate,
  SCORE_KIND_LABEL,
  type GradePart,
  type ScoreItem,
  type SubjectResult,
  type Term,
} from "@/lib/data";
import { letterColor } from "@/components/student/subject-progress";
import { Modal } from "@/components/ui/modal";
import { tr, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const KIND_ICON: Record<ScoreItem["kind"], LucideIcon> = {
  lesson: CalendarCheck,
  assignment: FileText,
  test: ListChecks,
};

/**
 * Экран предмета во вкладке «Оценки»: итог с кольцом, путь семестра
 * (РК1 → РК2 → Экзамен → Итог), подсказка «что нужно для буквы», динамика
 * текущих баллов и лента всех оценок по неделям.
 */
export function SubjectScreen({
  result,
  now,
  onTest,
}: {
  result: SubjectResult;
  now: Date | null;
  /** Тест в ленте — его разбор */
  onTest: (testId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <SubjectHero result={result} />
      <SemesterPath result={result} />
      <Insight result={result} />
      <Dynamics items={result.items} term={result.term} />
      <GradeFeed items={result.items} now={now} onTest={onTest} />
    </div>
  );
}

// ─── Шапка ─────────────────────────────────────────────────────────────────

function SubjectHero({ result }: { result: SubjectResult }) {
  const value = result.final ?? result.current;
  const l = result.final !== null ? letter(result.final).letter : null;
  const R = 40;
  const C = 2 * Math.PI * R;
  return (
    <section className="relative isolate transform-gpu overflow-hidden rounded-2xl border border-blk-accent/25 bg-linear-to-br from-[#1d1418] to-blk-card p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[radial-gradient(circle_at_top_right,color-mix(in_srgb,var(--color-blk-accent)_11%,transparent),transparent_60%)]"
      />
      <div className="relative flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl leading-tight font-semibold tracking-tight">
            {result.subject}
          </h2>
          <p className="mt-1 truncate text-sm text-blk-muted">
            {tr("student.subject_screen.kr", { teacher: result.teacher, credits: result.credits })}
          </p>
          <p className="mt-3 text-sm text-blk-muted">
            {valueLabel(result.final !== null
              ? tr("student.subject_screen.itog_po_discipline")
              : value !== null
                ? tr("student.subject_screen.tekuschiy_ball_itog_poyavitsya_posle")
                : tr("student.subject_screen.ballov_poka_net"))}
          </p>
        </div>
        <div className="relative size-24 shrink-0">
          <svg viewBox="0 0 100 100" className="size-full -rotate-90">
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              strokeWidth="7"
              className="stroke-[#26262c]"
            />
            {value !== null && (
              <circle
                cx="50"
                cy="50"
                r={R}
                fill="none"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - value / 100)}
                className={`motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700 ${
                  result.final !== null
                    ? "stroke-blk-accent"
                    : "stroke-blk-accent/60"
                }`}
              />
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl leading-none font-bold tabular-nums">
              {value ?? "—"}
            </span>
            <span
              className={`mt-1 text-sm ${l ? "font-semibold text-blk-accent" : "text-blk-muted"}`}
            >
              {l ?? (value !== null ? tr("student.subject_screen.tekuschiy") : tr("student.subject_screen.net_ballov"))}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Путь семестра ─────────────────────────────────────────────────────────

type Step = { key: GradePart | "final"; label: string; value: number | null };

function SemesterPath({ result }: { result: SubjectResult }) {
  const steps: Step[] = [
    ...GRADE_PARTS.map((p) => ({
      key: p,
      label: GRADE_PART_LABEL[p],
      value: result[p],
    })),
    { key: "final", label: tr("student.subject_screen.itog"), value: result.final },
  ];
  // Текущий этап — первый невыставленный
  const current = steps.findIndex((s) => s.value === null);

  return (
    <section className="rounded-2xl bg-blk-card p-4">
      <h3 className="text-sm font-medium">{tr("student.subject_screen.put_semestra")}</h3>
      <ol
        data-no-swipe
        className="-mx-4 mt-3 flex overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {steps.map((s, i) => {
          const done = s.value !== null;
          const active = i === current;
          const weeks = s.key === "final" ? null : gradePeriodWeeks()[s.key];
          return (
            <li
              key={s.key}
              className="relative flex min-w-[72px] flex-1 flex-col items-center text-center"
            >
              {i > 0 && (
                <span
                  aria-hidden
                  className={`absolute top-[18px] right-1/2 left-[-50%] -z-0 border-t-2 ${
                    done || active
                      ? "border-blk-accent/60"
                      : "border-dashed border-[#2e2e35]"
                  }`}
                />
              )}
              <span
                className={`relative flex size-9 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                  done
                    ? s.key === "final"
                      ? "bg-blk-accent text-[#1a1014]"
                      : "bg-blk-accent/15 text-blk-accent ring-1 ring-blk-accent/40"
                    : active
                      ? "bg-blk-bg text-blk-accent ring-2 ring-blk-accent motion-safe:animate-pulse"
                      : "border border-dashed border-[#3a3a42] bg-blk-card text-blk-muted"
                }`}
              >
                {done ? s.value : active ? <span>•</span> : i + 1}
              </span>
              <span
                className={`mt-1.5 text-sm ${active ? "font-medium text-blk-text" : done ? "text-[#c9c9cf]" : "text-blk-muted"}`}
              >
                {s.label}
              </span>
              <span className="text-sm text-blk-muted">
                {done && s.key === "final" ? (
                  <span className="font-semibold text-blk-accent">
                    {letter(s.value!).letter}
                  </span>
                ) : done ? (
                  <Check className="mx-auto size-3 text-emerald-300" />
                ) : active ? (
                  tr("student.subject_screen.seychas")
                ) : weeks ? (
                  tr("student.subject_screen.ned", { value: weeks[0], value2: weeks[1] })
                ) : (
                  "—"
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ─── Подсказка ─────────────────────────────────────────────────────────────

/** «на экзамене», «на РК2 и экзамене» */
function onParts(parts: GradePart[]) {
  const names = parts.map((p) =>
    p === "exam" ? tr("student.subject_screen.ekzamene") : GRADE_PART_LABEL[p],
  );
  const last = names.pop()!;
  return tr("student.subject_screen.na", { value: names.length ? tr("student.subject_screen.i", { join: names.join(", ") }) : "", last });
}

function Insight({ result }: { result: SubjectResult }) {
  const insight = gradeInsight(result);
  let text: ReactNode;
  let tone = "border-blk-accent/25 bg-blk-accent/[0.07]";

  if (!insight) {
    const l = letter(result.final!);
    text = (
      <>
        {tr("student.subject_screen.disciplina_zakryta_itog")}{" "}<b className="tabular-nums">{result.final}</b>{" "}
        — <b className="text-blk-accent">{l.letter}</b>{" "}{tr("student.subject_screen.k_gpa", { toFixed: l.points.toFixed(2) })}
      </>
    );
  } else {
    const where = onParts(insight.missing);
    const avg = insight.missing.length > 1 ? tr("student.subject_screen.v_srednem") : "";
    const { top, best } = insight;
    if (top.need === 0)
      text = (
        <>
          <b className="text-emerald-300">{top.letter}</b>{" "}{tr("student.subject_screen.uzhe_garantirovana_pri_lyubom_rezultate", { where })}
        </>
      );
    else if (top.need !== null)
      text = (
        <>
          {tr("student.subject_screen.chtoby_poluchit")}{" "}<b className="text-blk-accent">{top.letter}</b>{tr("student.subject_screen.nuzhno", { where, avg: valueLabel(avg) })}{" "}<b className="tabular-nums">≥ {top.need}</b>
        </>
      );
    else if (best) {
      tone = "border-amber-300/25 bg-amber-300/[0.06]";
      text = (
        <>
          {tr("student.subject_screen.uzhe_nedostizhima", { letter: top.letter })}{" "}
          <b className="text-blk-accent">{best.letter}</b>{" "}{tr("student.subject_screen.ot")}{" "}
          <b className="tabular-nums">{best.need}</b>
          {avg} {where}
        </>
      );
    } else {
      tone = "border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.07]";
      text = <>{tr("student.subject_screen.dazhe_100_ne_dadut_zachet", { where })}</>;
    }
  }

  return (
    <section className={`flex gap-3 rounded-2xl border p-4 ${tone}`}>
      <Lightbulb className="mt-0.5 size-5 shrink-0 text-blk-accent" />
      <div className="min-w-0 text-sm text-[#e4e4e9]">
        <p>{text}</p>
        <p className="mt-1 text-sm text-blk-muted">{finalFormulaLabel()}</p>
      </div>
    </section>
  );
}

// ─── Динамика ──────────────────────────────────────────────────────────────

const W = 320;
const H = 150;
const PAD = { l: 32, r: 8, t: 10, b: 26 };
/** Меньше — вместо графика плашка: несколько точек ничего не говорят о динамике. */
const MIN_CHART_POINTS = 5;
/** Минимальный шаг между оценками по X: значки (до 12 px) не налезают друг на друга. */
const MIN_STEP = 18;

/** Метка точки: форма + заливка различают тип (не только цвет). */
function Mark({
  kind,
  x,
  y,
  size = 4.5,
}: {
  kind: ScoreItem["kind"];
  x: number;
  y: number;
  size?: number;
}) {
  if (kind === "assignment")
    return (
      <rect
        x={x - size}
        y={y - size}
        width={size * 2}
        height={size * 2}
        rx={1.5}
        className="fill-blk-text stroke-blk-card"
        strokeWidth={2}
      />
    );
  if (kind === "test")
    return (
      <path
        d={`M${x} ${y - size - 1}L${x + size + 1} ${y}L${x} ${y + size + 1}L${x - size - 1} ${y}Z`}
        className="fill-blk-card stroke-blk-accent"
        strokeWidth={2}
      />
    );
  return (
    <circle
      cx={x}
      cy={y}
      r={size}
      className="fill-blk-accent stroke-blk-card"
      strokeWidth={2}
    />
  );
}

function Dynamics({ items, term }: { items: ScoreItem[]; term: Term }) {
  const [picked, setPicked] = useState<string | null>(null);
  const first = gradePeriod("rk1", term);
  const second = gradePeriod("rk2", term);
  const avg1 = averageScore(items, first);
  const avg2 = averageScore(items, second);

  // Ось X — порядковый номер оценки, а не дата: оценки за одну неделю не слипаются.
  // Если точек больше, чем помещается с шагом MIN_STEP, график шире экрана и
  // прокручивается по горизонтали (начинаем с последних оценок).
  const chrono = [...items].sort((a, b) => a.date.localeCompare(b.date));
  const n = chrono.length;
  const width = Math.max(W, PAD.l + PAD.r + n * MIN_STEP);
  const step = (width - PAD.l - PAD.r) / Math.max(n, 1);
  const x = (i: number) => PAD.l + step * (i + 0.5);
  const y = (score: number) => PAD.t + (1 - score / 100) * (H - PAD.t - PAD.b);

  // Граница половин — между последней оценкой 1-й половины и первой 2-й
  const split = chrono.findIndex((it) => it.date >= second.from);
  const firstCount = split === -1 ? n : split;
  const midX = PAD.l + step * firstCount;

  // Линия текущего среднего: среднее всех баллов после каждой оценки
  const trend = chrono.map((_, i) => ({
    x: x(i),
    y: y(averageScore(chrono.slice(0, i + 1))!),
  }));
  const pickedIndex = chrono.findIndex((i) => i.id === picked);
  const selected = pickedIndex === -1 ? null : chrono[pickedIndex];
  // Выбранный значок рисуется последним — поверх соседей
  const order =
    pickedIndex === -1
      ? chrono.map((_, i) => i)
      : [...chrono.keys()].filter((i) => i !== pickedIndex).concat(pickedIndex);

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [width]);

  return (
    <section className="rounded-2xl bg-blk-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{tr("student.subject_screen.dinamika")}</h3>
        <div className="flex gap-2.5 text-sm text-blk-muted">
          {(["lesson", "assignment", "test"] as const).map((k) => (
            <span key={k} className="flex items-center gap-1">
              <svg viewBox="0 0 12 12" className="size-3">
                <Mark kind={k} x={6} y={6} size={3.5} />
              </svg>
              {SCORE_KIND_LABEL[k]}
            </span>
          ))}
        </div>
      </div>

      {n < MIN_CHART_POINTS ? (
        <div className="mt-3 flex flex-col items-center gap-1 rounded-xl bg-[#17171b] px-3 py-6 text-center">
          <ChartLine className="size-5 text-blk-muted" />
          <p className="text-sm text-[#c9c9cf]">{tr("student.subject_screen.poka_malo_ocenok_dlya_grafika")}</p>
          <p className="text-sm text-blk-muted">
            {n === 0
              ? tr("student.subject_screen.grafik_poyavitsya_posle_y_ocenki", { MIN_CHART_POINTS })
              : tr("student.subject_screen.ocenok_iz_grafik_poyavitsya_posle", { n, MIN_CHART_POINTS })}
          </p>
        </div>
      ) : (
        <div className="mt-2">
          <p className="h-5 truncate text-sm text-[#c9c9cf]">
            {selected
              ? tr("student.subject_screen.ya", { value: pickedIndex + 1, formatShortDate: formatShortDate(selected.date), value2: SCORE_KIND_LABEL[selected.kind], title: selected.title, score: selected.score })
              : tr("student.subject_screen.nazhmite_na_tochku_pokazhem_ball")}
          </p>
          <div
            ref={scrollRef}
            data-no-swipe
            className="mt-1 overflow-x-auto overscroll-x-contain"
          >
            <svg
              viewBox={`0 0 ${width} ${H}`}
              className={width > W ? "block" : "block w-full"}
              style={width > W ? { width } : undefined}
              role="img"
              aria-label={tr("student.subject_screen.bally_po_poryadku_tekuschiy_sredniy", { n, averageScore: averageScore(items) })}
            >
              {[0, 50, 75, 100].map((v) => (
                <g key={v}>
                  <line
                    x1={PAD.l}
                    x2={width - PAD.r}
                    y1={y(v)}
                    y2={y(v)}
                    className="stroke-[#222226]"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD.l - 6}
                    y={y(v) + 5}
                    textAnchor="end"
                    className="fill-blk-muted text-sm"
                  >
                    {v}
                  </text>
                </g>
              ))}
              {firstCount > 0 && firstCount < n && (
                <line
                  x1={midX}
                  x2={midX}
                  y1={PAD.t}
                  y2={H - PAD.b}
                  className="stroke-[#3a3a42]"
                  strokeDasharray="3 3"
                />
              )}
              {firstCount > 0 && (
                <text
                  x={(PAD.l + midX) / 2}
                  y={H - 7}
                  textAnchor="middle"
                  className="fill-blk-muted text-sm"
                >
                  {tr("student.subject_screen.1_ya_polovina")}
                </text>
              )}
              {firstCount < n && (
                <text
                  x={(midX + width - PAD.r) / 2}
                  y={H - 7}
                  textAnchor="middle"
                  className="fill-blk-muted text-sm"
                >
                  {tr("student.subject_screen.2_ya_polovina")}
                </text>
              )}
              <polyline
                points={trend.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                className="stroke-blk-accent/40"
                strokeWidth={2}
                strokeLinejoin="round"
              />
              {order.map((i) => {
                const it = chrono[i];
                return (
                  <g
                    key={it.id}
                    onClick={() => setPicked(it.id === picked ? null : it.id)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x(i) - step / 2}
                      y={PAD.t - 6}
                      width={step}
                      height={H - PAD.t - PAD.b + 12}
                      fill="transparent"
                    />
                    <Mark
                      kind={it.kind}
                      x={x(i)}
                      y={y(it.score)}
                      size={it.id === picked ? 6 : 4.5}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="text-sm text-blk-muted">
            {tr("student.subject_screen.tochki_ocenki_po_poryadku_liniya")}
          </p>
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <HalfTile
          label={tr("student.subject_screen.1_ya_polovina")}
          weeks={gradePeriodWeeks().rk1}
          value={avg1}
        />
        <HalfTile
          label={tr("student.subject_screen.2_ya_polovina")}
          weeks={gradePeriodWeeks().rk2}
          value={avg2}
          prev={avg1}
        />
      </div>
    </section>
  );
}

function HalfTile({
  label,
  weeks,
  value,
  prev = null,
}: {
  label: string;
  weeks: [number, number];
  value: number | null;
  prev?: number | null;
}) {
  const delta = value !== null && prev !== null ? value - prev : null;
  return (
    <div className="rounded-xl bg-[#17171b] px-3 py-2.5">
      <div className="text-sm text-blk-muted">
        {tr("student.subject_screen.ned_2", { label, value: weeks[0], value2: weeks[1] })}
      </div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-xl font-semibold tabular-nums">
          {value ?? "—"}
        </span>
        {delta !== null && delta !== 0 && (
          <span
            className={`flex items-center gap-0.5 text-sm tabular-nums ${delta > 0 ? "text-emerald-300" : "text-[#ff8fae]"}`}
          >
            {delta > 0 ? (
              <TrendingUp className="size-3" />
            ) : (
              <TrendingDown className="size-3" />
            )}
            {delta > 0 ? `+${delta}` : delta}
          </span>
        )}
      </div>
      <div className="text-sm text-blk-muted">{tr("student.subject_screen.sredniy_tekuschiy")}</div>
    </div>
  );
}

// ─── Лента оценок ──────────────────────────────────────────────────────────

/** Понедельник недели даты YYYY-MM-DD */
function mondayOf(date: string) {
  const d = parseIsoDate(date);
  return isoDate(addDays(d, -((d.getDay() + 6) % 7)));
}

/** «Эта неделя», «Прошлая неделя», иначе месяц: «Сентябрь». */
function feedGroup(date: string, now: Date | null) {
  if (now) {
    const thisWeek = mondayOf(almatyDate(now.toISOString()));
    const week = mondayOf(date);
    if (week === thisWeek) return tr("student.subject_screen.eta_nedelya");
    if (week === isoDate(addDays(parseIsoDate(thisWeek), -7)))
      return tr("student.subject_screen.proshlaya_nedelya");
  }
  const month = parseIsoDate(date).toLocaleDateString(intlLocale(), {
    month: "long",
  });
  return month.charAt(0).toUpperCase() + month.slice(1);
}

function ScoreChip({ score }: { score: number }) {
  return (
    <span
      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums ${letterColor(letter(score).letter)}`}
    >
      {score}
    </span>
  );
}

function GradeFeed({
  items,
  now,
  onTest,
}: {
  items: ScoreItem[];
  now: Date | null;
  onTest: (testId: string) => void;
}) {
  const [open, setOpen] = useState<ScoreItem | null>(null);
  // items уже «новые сверху» — группы идут подряд
  const groups: { label: string; items: ScoreItem[] }[] = [];
  for (const it of items) {
    const label = feedGroup(it.date, now);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(it);
    else groups.push({ label, items: [it] });
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-sm font-medium">{tr("student.subject_screen.vse_ocenki")}</h3>
      {items.length === 0 && (
        <p className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
          {tr("common.student_subject_progress.ballov_za_zanyatiya_zadaniya_i")}
        </p>
      )}
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-1.5">
          <div className="px-1 pt-1 text-sm font-medium tracking-wide text-blk-muted uppercase">
            {g.label}
          </div>
          {g.items.map((it) => {
            const Icon = KIND_ICON[it.kind];
            return (
              <button
                key={it.id}
                type="button"
                onClick={() =>
                  it.kind === "test" && it.testId
                    ? onTest(it.testId)
                    : setOpen(it)
                }
                className="flex items-center gap-3 rounded-2xl bg-blk-card px-3.5 py-3 text-left active:bg-[#17171b]"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#17171b] text-blk-accent">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-[#e4e4e9]">
                    {it.title}
                  </span>
                  <span className="flex items-center gap-1.5 text-sm text-blk-muted">
                    {SCORE_KIND_LABEL[it.kind]} · {formatShortDate(it.date)}
                    {it.comment && (
                      <MessageSquareText
                        className="size-3 text-blk-accent"
                        aria-label={tr("student.subject_screen.est_kommentariy")}
                      />
                    )}
                  </span>
                </span>
                <ScoreChip score={it.score} />
              </button>
            );
          })}
        </div>
      ))}

      {open && (
        <Modal
          title={SCORE_KIND_LABEL[open.kind]}
          onClose={() => setOpen(null)}
        >
          <div className="flex flex-col gap-4 px-6 py-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-base font-medium">{open.title}</div>
                <div className="mt-0.5 text-sm text-blk-muted">
                  {parseIsoDate(open.date).toLocaleDateString(intlLocale(), {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  })}
                </div>
              </div>
              <div className="text-right">
                <div className="text-3xl leading-none font-bold tabular-nums">
                  {open.score}
                </div>
                <div className="mt-1 text-sm font-semibold text-blk-accent">
                  {letter(open.score).letter}
                </div>
              </div>
            </div>
            {open.detail && (
              <div className="rounded-xl bg-[#17171b] px-3.5 py-2.5 text-sm text-[#c9c9cf]">
                {open.detail}
              </div>
            )}
            <div>
              <div className="text-sm font-medium text-[#c9c9cf]">
                {tr("student.subject_screen.kommentariy_prepodavatelya")}
              </div>
              <p
                className={`mt-1 text-sm whitespace-pre-line ${open.comment ? "text-blk-text" : "text-blk-muted"}`}
              >
                {open.comment ?? "—"}
              </p>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
