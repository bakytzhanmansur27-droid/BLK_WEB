"use client";

import dynamic from "next/dynamic";
import { Users } from "lucide-react";
import { useState } from "react";
import { GlassSkeleton } from "@/components/glass/glass";
import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import { WeekSchedule } from "@/components/ui/week-schedule";
import { useTeacherId, useTeacherWeek } from "./data";
import { tr } from "@/lib/i18n";

// Экзамены — по первому открытию вкладки
const TeacherExams = dynamic(
  () => import("@/components/exams/teacher-exams").then((m) => m.TeacherExams),
  { ssr: false, loading: () => <GlassSkeleton className="h-32 rounded-2xl" /> },
);

/**
 * Вкладка «Расписание» (/teacher#schedule): «Занятия» — свои пары на неделю
 * по всем группам; «Экзамены» — «Мои экзамены» (где назначен): материалы для
 * подготовки и готовность группы. Экзамены создаёт администрация.
 */
export function ScheduleSection({ now }: { now: Date | null }) {
  const { lessons, summary } = useTeacherWeek();
  const teacherId = useTeacherId();
  const [tab, setTab] = useState<"lessons" | "exams">("lessons");
  const [examsShown, setExamsShown] = useState(false);
  if (tab === "exams" && !examsShown) setExamsShown(true);

  return (
    <div className="flex flex-col gap-4">
      <GlassTabs label={tr("common.exams.schedule_tabs")} className="w-full sm:w-fit">
        <GlassTab
          id="t-schedule-tab-lessons"
          panel="t-schedule-panel-lessons"
          active={tab === "lessons"}
          onClick={() => setTab("lessons")}
          className="flex-1 sm:flex-none"
        >
          {tr("common.exams.tab_lessons")}
        </GlassTab>
        <GlassTab
          id="t-schedule-tab-exams"
          panel="t-schedule-panel-exams"
          active={tab === "exams"}
          onClick={() => setTab("exams")}
          className="flex-1 sm:flex-none"
        >
          {tr("common.exams.tab_exams_all")}
        </GlassTab>
      </GlassTabs>
      <div
        id="t-schedule-panel-lessons"
        role="tabpanel"
        aria-labelledby="t-schedule-tab-lessons"
        hidden={tab !== "lessons"}
        className="flex flex-col gap-4"
      >
        <p className="text-sm text-blk-muted">{summary}</p>
        <WeekSchedule
          lessons={lessons}
          now={now}
          secondary={(l) => tr("teacher.schedule_screen.gruppa", { group: l.group })}
          secondaryIcon={Users}
        />
      </div>
      <div
        id="t-schedule-panel-exams"
        role="tabpanel"
        aria-labelledby="t-schedule-tab-exams"
        hidden={tab !== "exams"}
        className="max-w-4xl"
      >
        {examsShown && teacherId && <TeacherExams teacherId={teacherId} />}
      </div>
    </div>
  );
}
