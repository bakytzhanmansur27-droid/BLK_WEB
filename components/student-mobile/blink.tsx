"use client";

import { useEffect, useState } from "react";
import type { BlinkContext } from "@/lib/blink";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  BlinkScreen,
  type BlinkScreenProps,
} from "@/components/blink/blink-screen";
import {
  activeTest,
  isOverdue,
  studentCourse,
  studentTestResults,
  useCurrentStudent,
} from "@/components/student/data";
import { useAssignments } from "@/components/student/use-solution-upload";
import { useMyProfile } from "./my-profile";
import { pendingByUrgency, timeLeft } from "./pending";

/**
 * Blink студента — экран кабинета (/m/student#blink, mobile-app.tsx; веб —
 * components/student/web-blink.tsx): ник и настройки — из MyProfileProvider,
 * кнопки под ответами — экраны кабинета.
 */
export function StudentBlink(
  props: Pick<BlinkScreenProps, "actions" | "active" | "wide">,
) {
  const contextAt = useStudentBlinkContext();
  return <BlinkScreen role="student" contextAt={contextAt} {...props} />;
}

/**
 * Снимок данных студента для Blink — теми же функциями, что и экраны
 * мобилки (useCurrentStudent, задания по срочности, timeLeft).
 */
function useStudentBlinkContext() {
  const db = useDatabase();
  const api = useDataApi();
  const { student, lessons, results, gpa } = useCurrentStudent();
  // Несданный активный тест: начат ли (start_test) — спросим сервер, как
  // useTestSession; остаток — по часам сервера
  const pending = activeTest(db, student.id, null);
  const pendingId =
    pending &&
    !db.testResults.some(
      (r) => r.testId === pending.id && r.studentId === student.id,
    )
      ? pending.id
      : null;
  const [attempt, setAttempt] = useState<{
    testId: string;
    deadline: number;
  } | null>(null);
  useEffect(() => {
    if (!pendingId) return;
    let alive = true;
    api
      .getTestAttempt(pendingId)
      .then((a) => {
        if (alive)
          setAttempt(
            a
              ? {
                  testId: pendingId,
                  deadline: Date.now() + a.remainingSec * 1000,
                }
              : null,
          );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pendingId, api]);
  const { assignments } = useAssignments();
  const { profile } = useMyProfile();
  const name = profile?.nickname ?? student.name.split(" ")[0];
  // Нескрытые модули своей группы — как экран «Учёба»
  const course = studentCourse(db, student.id, assignments);
  const modules = course.flatMap((s) =>
    s.modules.map(({ module: m, files, videos, assignments: tasks }) => ({
      id: m.id,
      title: m.title,
      subject: s.subject,
      group: m.group,
      checkpoint: m.checkpoint,
      files: files.length,
      videos: videos.length,
      assignments: tasks.length,
      pending: tasks.filter((a) => a.status === "Не сдано").length,
      hidden: false,
    })),
  );
  const moduleTitle = new Map(modules.map((m) => [m.id, m.title]));

  return (now: Date): BlinkContext => {
    const test = activeTest(db, student.id, now);
    const result =
      test &&
      db.testResults.find(
        (r) => r.testId === test.id && r.studentId === student.id,
      );
    return {
      role: "student",
      now,
      name,
      group: student.group,
      lessons,
      results,
      gpa,
      deadlines: pendingByUrgency(assignments, now).map((a) => ({
        id: a.id,
        title: a.title,
        subject: a.subject,
        deadlineAt: a.deadlineAt,
        deadline: a.deadline,
        module: moduleTitle.get(a.moduleId),
        overdue: isOverdue(a, now),
        left: timeLeft(a.deadlineAt, now),
      })),
      modules,
      passedTests: studentTestResults(db, student.id)
        .flatMap((g) => g.tests)
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
        .map(({ title, subject, score, correct, total }) => ({
          title,
          subject,
          score,
          correct,
          total,
        })),
      test: test && {
        title: test.title,
        subject: test.subject,
        minutes: test.minutes,
        finished: test.finished,
        score: result?.score ?? null,
        attempt:
          !result && attempt?.testId === test.id
            ? {
                minutesLeft: Math.max(
                  0,
                  Math.ceil((attempt.deadline - now.getTime()) / 60_000),
                ),
              }
            : null,
      },
    };
  };
}
