"use client";

import { Clock, MapPin, User } from "lucide-react";
import {
  DAYS,
  formatRoom,
  pairsLabel,
  slots,
  weekdayIndex,
  type LessonType,
} from "@/lib/data";
import { useCurrentStudent } from "./data";

const typeStripe: Record<LessonType, string> = {
  Лекция: "bg-blk-accent",
  Практика: "bg-violet-300",
  Лабораторная: "bg-sky-300",
};

export function ScheduleTab({ now }: { now: Date | null }) {
  const { student, lessons: weekLessons } = useCurrentStudent();
  const today = now ? weekdayIndex(now) : -2;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-blk-muted">
        Группа {student.group} · {weekLessons.length} занятий в неделю
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {DAYS.map((d, dayIdx) => {
          const lessons = weekLessons
            .filter((l) => l.day === dayIdx)
            .sort((a, b) => a.slot - b.slot);
          const isToday = dayIdx === today;
          return (
            <section
              key={d.full}
              className={`rounded-2xl border bg-blk-card ${
                isToday
                  ? "border-blk-accent/40 shadow-[0_12px_40px_-20px_color-mix(in_srgb,var(--color-blk-accent)_50%,transparent)]"
                  : "border-blk-border"
              }`}
            >
              <div className="flex items-center justify-between border-b border-blk-border px-5 py-3.5">
                <h3 className="font-medium">{d.full}</h3>
                {isToday ? (
                  <span className="rounded-full bg-blk-accent/15 px-2 py-0.5 text-[11px] font-medium text-blk-accent">
                    Сегодня
                  </span>
                ) : (
                  <span className="text-xs text-blk-muted">
                    {pairsLabel(lessons.length)}
                  </span>
                )}
              </div>
              <ul className="flex flex-col gap-2 p-3">
                {lessons.map((l) => (
                  <li
                    key={l.id}
                    className="relative overflow-hidden rounded-xl border border-blk-border bg-[#17171b] py-2.5 pr-3 pl-4"
                  >
                    <span
                      className={`absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full ${typeStripe[l.type]}`}
                    />
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1 text-[#c9c9cf] tabular-nums">
                        <Clock className="size-3" />
                        {slots()[l.slot].start}–{slots()[l.slot].end}
                      </span>
                      <span className="text-blk-muted">{l.type}</span>
                    </div>
                    <div className="mt-1 text-sm font-medium">{l.subject}</div>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-blk-muted">
                      <span className="flex items-center gap-1">
                        <MapPin className="size-3" />
                        {formatRoom(l.room)}
                      </span>
                      <span className="flex items-center gap-1">
                        <User className="size-3" />
                        {l.teacher}
                      </span>
                    </div>
                  </li>
                ))}
                {lessons.length === 0 && (
                  <li className="py-6 text-center text-sm text-blk-muted">
                    Нет занятий
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
