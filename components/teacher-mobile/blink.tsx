"use client";

import { useMemo } from "react";
import {
  compareGroupCodes,
  currentAverage,
  groupRoster,
  studentName,
  studentResults,
  teacherLessons,
  type Database,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { ROLE_HOME } from "@/lib/supabase/home";
import type {
  BlinkContext,
  BlinkGroupStats,
  BlinkTeacherTest,
} from "@/lib/blink";
import {
  BlinkScreen,
  type BlinkScreenProps,
} from "@/components/blink/blink-screen";
import { submissionViews } from "@/components/teacher/assignments-data";
import {
  lastPastLesson,
  useCurrentTeacher,
  useTeacherId,
} from "@/components/teacher/data";

/**
 * Ведомость и тесты — только в полной версии: кнопки ответов — ссылки туда.
 * Расписание — экран мобилки (actions), ссылка — запасная.
 */
const FULL_VERSION = {
  gradebook: `${ROLE_HOME.teacher}#gradebook`,
  tests: `${ROLE_HOME.teacher}#tests`,
  schedule: `${ROLE_HOME.teacher}#schedule`,
};

/**
 * Blink преподавателя — экран мобилки (/m/teacher#blink,
 * teacher-mobile-app.tsx): QR, журнал и проверка — её экраны (actions).
 */
export function TeacherBlink({
  actions,
  active,
}: Pick<BlinkScreenProps, "actions" | "active">) {
  const contextAt = useTeacherBlinkContext();
  return (
    <BlinkScreen
      role="teacher"
      contextAt={contextAt}
      actions={{ ...FULL_VERSION, ...actions }}
      active={active}
    />
  );
}

/**
 * Успеваемость: каждая группа × дисциплина, которую преподаватель ведёт по
 * расписанию. Балл студента — итог, иначе текущий средний (studentResults,
 * как в «Оценках» студента); средний по группе — currentAverage.
 */
function groupStats(db: Database, teacherId: string): BlinkGroupStats[] {
  const pairs = new Map<string, { group: string; subjectId: string }>();
  for (const l of db.lessons)
    if (l.teacherId === teacherId)
      pairs.set(`${l.group}:${l.subjectId}`, {
        group: l.group,
        subjectId: l.subjectId,
      });

  return [...pairs.values()]
    .sort((a, b) => compareGroupCodes(a.group, b.group))
    .map(({ group, subjectId }) => {
      const students = groupRoster(db, group).map((s) => {
        const r = studentResults(db, s.id).find(
          (x) => x.subjectId === subjectId,
        );
        return {
          id: s.id,
          name: s.name,
          score: r?.final ?? r?.current ?? null,
        };
      });
      const scores = students.flatMap((s) =>
        s.score === null ? [] : [{ score: s.score }],
      );
      return {
        group,
        subject: db.subjects.find((s) => s.id === subjectId)?.name ?? "—",
        average: currentAverage(scores),
        students,
      };
    });
}

/** Свои активные тесты: сколько студентов группы уже сдали. */
function activeTests(db: Database, teacherId: string): BlinkTeacherTest[] {
  return db.tests
    .filter((t) => t.teacherId === teacherId && t.status === "Активен")
    .map((t) => ({
      title: t.title,
      group: t.group,
      subject: db.subjects.find((s) => s.id === t.subjectId)?.name ?? "—",
      submitted: db.testResults.filter((r) => r.testId === t.id).length,
      total: groupRoster(db, t.group).length,
    }));
}

/**
 * Снимок данных преподавателя для Blink — только свои пары, свои задания и
 * группы, которые он ведёт (как в кабинете; в Supabase — ещё и RLS).
 */
function useTeacherBlinkContext() {
  const db = useDatabase();
  const teacherId = useTeacherId();
  const { firstName, lastName } = useCurrentTeacher();
  const groups = useMemo(() => groupStats(db, teacherId), [db, teacherId]);
  const tests = activeTests(db, teacherId);
  const lessons = teacherLessons(db, teacherId);
  const toReview = submissionViews(db, teacherId)
    .filter((s) => s.status === "На проверке")
    .map((s) => ({
      id: s.id,
      studentId: s.studentId,
      student: s.student,
      group: s.group,
      assignment: s.assignment,
      submittedAt: s.submittedAt,
      late: s.late,
    }));

  return (now: Date): BlinkContext => {
    const past = lastPastLesson(db, lessons, now);
    return {
      role: "teacher",
      now,
      name: firstName || lastName,
      lessons,
      toReview,
      lastLesson: past && {
        lesson: past.lesson,
        iso: past.iso,
        marked: past.marked,
        absent: past.absentIds.map((id) => ({
          id,
          name: studentName(db, id),
        })),
      },
      groups,
      tests,
    };
  };
}
