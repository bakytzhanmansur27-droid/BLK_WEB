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

const TABS: ScheduleTabId[] = ["lessons", "exams", "iga", "plan"];

/** Панель вкладки: у «Экзаменов» и «ИГА» — одна общая. */
const panelOf = (id: ScheduleTabId) =>
  id === "lessons" ? "lessons" : id === "plan" ? "plan" : "exams";

/** Открыть вкладку извне (старая ссылка на ИУП): at — каждый раз новый. */
export type ScheduleOpen = { tab: ScheduleTabId; at: number };

/**
 * «Расписание» студента: «Занятия | Экзамены | ИГА | ИУП». Занятия — прежнее
 * расписание (передаётся как есть) и остаются смонтированными под hidden;
 * экзамены и ИУП монтируются при первом открытии вкладки. «Подготовиться» —
 * onPrepare (мобилка — свой экран, веб — на месте). На узком экране вкладки
 * не переносятся: не помещаются — ряд прокручивается.
 */
export function StudentSchedule({
  lessons,
  plan,
  now,
  onPrepare,
  idPrefix,
  open = null,
}: {
  lessons: ReactNode;
  /** ИУП (из «Учёбы» перенесён сюда) */
  plan: ReactNode;
  now: Date | null;
  onPrepare: (exam: Exam) => void;
  /** Разные id панелей у веба и мобилки */
  idPrefix: string;
  open?: ScheduleOpen | null;
}) {
  const [tab, setTab] = useState<ScheduleTabId>(open?.tab ?? "lessons");
  const [seen, setSeen] = useState(open?.at ?? null);
  if (open && open.at !== seen) {
    setSeen(open.at);
    setTab(open.tab);
  }
  const examsTab = tab === "exams" || tab === "iga" ? tab : null;
  const [opened, setOpened] = useState(false);
  if (examsTab && !opened) setOpened(true);
  const [planOpened, setPlanOpened] = useState(false);
  if (tab === "plan" && !planOpened) setPlanOpened(true);

  return (
    <div className="flex flex-col gap-4">
      <GlassTabs
        label={tr("common.exams.schedule_tabs")}
        data-no-swipe
        className="g-seg-fill w-full scroll-smooth sm:w-fit"
      >
        {TABS.map((id) => (
          <GlassTab
            key={id}
            id={`${idPrefix}-tab-${id}`}
            panel={`${idPrefix}-panel-${panelOf(id)}`}
            active={tab === id}
            onClick={(e) => {
              setTab(id);
              e.currentTarget.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
                inline: "nearest",
              });
            }}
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
      <div
        id={`${idPrefix}-panel-plan`}
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-plan`}
        hidden={tab !== "plan"}
      >
        {planOpened && plan}
      </div>
    </div>
  );
}
