"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { openBlink } from "@/components/blink/use-blink-open";
import {
  StudentSchedule,
  type ScheduleOpen,
} from "@/components/exams/student-schedule";
import { WeekSchedule } from "@/components/ui/week-schedule";
import type { Exam } from "@/lib/exams/exams";
import { useCurrentStudent } from "./data";
import { tr } from "@/lib/i18n";

// ИУП — при первом открытии вкладки
const StudyPlanTab = dynamic(
  () => import("./study-plan-tab").then((m) => m.StudyPlanTab),
  { ssr: false },
);

// Экран подготовки — только по «Подготовиться»
const ExamPrep = dynamic(
  () => import("@/components/exams/exam-prep").then((m) => m.ExamPrep),
  { ssr: false },
);

/** Вкладка «Расписание»: Занятия | Экзамены | ИГА | ИУП; подготовка — на месте. */
export function ScheduleTab({
  now,
  open,
}: {
  now: Date | null;
  /** Открыть вкладку (старая ссылка /student#plan — ИУП) */
  open?: ScheduleOpen | null;
}) {
  const { student, lessons } = useCurrentStudent();
  const [exam, setExam] = useState<Exam | null>(null);

  return (
    <div className="flex flex-col gap-4">
      {exam && (
        <div className="max-w-3xl">
          <ExamPrep
            exam={exam}
            now={now}
            studentId={student.id}
            onBack={() => setExam(null)}
            onBlink={(question) => openBlink(question)}
          />
        </div>
      )}
      <div hidden={!!exam}>
        <StudentSchedule
          idPrefix="web-schedule"
          now={now}
          open={open}
          plan={<StudyPlanTab />}
          onPrepare={(e) => {
            setExam(e);
            window.scrollTo({ top: 0 });
          }}
          lessons={
            <div className="flex flex-col gap-4">
              <p className="text-sm text-blk-muted">
                {tr("student.schedule_tab.gruppa_zanyatiy_v_nedelyu", { group: student.group, count: lessons.length })}
              </p>
              <WeekSchedule lessons={lessons} now={now} secondary={(l) => l.teacher} />
            </div>
          }
        />
      </div>
    </div>
  );
}
