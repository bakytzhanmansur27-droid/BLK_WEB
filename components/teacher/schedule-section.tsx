"use client";

import { Users } from "lucide-react";
import { WeekSchedule } from "@/components/ui/week-schedule";
import { useTeacherWeek } from "./data";
import { tr } from "@/lib/i18n";

/** Вкладка «Расписание» (/teacher#schedule): свои пары на неделю по всем группам. */
export function ScheduleSection({ now }: { now: Date | null }) {
  const { lessons, summary } = useTeacherWeek();

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-blk-muted">{summary}</p>
      <WeekSchedule
        lessons={lessons}
        now={now}
        secondary={(l) => tr("teacher.schedule_screen.gruppa", { group: l.group })}
        secondaryIcon={Users}
      />
    </div>
  );
}
