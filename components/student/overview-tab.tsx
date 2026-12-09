"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import {
  ArrowRight,
  CircleCheck,
  CircleAlert,
  Play,
  Timer,
} from "lucide-react";
import {
  ATTENDANCE_STATUS_LABEL,
  attendancePercent,
  DAYS,
  findNextLesson,
  formatRoom,
  formatShortDate,
  isPresentStatus,
  slots,
} from "@/lib/data";
import { Sparkles } from "lucide-react";
import { Chip, Glass, GlassLabel } from "@/components/glass/glass";
import { primaryButtonClass } from "@/components/ui/modal";
import { openBlink } from "@/components/blink/use-blink-open";
import { splitDeadlines, useCurrentStudent, type Assignment } from "./data";
import { formatTimer, type TestSession } from "./use-test-session";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

function dayLabel(daysAhead: number, day: number) {
  if (daysAhead === 0) return valueLabel("Сегодня");
  if (daysAhead === 1) return tr("student.screens.zavtra");
  return DAYS[day].full;
}

function TestBanner({
  session,
  onOpen,
}: {
  session: TestSession;
  onOpen: () => void;
}) {
  const { status, remainingSec, result, test, resuming } = session;
  // Тестов у группы сейчас нет — баннер не показываем
  if (!test) return null;
  return (
    <Glass
      as="section"
      neon
      blur
      className="rounded-[var(--g-radius-hero)] px-8 py-[26px]"
    >
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <GlassLabel className="flex items-center gap-2">
              {status === "finished" ? (
                <CircleCheck className="size-3.5" />
              ) : (
                <span className="g-dot" />
              )}
              {valueLabel(status === "finished" ? tr("student.screens.test_zavershen") : tr("student.screens.aktivnyy_test"))}
            </GlassLabel>
            <span className="text-xs text-(--g-accent-soft)">
              {test.subject}
            </span>
          </div>
          <h2 className="mt-3 text-[30px] leading-[1.12] font-bold tracking-[-0.025em]">
            {test.title}
          </h2>
          {test.kind !== "Обычный" && (
            <div className="mt-2">
              <TestKindBadge kind={test.kind} className="text-xs" />
            </div>
          )}
          <p className="mt-2 text-sm text-[#c9c9cf]">
            {tr("student.overview_tab.voprosov", { count: test.questions.length, teacher: test.teacher })}
          </p>
        </div>

        <div className="flex flex-col items-end gap-3">
          {status === "finished" && result ? (
            <div className="text-right">
              <div className="text-xs text-blk-muted">{tr("student.overview_tab.rezultat")}</div>
              <div className="text-[44px] leading-[1.05] font-bold tracking-[-0.03em] tabular-nums">
                {result.score}
                <span className="text-xl font-medium tracking-normal text-blk-muted">
                  {" "}
                  / 100
                </span>
              </div>
              <div className="text-xs text-blk-muted">
                {tr("student.passed_tests.verno_iz", { correct: result.correct, total: result.total })}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-blk-border bg-[#0f0f12]/70 px-4 py-2.5">
              <Timer className="size-5 text-blk-accent" />
              <div>
                <div className="text-[11px] text-blk-muted">{tr("student.overview_tab.ostalos")}</div>
                <div className="text-xl font-semibold tabular-nums">
                  {status === "running" ? (
                    formatTimer(remainingSec)
                  ) : resuming ? (
                    <span className="block h-7 w-16 animate-pulse rounded-md bg-(--blk-track)" />
                  ) : (
                    tr("student.overview_tab.minut", { minutes: test.minutes })
                  )}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onOpen}
            disabled={resuming}
            className={primaryButtonClass}
          >
            {status === "finished" ? (
              <>
                {tr("student.overview_tab.posmotret_razbor")}
                <ArrowRight className="size-4" />
              </>
            ) : (
              <>
                <Play className="size-4" />
                {status === "running" ? tr("student.screens.prodolzhit_test") : tr("common.course_testing_tab.nachat_test")}
              </>
            )}
          </button>
        </div>
      </div>
    </Glass>
  );
}

/** Вход в Blink: экран чата — здесь же, в веб-кабинете (#blink). */
function BlinkCard() {
  return (
    <button
      type="button"
      onClick={() => openBlink()}
      className="g-surface g-pressable flex min-h-[88px] w-full items-center gap-3.5 rounded-[var(--g-radius-card)] px-5 text-left"
    >
      <span className="g-primary flex size-[46px] shrink-0 items-center justify-center rounded-[15px] text-(--g-on-accent)">
        <Sparkles className="size-[22px]" strokeWidth={1.8} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-col gap-[3px]">
        <span className="text-[15px] font-semibold">Blink AI</span>
        <span className="truncate text-[13px] text-blk-muted">
          {tr("common.blink_entry.vash_assistent")}
        </span>
      </span>
    </button>
  );
}

function NextLessonCard({ now }: { now: Date | null }) {
  const { lessons } = useCurrentStudent();
  const next = now ? findNextLesson(lessons, now) : null;

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-blk-border bg-blk-card px-[26px] py-[22px]">
      <GlassLabel>
        {valueLabel(next?.live ? tr("student.overview_tab.seychas_idet") : tr("student.screens.sleduyuschaya_para"))}
      </GlassLabel>
      {!now ? (
        <div className="h-24 animate-pulse rounded-xl bg-(--blk-surface)" />
      ) : next ? (
        <>
          <div className="flex items-center gap-2">
            <Chip className="px-2.5! py-1! text-xs!">
              {valueLabel(next.lesson.type)}
            </Chip>
            <span className="text-[13px] text-blk-muted">
              {dayLabel(next.daysAhead, next.lesson.day)}
            </span>
          </div>
          <h3 className="text-2xl leading-[1.15] font-bold tracking-[-0.02em] wrap-break-word">
            {next.lesson.subject}
          </h3>
          <div className="mt-auto flex flex-col gap-[9px] pt-2 text-sm text-[#cfd1dc]">
            <span>
              {tr("student.overview_tab.para", { value: next.lesson.slot + 1, start: slots()[next.lesson.slot].start, end: slots()[next.lesson.slot].end })}
            </span>
            <span>{formatRoom(next.lesson.room)}</span>
            <span className="text-blk-muted">{next.lesson.teacher}</span>
          </div>
        </>
      ) : (
        <p className="text-sm text-blk-muted">
          {tr("student.screens.na_etoy_nedele_par_bolshe")}
        </p>
      )}
    </section>
  );
}

function AttendanceCard() {
  const { results, attendance } = useCurrentStudent();
  const { attended, total, percent, late, latest } = attendance;
  const subjectPercent = (g: { attended: number; total: number }) =>
    attendancePercent(g.attended, g.total);
  const weakest = results
    .filter((g) => g.total > 0)
    .sort((a, b) => subjectPercent(a) - subjectPercent(b))
    .slice(0, 3);

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card px-[26px] py-[22px]">
      <GlassLabel>{tr("student.screens.poseschaemost")}</GlassLabel>
      <div className="mt-3.5 flex items-center gap-[18px]">
        <div className="relative size-[84px] shrink-0">
          <svg viewBox="0 0 84 84" className="size-full -rotate-90" aria-hidden>
            <circle
              cx="42"
              cy="42"
              r="37"
              fill="none"
              strokeWidth="5"
              className="stroke-(--blk-track)"
            />
            {total > 0 && (
              <circle
                cx="42"
                cy="42"
                r="37"
                fill="none"
                strokeWidth="5"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${percent} 100`}
                className="stroke-(--g-neon)"
              />
            )}
          </svg>
          <div className="absolute inset-0 flex items-center justify-center text-xl font-bold">
            {total ? `${percent}%` : "—"}
          </div>
        </div>
        <div className="text-sm">
          {total ? (
            <>
              <div className="font-medium">
                {tr("student.overview_tab.iz_zanyatiy", { attended, total })}
              </div>
              <div className="mt-0.5 text-xs text-blk-muted">
                {tr("student.overview_tab.s_nachala_semestra")}{" "}
                <span className="whitespace-nowrap">
                  {tr("student.overview_tab.propuscheno", { value: total - attended })}
                </span>
                {late > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span className="whitespace-nowrap">{tr("student.overview_tab.opozdaniy", { late })}</span>
                  </>
                )}
              </div>
              {latest && (
                <div className="mt-1 text-xs text-blk-muted">
                  {tr("student.overview_tab.poslednyaya_otmetka", { subject: latest.subject, formatShortDate: formatShortDate(latest.date) })}{" "}
                  <span
                    className={
                      latest.status === "late"
                        ? "text-amber-300"
                        : isPresentStatus(latest.status)
                          ? "text-emerald-300"
                          : "text-[#ff8a94]"
                    }
                  >
                    {ATTENDANCE_STATUS_LABEL[latest.status].toLowerCase()}
                  </span>
                  {latest.method === "qr" && " (QR)"}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="font-medium">{tr("student.overview_tab.otmetok_poka_net")}</div>
              <div className="mt-0.5 text-xs text-blk-muted">
                {tr("student.overview_tab.poyavyatsya_posle_pervyh_zanyatiy")}
              </div>
            </>
          )}
        </div>
      </div>
      <ul className="mt-4 flex flex-col gap-2.5">
        {weakest.map((g) => {
          const p = subjectPercent(g);
          return (
            <li key={g.subject}>
              <div className="flex justify-between gap-2 text-xs">
                <span className="truncate text-[#c9c9cf]">{g.subject}</span>
                <span className="text-blk-muted tabular-nums">{p}%</span>
              </div>
              <div className="g-bar mt-1.5">
                <i
                  className={p < 80 ? "bg-amber-300! bg-none!" : ""}
                  style={{ width: `${p}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function OverviewTab({
  now,
  session,
  assignments,
  onOpenTest,
  onOpenAssignments,
}: {
  now: Date | null;
  session: TestSession;
  assignments: Assignment[];
  onOpenTest: () => void;
  /** id — открыть задание в «Модулях»; без него — вкладку */
  onOpenAssignments: (assignmentId?: string) => void;
}) {
  const { upcoming, overdue } = splitDeadlines(assignments, now);

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="lg:col-span-3">
        <TestBanner session={session} onOpen={onOpenTest} />
      </div>
      <NextLessonCard now={now} />
      <AttendanceCard />
      <div className="flex flex-col gap-5">
      <section className="flex flex-1 flex-col rounded-2xl border border-blk-border bg-blk-card px-[26px] py-[22px]">
        <GlassLabel>{tr("student.overview_tab.blizhayshie_dedlayny")}</GlassLabel>
        {!now ? (
          <div className="mt-3 h-16 animate-pulse rounded-xl bg-(--blk-surface)" />
        ) : upcoming.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-2">
            {upcoming.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onOpenAssignments(a.id)}
                  className="w-full rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-3 text-left transition-colors hover:border-blk-accent/40"
                >
                  <div className="text-sm font-medium">{a.title}</div>
                  <div className="mt-0.5 text-xs text-blk-muted">
                    {tr("student.overview_tab.do", { subject: a.subject, deadline: a.deadline })}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-blk-muted">
            {valueLabel(overdue.length ? tr("student.overview_tab.novyh_dedlaynov_net") : tr("student.overview_tab.vse_zadaniya_sdany"))}
          </p>
        )}
        {overdue.length > 0 && (
          <>
            <div className="mt-4 flex items-center gap-2 text-xs font-medium text-[#ff8a94]">
              <CircleAlert className="size-3.5" />
              {tr("student.overview_tab.prosrocheno", { count: overdue.length })}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {overdue.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => onOpenAssignments(a.id)}
                    className="w-full rounded-xl border border-[#ff5c6c]/30 bg-[#ff5c6c]/[0.06] px-3.5 py-3 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium">{a.title}</div>
                      <span className="shrink-0 rounded-full bg-[#ff5c6c]/15 px-2 py-0.5 text-[11px] font-medium text-[#ff8a94]">
                        {tr("common.blink_screen.prosrocheno")}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-blk-muted">
                      {tr("student.overview_tab.srok_byl", { subject: a.subject, deadline: a.deadline })}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <button
          type="button"
          onClick={() => onOpenAssignments()}
          className="mt-auto flex items-center gap-1 pt-4 text-[13px] text-(--g-accent-soft) transition-opacity hover:opacity-80"
        >
          {tr("student.overview_tab.vse_zadaniya")}
          <ArrowRight className="size-3.5" />
        </button>
      </section>
      <BlinkCard />
      </div>
    </div>
  );
}
