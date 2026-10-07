"use client";

import {
  findNextLesson,
  parseIsoDate,
  qrButtonHint,
  qrWindow,
  semesterStart,
  slots,
  teacherLessons,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { submissionViews } from "@/components/teacher/assignments-data";
import { nextDayLabel } from "@/components/teacher/current-lesson";
import {
  lastPastLesson,
  teacherWorkDay,
  useTeacherId,
  type TodayLesson,
} from "@/components/teacher/data";

/**
 * День преподавателя для мобилки — те же селекторы, что у веб-кабинета
 * (teacher-dashboard.tsx): план на ближайший учебный день, день журнала
 * (сегодня или последний прошедший), текущая/следующая пара, прошлая пара
 * и работы на проверке. now = null — до гидратации.
 */
export function useTeacherDay(now: Date | null) {
  const db = useDatabase();
  const teacherId = useTeacherId();
  const lessons = teacherLessons(db, teacherId);
  // До гидратации времени нет — считаем от начала семестра
  const base = now ?? parseIsoDate(semesterStart());
  const planDay = teacherWorkDay(lessons, base, 1);
  const journalDay = teacherWorkDay(lessons, base, -1);
  const next = now ? findNextLesson(lessons, now) : null;
  const past = now ? lastPastLesson(db, lessons, now) : null;
  const toReview = submissionViews(db, teacherId).filter(
    (s) => s.status === "На проверке",
  ).length;

  // Пара, на которую сейчас можно открыть QR (за 10 мин до начала и до конца)
  const today = planDay?.isToday ? planDay.lessons : [];
  const qrLesson: TodayLesson | null =
    (now && today.find((l) => qrWindow(l.slot, now) === "open")) || null;

  /** Почему QR сейчас недоступен и когда будет — для подсказки */
  function qrUnavailable(): string {
    if (!now) return "Загружаем расписание…";
    const upcoming = today.find((l) => qrWindow(l.slot, now) === "before");
    if (upcoming)
      return `${qrButtonHint(upcoming.slot, "before")} · ${upcoming.subject}, ${upcoming.group}`;
    if (!next) return "В расписании нет ваших пар";
    const slot = slots()[next.lesson.slot];
    return `${today.length ? "Сегодня пар больше нет" : "Сегодня пар нет"}. Ближайшая — ${nextDayLabel(next)}, ${next.lesson.slot + 1} пара ${slot.start}–${slot.end} · ${next.lesson.subject}, ${next.lesson.group}`;
  }

  return {
    lessons,
    planDay,
    journalDay,
    next,
    past,
    toReview,
    qrLesson,
    qrUnavailable,
  };
}

export type TeacherDay = ReturnType<typeof useTeacherDay>;
