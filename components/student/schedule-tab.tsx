"use client";

import { WeekSchedule } from "@/components/ui/week-schedule";
import { useCurrentStudent } from "./data";

export function ScheduleTab({ now }: { now: Date | null }) {
  const { student, lessons } = useCurrentStudent();

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-blk-muted">
        Группа {student.group} · {lessons.length} занятий в неделю
      </p>
      <WeekSchedule lessons={lessons} now={now} secondary={(l) => l.teacher} />
    </div>
  );
}
