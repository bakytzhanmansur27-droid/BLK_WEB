"use client";

import { WeekScheduleDays } from "@/components/ui/week-schedule";
import { useTeacherWeek } from "@/components/teacher/data";
import { tr } from "@/lib/i18n";

/** «Расписание» мобилки: свои пары на неделю по всем группам («Вся неделя» на «Сегодня»). */
export function ScheduleScreen({ now }: { now: Date | null }) {
  const { lessons, summary } = useTeacherWeek();
  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 text-sm text-blk-muted">{summary}</p>
      <WeekScheduleDays
        lessons={lessons}
        now={now}
        secondary={(l) => tr("teacher.schedule_screen.gruppa", { group: l.group })}
      />
    </div>
  );
}
