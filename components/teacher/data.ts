"use client";

import {
  compareGroupCodes,
  almatyMinutes,
  attendanceFor,
  attendanceStatus,
  lessonStatus,
  groupAttendance,
  groupRoster,
  isoDate,
  nearestDay,
  pairsLabel,
  splitName,
  teacherLessons,
  type Database,
  type LessonView,
  type Student,
} from "@/lib/data";
import { useDatabase, useSessionIds } from "@/lib/data/provider";
import { tr, intlLocale, pluralForm } from "@/lib/i18n";

/** Занятие в кабинете преподавателя — занятие из общего расписания с названиями. */
export type TodayLesson = LessonView;

export type GroupInfo = {
  id: string;
  course: number;
  /** Дисциплины, которые преподаватель ведёт у группы */
  subject: string;
  /** Посещаемость на парах этого преподавателя, % */
  attendance: number;
  students: Student[];
};

/** Группы, у которых преподаватель ведёт занятия. */
export function teacherGroups(db: Database, teacherId: string): GroupInfo[] {
  const lessons = db.lessons.filter((l) => l.teacherId === teacherId);
  const groupIds = [...new Set(lessons.map((l) => l.group))].sort(
    compareGroupCodes,
  );
  return groupIds.map((id) => {
    const subjects = [
      ...new Set(
        lessons
          .filter((l) => l.group === id)
          .map(
            (l) => db.subjects.find((s) => s.id === l.subjectId)?.name ?? "—",
          ),
      ),
    ];
    return {
      id,
      course: db.groups.find((g) => g.id === id)?.course ?? 1,
      subject: subjects.join(", "),
      attendance: groupAttendance(db, id, teacherId).percent,
      students: groupRoster(db, id),
    };
  });
}

export type WorkDay = {
  lessons: LessonView[];
  date: Date;
  /** YYYY-MM-DD — ключ для записей журнала */
  iso: string;
  isToday: boolean;
  /** «сегодня», «завтра», «четверг» */
  label: string;
};

/**
 * Учебный день кабинета: сегодня, а если сегодня пар нет — ближайший
 * следующий (direction = 1, для плана) или последний прошедший
 * (direction = -1, для журнала: отмечать будущие пары нельзя).
 */
export function teacherWorkDay(
  lessons: LessonView[],
  now: Date,
  direction: 1 | -1 = 1,
): WorkDay | null {
  const day = nearestDay(lessons, now, { direction });
  if (!day) return null;
  const label =
    day.daysAhead === 0
      ? tr("common.week_schedule.segodnya_2")
      : day.daysAhead === 1
        ? tr("common.teacher_data.zavtra")
        : day.daysAhead === -1
          ? tr("common.teacher_data.vchera")
          : day.date.toLocaleDateString(intlLocale(), {
              weekday: "long",
              day: "numeric",
              month: "long",
            });
  return {
    lessons: day.lessons,
    date: day.date,
    iso: isoDate(day.date),
    isToday: day.daysAhead === 0,
    label,
  };
}

export type PastLesson = {
  lesson: LessonView;
  /** YYYY-MM-DD */
  iso: string;
  /** Журнал пары заполнен (есть хоть одна отметка) */
  marked: boolean;
  /** Отсутствовали (без уважительной причины) */
  absent: number;
  /** Кто отсутствовал (id студентов) */
  absentIds: string[];
};

/**
 * Последняя прошедшая пара преподавателя: закончившаяся сегодня (время —
 * Алматы, как у QR) или последняя в прошлый учебный день.
 */
export function lastPastLesson(
  db: Database,
  lessons: LessonView[],
  now: Date,
): PastLesson | null {
  const today = nearestDay(lessons, now, { direction: -1 });
  const nowMin = almatyMinutes(now);
  let found: { lesson: LessonView; date: Date } | null = null;
  if (today?.daysAhead === 0) {
    const done = today.lessons.filter(
      (l) => lessonStatus(l, nowMin) === "done",
    );
    if (done.length) found = { lesson: done[done.length - 1], date: now };
  }
  if (!found) {
    const prev = nearestDay(lessons, now, {
      direction: -1,
      includeToday: false,
    });
    if (prev)
      found = {
        lesson: prev.lessons[prev.lessons.length - 1],
        date: prev.date,
      };
  }
  if (!found) return null;
  const iso = isoDate(found.date);
  const records = attendanceFor(db, found.lesson.id, iso);
  const absentIds = records
    .filter((r) => attendanceStatus(r) === "absent")
    .map((r) => r.studentId);
  return {
    lesson: found.lesson,
    iso,
    marked: records.length > 0,
    absent: absentIds.length,
    absentIds,
  };
}

/** Id преподавателя, чей кабинет открыт (сессия Supabase или демо). */
export function useTeacherId() {
  // Кабинет рендерится только после RoleGate — id уже есть
  return useSessionIds().teacherId ?? "";
}

/** Преподаватель, чей кабинет открыт. */
export function useCurrentTeacher() {
  const db = useDatabase();
  const id = useTeacherId();
  const teacher = db.teachers.find((t) => t.id === id);
  const { lastName, firstName } = splitName(teacher?.name ?? "Преподаватель");
  return { id, teacher, lastName, firstName };
}

function groupsLabel(n: number) {
  return pluralForm(
    n,
    tr("common.teacher_data.gruppa", { n }),
    tr("common.teacher_data.gruppy", { n }),
    tr("common.teacher_data.grupp", { n }),
  );
}

/**
 * Неделя преподавателя: все его пары (все группы и дисциплины) и сводка
 * «12 пар в неделю · 3 группы» — вкладка «Расписание» и экран мобилки.
 */
export function useTeacherWeek() {
  const lessons = teacherLessons(useDatabase(), useTeacherId());
  const groups = new Set(lessons.map((l) => l.group)).size;
  return {
    lessons,
    summary: tr("common.teacher_data.v_nedelyu", { pairsLabel: pairsLabel(lessons.length), groupsLabel: groupsLabel(groups) }),
  };
}

/** Группы текущего преподавателя — для тестов, заданий и отчетов. */
export function useTeacherGroups() {
  return teacherGroups(useDatabase(), useTeacherId());
}
