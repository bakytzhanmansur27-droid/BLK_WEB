"use client";

import { Clock, MapPin, User, type LucideIcon } from "lucide-react";
import { useState } from "react";
import {
  DAYS,
  formatRoom,
  pairsLabel,
  slots,
  weekdayIndex,
  type LessonType,
  type LessonView,
} from "@/lib/data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Расписание на неделю — общее для студента (вторая строка — преподаватель)
 * и преподавателя (вторая строка — группа): сетка Пн–Сб в веб-кабинете
 * (WeekSchedule) и дни чипами в мобилке (WeekScheduleDays).
 */
type Props = {
  lessons: LessonView[];
  /** null — до гидратации («сегодня» не отмечается) */
  now: Date | null;
  /** Вторая строка пары: преподаватель у студента, группа у преподавателя */
  secondary: (lesson: LessonView) => string;
  /** Иконка второй строки в веб-сетке */
  secondaryIcon?: LucideIcon;
};

const typeStripe: Record<LessonType, string> = {
  Лекция: "bg-blk-accent",
  Практика: "bg-[#c9c9cf]",
  Лабораторная: "bg-sky-300",
};

const byDay = (lessons: LessonView[], day: number) =>
  lessons.filter((l) => l.day === day).sort((a, b) => a.slot - b.slot);

/** Веб-кабинет: карточки дней Пн–Сб, сегодняшний — с акцентом. */
export function WeekSchedule({
  lessons: weekLessons,
  now,
  secondary,
  secondaryIcon: SecondaryIcon = User,
}: Props) {
  const today = now ? weekdayIndex(now) : -2;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {DAYS.map((d, dayIdx) => {
        const lessons = byDay(weekLessons, dayIdx);
        const isToday = dayIdx === today;
        return (
          <section
            key={d.full}
            aria-label={d.full}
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
                  {tr("common.week_schedule.segodnya")}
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
                  className="relative overflow-hidden rounded-xl border border-blk-border bg-(--blk-surface) py-2.5 pr-3 pl-4"
                >
                  <span
                    className={`absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full ${typeStripe[l.type]}`}
                  />
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1 text-[#c9c9cf] tabular-nums">
                      <Clock className="size-3" />
                      {slots()[l.slot].start}–{slots()[l.slot].end}
                    </span>
                    <span className="text-blk-muted">{valueLabel(l.type)}</span>
                  </div>
                  <div className="mt-1 text-sm font-medium">{l.subject}</div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-blk-muted">
                    <span className="flex items-center gap-1">
                      <MapPin className="size-3" />
                      {formatRoom(l.room)}
                    </span>
                    <span className="flex items-center gap-1">
                      <SecondaryIcon className="size-3" />
                      {secondary(l)}
                    </span>
                  </div>
                </li>
              ))}
              {lessons.length === 0 && (
                <li className="py-6 text-center text-sm text-blk-muted">
                  {tr("common.week_schedule.net_zanyatiy")}
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const typeDot: Record<LessonType, string> = {
  Лекция: "bg-blk-accent",
  Практика: "bg-[#c9c9cf]",
  Лабораторная: "bg-sky-300",
};

/** Мобилка: дни чипами (сегодня — по умолчанию), пары выбранного дня. Текст — не меньше 14px. */
export function WeekScheduleDays({
  lessons: weekLessons,
  now,
  secondary,
}: Props) {
  const today = now ? weekdayIndex(now) : -1;
  const [picked, setPicked] = useState<number | null>(null);
  const day = picked ?? Math.max(today, 0);
  const lessons = byDay(weekLessons, day);

  return (
    <div className="flex flex-col gap-4">
      <div data-no-swipe className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {DAYS.map((d, i) => {
          const active = i === day;
          return (
            <button
              key={d.full}
              type="button"
              onClick={() => setPicked(i)}
              aria-pressed={active}
              className={`relative flex min-w-14 shrink-0 flex-col items-center rounded-2xl px-3 py-2.5 ${
                active
                  ? "bg-blk-accent text-(--blk-on-accent)"
                  : "bg-blk-card text-[#c9c9cf]"
              }`}
            >
              <span className="text-sm font-semibold">{d.short}</span>
              <span
                className={`text-sm ${active ? "text-(--blk-on-accent)/70" : "text-blk-muted"}`}
              >
                {tr("common.week_schedule.par", { count: weekLessons.filter((l) => l.day === i).length })}
              </span>
              {i === today && !active && (
                <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-blk-accent" />
              )}
            </button>
          );
        })}
      </div>

      <h2 className="px-1 text-lg font-semibold">
        {DAYS[day].full}
        {day === today && (
          <span className="ml-2 text-sm font-normal text-blk-accent">
            {tr("common.week_schedule.segodnya_2")}
          </span>
        )}
      </h2>

      <div className="flex flex-col gap-2.5">
        {lessons.map((l) => (
          <div
            key={l.id}
            className="flex gap-3 rounded-2xl border border-blk-border bg-blk-card p-4"
          >
            <div className="w-12 shrink-0 text-center">
              <div className="text-sm font-semibold tabular-nums">
                {slots()[l.slot].start}
              </div>
              <div className="text-sm text-blk-muted tabular-nums">
                {slots()[l.slot].end}
              </div>
            </div>
            <div className="min-w-0 flex-1 border-l border-blk-border pl-3">
              <div className="flex items-center gap-1.5 text-sm text-blk-muted">
                <span className={`size-1.5 rounded-full ${typeDot[l.type]}`} />
                {valueLabel(l.type)}
              </div>
              <div className="mt-0.5 text-sm font-medium">{l.subject}</div>
              <div className="mt-1 text-sm text-blk-muted">
                {formatRoom(l.room)} · {secondary(l)}
              </div>
            </div>
          </div>
        ))}
        {lessons.length === 0 && (
          <p className="rounded-2xl bg-blk-card px-4 py-8 text-center text-sm text-blk-muted">
            {tr("common.week_schedule.v_etot_den_zanyatiy_net")}
          </p>
        )}
      </div>
    </div>
  );
}
