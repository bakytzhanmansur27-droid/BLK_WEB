"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { GlassSkeleton } from "@/components/glass/glass";
import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import type { Exam } from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";
import type { ScheduleTabId } from "./exams-list";

const StudentExamsPanel = dynamic(
  () => import("./student-exams-panel").then((m) => m.StudentExamsPanel),
  {
    ssr: false,
    loading: () => <GlassSkeleton className="h-32 rounded-2xl" />,
  },
);

const TABS: ScheduleTabId[] = ["lessons", "exams", "iga"];

/**
 * «Расписание» студента: «Занятия | Экзамены | ИГА». Занятия — прежнее
 * расписание (передаётся как есть) и остаются смонтированными под hidden;
 * экзамены грузятся при первом открытии вкладки. «Подготовиться» —
 * onPrepare (мобилка — свой экран, веб — на месте).
 */
export function StudentSchedule({
  lessons,
  now,
  onPrepare,
  idPrefix,
}: {
  lessons: ReactNode;
  now: Date | null;
  onPrepare: (exam: Exam) => void;
  /** Разные id панелей у веба и мобилки */
  idPrefix: string;
}) {
  const [tab, setTab] = useState<ScheduleTabId>("lessons");
  const examsTab = tab === "lessons" ? null : tab;
  const [opened, setOpened] = useState(false);
  if (examsTab && !opened) setOpened(true);

  return (
    <div className="flex flex-col gap-4">
      <GlassTabs label={tr("common.exams.schedule_tabs")} className="w-full sm:w-fit">
        {TABS.map((id) => (
          <GlassTab
            key={id}
            id={`${idPrefix}-tab-${id}`}
            panel={`${idPrefix}-panel-${id === "lessons" ? "lessons" : "exams"}`}
            active={tab === id}
            onClick={() => setTab(id)}
            className="flex-1 sm:flex-none"
          >
            {tr(`common.exams.tab_${id}`)}
          </GlassTab>
        ))}
      </GlassTabs>
      <div
        id={`${idPrefix}-panel-lessons`}
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-lessons`}
        hidden={tab !== "lessons"}
      >
        {lessons}
      </div>
      <div
        id={`${idPrefix}-panel-exams`}
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-${examsTab ?? "exams"}`}
        hidden={!examsTab}
      >
        {opened && (
          <StudentExamsPanel
            iga={examsTab === "iga"}
            now={now}
            onPrepare={onPrepare}
          />
        )}
      </div>
    </div>
  );
}
