"use client";

import type { BlinkContext } from "@/lib/blink";
import { BlinkScreen } from "@/components/blink/blink-screen";
import { isOverdue, useCurrentStudent } from "@/components/student/data";
import { useAssignments } from "@/components/student/use-solution-upload";
import { MyProfileProvider, useMyProfile } from "./my-profile";
import { pendingByUrgency, timeLeft } from "./study-screen";

/** Кнопки под ответами → экраны мобилки (/m/student#…, см. mobile-app.tsx). */
const HREFS = {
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
  const { student, lessons, results, gpa } = useCurrentStudent();
  const { assignments } = useAssignments();
  const { profile } = useMyProfile();
  const name = profile?.nickname ?? student.name.split(" ")[0];

  return (now: Date): BlinkContext => ({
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
  });
}
