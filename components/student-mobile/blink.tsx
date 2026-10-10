"use client";

import { useEffect, useState } from "react";
import type { BlinkContext } from "@/lib/blink";
import { RUN_TEST_HASH } from "@/lib/blink/ai";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { BlinkScreen } from "@/components/blink/blink-screen";
import {
  activeTest,
  isOverdue,
  useCurrentStudent,
} from "@/components/student/data";
import { useAssignments } from "@/components/student/use-solution-upload";
import { MyProfileProvider, useMyProfile } from "./my-profile";
import { pendingByUrgency, timeLeft } from "./study-screen";

/** Кнопки под ответами → экраны мобилки (/m/student#…, см. mobile-app.tsx). */
const HREFS = {
  home: "/m/student",
  test: `/m/student#${RUN_TEST_HASH}`,
  schedule: "/m/student#schedule",
  grades: "/m/student#grades",
  study: "/m/student#study",
};

/** Blink студента: /m/student/blink. */
export function StudentBlinkApp() {
  return (
    <MyProfileProvider>
      <StudentBlink />
    </MyProfileProvider>
  );
}

function StudentBlink() {
  const contextAt = useStudentBlinkContext();
  return (
    <BlinkScreen
      role="student"
      contextAt={contextAt}
      hrefs={HREFS}
      home="/m/student"
      tagline="твой учебный ассистент"
    />
  );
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
        overdue: isOverdue(a, now),
        left: timeLeft(a.deadlineAt, now),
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
