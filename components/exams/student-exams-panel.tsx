"use client";

import { useCurrentStudent } from "@/components/student/data";
import type { Exam } from "@/lib/exams/exams";
import { ExamCard, PrepareButton } from "./exam-card";
import { ExamsList } from "./exams-list";
import { useExams } from "./use-exams";

/**
 * Экзамены группы студента для вкладок «Экзамены» и «ИГА» (код — по
 * требованию: student-schedule.tsx грузит его при первом открытии вкладки).
 */
export function StudentExamsPanel({
  iga,
  now,
  onPrepare,
}: {
  iga: boolean;
  now: Date | null;
  onPrepare: (exam: Exam) => void;
}) {
  const { student } = useCurrentStudent();
  const { state, exams } = useExams((e) => e.group === student.group);
  return (
    <ExamsList
      key={iga ? "iga" : "exams"}
      state={state}
      exams={exams}
      now={now}
      iga={iga}
      renderCard={(exam, past) => (
        <ExamCard
          exam={exam}
          now={now}
          muted={past}
          action={<PrepareButton onClick={() => onPrepare(exam)} />}
        />
      )}
    />
  );
}
