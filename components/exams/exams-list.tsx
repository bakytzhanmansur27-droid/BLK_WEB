"use client";

import { CalendarX2, ChevronDown } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { EmptyState, GlassSkeleton } from "@/components/glass/glass";
import { selectClass } from "@/components/ui/modal";
import {
  EXAM_PERIODS,
  examDayTitle,
  groupByDate,
  inPeriod,
  isPastExam,
  type Exam,
  type ExamPeriod,
} from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";
import type { ExamsState } from "./use-exams";

const ALL = "";

/** Экзамены по датам: «Понедельник, 14 декабря» и карточки дня. */
export function ExamDays({
  exams,
  render,
}: {
  exams: Exam[];
  render: (exam: Exam) => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      {groupByDate(exams).map((day) => (
        <section key={day.date} aria-label={examDayTitle(day.date)} className="flex flex-col gap-2.5">
          <h3 className="text-sm font-medium text-[#c9c9cf]">
            {examDayTitle(day.date)}
          </h3>
          {day.exams.map((exam) => (
            <div key={exam.id}>{render(exam)}</div>
          ))}
        </section>
      ))}
    </div>
  );
}

/**
 * Экзамены студента (вкладки «Экзамены» и «ИГА»): фильтр по дисциплине и
 * периоду, дни по порядку, прошедшие — свёрнуты в «Прошедшие».
 */
export function ExamsList({
  state,
  exams,
  now,
  iga,
  renderCard,
}: {
  state: ExamsState;
  exams: Exam[];
  now: Date | null;
  /** true — вкладка «ИГА», иначе экзамены и зачёты */
  iga: boolean;
  renderCard: (exam: Exam, past: boolean) => ReactNode;
}) {
  const [subject, setSubject] = useState(ALL);
  const [period, setPeriod] = useState<ExamPeriod>("all");
  const own = useMemo(
    () => exams.filter((e) => (e.kind === "iga") === iga),
    [exams, iga],
  );
  const subjects = useMemo(
    () => [...new Set(own.map((e) => e.subject))].sort((a, b) => a.localeCompare(b)),
    [own],
  );

  if (state.status === "loading")
    return (
      <div aria-busy className="flex flex-col gap-3">
        <GlassSkeleton className="h-5 w-48 rounded-lg" />
        <GlassSkeleton className="h-32 rounded-2xl" />
        <GlassSkeleton className="h-32 rounded-2xl" />
      </div>
    );
  if (state.status === "error")
    return <EmptyState text={state.message} />;
  if (!own.length)
    return (
      <EmptyState
        icon={<CalendarX2 aria-hidden className="size-6 text-blk-muted" />}
        text={iga ? tr("common.exams.empty_iga") : tr("common.exams.empty")}
      />
    );

  const filtered = own.filter(
    (e) =>
      (subject === ALL || e.subject === subject) &&
      (!now || inPeriod(e, period, now)),
  );
  const upcoming = now ? filtered.filter((e) => !isPastExam(e, now)) : filtered;
  const past = now ? filtered.filter((e) => isPastExam(e, now)) : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label={tr("common.exams.filters")}>
        <label className="sr-only" htmlFor={`exam-subject-${iga}`}>
          {tr("common.exams.filter_subject")}
        </label>
        <select
          id={`exam-subject-${iga}`}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className={`${selectClass} min-w-0 flex-1 sm:flex-none`}
        >
          <option value={ALL}>{tr("common.exams.all_subjects")}</option>
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`exam-period-${iga}`}>
          {tr("common.exams.filter_period")}
        </label>
        <select
          id={`exam-period-${iga}`}
          value={period}
          onChange={(e) => setPeriod(e.target.value as ExamPeriod)}
          className={selectClass}
        >
          {EXAM_PERIODS.map((p) => (
            <option key={p} value={p}>
              {tr(`common.exams.period_${p}`)}
            </option>
          ))}
        </select>
      </div>

      {upcoming.length ? (
        <ExamDays exams={upcoming} render={(e) => renderCard(e, false)} />
      ) : (
        <EmptyState text={tr("common.exams.empty_filtered")} />
      )}

      {past.length > 0 && (
        <details className="group rounded-2xl border border-blk-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm text-[#c9c9cf] [&::-webkit-details-marker]:hidden">
            {tr("common.exams.past", { count: past.length })}
            <ChevronDown
              aria-hidden
              className="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="px-3 pb-3">
            <ExamDays exams={[...past].reverse()} render={(e) => renderCard(e, true)} />
          </div>
        </details>
      )}
    </div>
  );
}

export type ScheduleTabId = "lessons" | "exams" | "iga" | "plan";
