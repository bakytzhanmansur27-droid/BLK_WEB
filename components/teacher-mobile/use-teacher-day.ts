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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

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
    if (!now) return tr("teacher.use_teacher_day.zagruzhaem_raspisanie");
    const upcoming = today.find((l) => qrWindow(l.slot, now) === "before");
    if (upcoming)
      return `${qrButtonHint(upcoming.slot, "before")} · ${upcoming.subject}, ${upcoming.group}`;
    if (!next) return tr("teacher.current_lesson.v_raspisanii_net_vashih_par");
    const slot = slots()[next.lesson.slot];
    return tr("teacher.use_teacher_day.blizhayshaya_para", { value: valueLabel(today.length ? tr("teacher.use_teacher_day.segodnya_par_bolshe_net") : tr("teacher.current_lesson.segodnya_par_net")), nextDayLabel: nextDayLabel(next), value2: next.lesson.slot + 1, start: slot.start, end: slot.end, subject: next.lesson.subject, group: next.lesson.group });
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
