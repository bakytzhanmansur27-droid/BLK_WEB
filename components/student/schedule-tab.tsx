"use client";

import { WeekSchedule } from "@/components/ui/week-schedule";
import { useCurrentStudent } from "./data";
import { tr } from "@/lib/i18n";

export function ScheduleTab({ now }: { now: Date | null }) {
  const { student, lessons } = useCurrentStudent();

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-blk-muted">
        {tr("student.schedule_tab.gruppa_zanyatiy_v_nedelyu", { group: student.group, count: lessons.length })}
      </p>
      <WeekSchedule lessons={lessons} now={now} secondary={(l) => l.teacher} />
    </div>
  );
}
