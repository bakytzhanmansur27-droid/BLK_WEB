"use client";

import { CalendarDays, Gauge, GraduationCap } from "lucide-react";
import { useState } from "react";
import { EmptyState, GlassSkeleton } from "@/components/glass/glass";
import { WeekSchedule } from "@/components/ui/week-schedule";
import { ExamCard } from "@/components/exams/exam-card";
import { ExamDays } from "@/components/exams/exams-list";
import { GroupReadinessModal } from "@/components/exams/group-readiness-modal";
import { useExams } from "@/components/exams/use-exams";
import { lessonView, type Database } from "@/lib/data";
import { isPastExam, type Exam } from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";

/**
 * Расписание группы на неделю и её экзамены с готовностью (только чтение):
 * пары меняет администрация, материалы экзамена — назначенный преподаватель.
 */
export function SchedulePanel({
  db,
  group,
  now,
}: {
  db: Database;
  group: string;
  now: Date | null;
}) {
  const lessons = db.lessons.filter((l) => l.group === group).map((l) => lessonView(db, l));
  const { state, exams } = useExams((e) => e.group === group);
  const [readiness, setReadiness] = useState<Exam | null>(null);
  const upcoming = now ? exams.filter((e) => !isPastExam(e, now)) : exams;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="curator-week" className="flex flex-col gap-3">
        <h3 id="curator-week" className="flex items-center gap-2 text-base font-semibold">
          <CalendarDays aria-hidden className="size-4 text-blk-muted" />
          {tr("teacher.curator.week")}
        </h3>
        {lessons.length ? (
          <WeekSchedule
            lessons={lessons}
            now={now}
            secondary={(l) => l.teacher}
          />
        ) : (
          <EmptyState text={tr("teacher.curator.no_lessons")} />
        )}
      </section>

      <section aria-labelledby="curator-exams" className="flex max-w-4xl flex-col gap-3">
        <h3 id="curator-exams" className="flex items-center gap-2 text-base font-semibold">
          <GraduationCap aria-hidden className="size-4 text-blk-muted" />
          {tr("teacher.curator.exams")}
        </h3>
        {state.status === "loading" ? (
          <GlassSkeleton className="h-28 rounded-2xl" />
        ) : state.status === "error" ? (
          <EmptyState text={state.message} />
        ) : !upcoming.length ? (
          <EmptyState text={tr("teacher.curator.no_exams")} />
        ) : (
          <ExamDays
            exams={upcoming}
            render={(exam) => (
              <ExamCard
                exam={exam}
                now={now}
                showGroup={false}
                action={
                  <button
                    type="button"
                    onClick={() => setReadiness(exam)}
                    className="flex min-h-9 items-center gap-1.5 rounded-xl border border-blk-border px-3 text-sm text-[#c9c9cf] hover:bg-(--blk-surface-2)"
                  >
                    <Gauge aria-hidden className="size-4" />
                    {tr("common.exams.group_readiness")}
                  </button>
                }
              />
            )}
          />
        )}
      </section>

      {readiness && <GroupReadinessModal exam={readiness} onClose={() => setReadiness(null)} />}
    </div>
  );
}
