"use client";

import {
  CalendarDays,
  FileBadge,
  GraduationCap,
  ScrollText,
  Landmark,
  Layers,
  LayoutDashboard,
  ListChecks,
  Settings,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { ScheduleOpen } from "@/components/exams/student-schedule";
import { BlinkSkeleton } from "@/components/blink/blink-entry";
import { closeBlink, useBlinkOpen } from "@/components/blink/use-blink-open";
import { openSection } from "@/components/settings/collapsible-section";
import {
  BLINK_MEMORY_ANCHOR,
  BLINK_MEMORY_SECTION,
} from "@/components/settings/sections";
import {
  usePreloadWhenIdle,
  useShownScreens,
} from "@/components/ui/lazy-screens";
import { TabSkeleton } from "@/components/ui/tab-skeleton";
import { useActiveTabInView, useHashTab } from "@/components/ui/use-hash-tab";
import { useNow } from "@/components/ui/use-now";
import { FEATURES } from "@/lib/features";
import type { InboxTarget } from "@/lib/data";
import { MobileVersionBanner } from "@/components/ui/mobile-banner";
import { STUDENT_MOBILE_HOME } from "@/lib/supabase/home";
import { OverviewTab } from "./overview-tab";
import { StudentHeader } from "./student-header";
import type { TestingOpen } from "./testing-tab";
import { useAssignments } from "./use-solution-upload";
import { useCurrentStudent } from "./data";
import { formatTimer, useTestSession } from "./use-test-session";
import { tr, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

// Вкладки, кроме «Обзора», — код по требованию и монтирование при первом
// открытии (useShownScreens); дальше остаются смонтированными под hidden
const loading = () => <TabSkeleton />;
/** Код вкладок — заранее, когда браузер свободен после первого экрана */
const PRELOAD = [
  () => import("./schedule-tab"),
  () => import("./study-plan-tab"),
  () => import("./grades-tab"),
  () => import("./transcript-tab"),
  () => import("./modules-tab"),
  () => import("./testing-tab"),
  () => import("./certificates-panel"),
  () => import("./tuition-panel"),
  () => import("./settings-tab"),
  () => import("./deanery-tab"),
  () => import("./web-blink"),
];
// Холодный старт сразу в чате (/student#blink): код чата — параллельно с гидрацией
if (typeof window !== "undefined" && window.location.hash === "#blink")
  void import("./web-blink");
const WebBlink = dynamic(() => import("./web-blink").then((m) => m.WebBlink), {
  ssr: false,
  loading: () => <BlinkSkeleton role="student" wide />,
});
const ScheduleTab = dynamic(
  () => import("./schedule-tab").then((m) => m.ScheduleTab),
  { loading },
);
const GradesTab = dynamic(
  () => import("./grades-tab").then((m) => m.GradesTab),
  { loading },
);
const TranscriptTab = dynamic(
  () => import("./transcript-tab").then((m) => m.TranscriptTab),
  { loading },
);
const ModulesTab = dynamic(
  () => import("./modules-tab").then((m) => m.ModulesTab),
  { loading },
);
const TestingTab = dynamic(
  () => import("./testing-tab").then((m) => m.TestingTab),
  { loading },
);
const CertificatesPanel = dynamic(
  () => import("./certificates-panel").then((m) => m.CertificatesPanel),
  { loading },
);
const TuitionPanel = dynamic(
  () => import("./tuition-panel").then((m) => m.TuitionPanel),
  { loading },
);
const SettingsTab = dynamic(
  () => import("./settings-tab").then((m) => m.SettingsTab),
  { loading },
);
const DeaneryTab = dynamic(
  () => import("./deanery-tab").then((m) => m.DeaneryTab),
  { loading },
);

type Tab =
  | "overview"
  | "schedule"
  | "plan"
  | "grades"
  | "transcript"
  | "assignments"
  | "testing"
  | "certificates"
  | "payment"
  | "settings"
  | "deanery";

const allTabs: { id: Tab; label: string; icon: LucideIcon }[] = lazyList(() => [
  {
    id: "overview",
    label: tr("student.student_portal.obzor"),
    icon: LayoutDashboard,
  },
  {
    id: "schedule",
    label: tr("student.mobile_app.raspisanie"),
    icon: CalendarDays,
  },
  {
    id: "grades",
    label: tr("student.student_portal.ocenki_gpa"),
    icon: GraduationCap,
  },
  { id: "transcript", label: valueLabel("Транскрипт"), icon: ScrollText },
  {
    id: "assignments",
    label: tr("student.student_portal.moduli"),
    icon: Layers,
  },
  {
    id: "testing",
    label: tr("student.student_portal.testirovanie"),
    icon: ListChecks,
  },
  { id: "certificates", label: valueLabel("Справки"), icon: FileBadge },
  { id: "payment", label: valueLabel("Оплата"), icon: Wallet },
  { id: "settings", label: tr("student.screens.nastroyki"), icon: Settings },
  {
    id: "deanery",
    label: tr("student.student_portal.cifrovoy_dekanat"),
    icon: Landmark,
  },
]);

// Деканат скрыт до пилота (FEATURES.deanery); «Оплата» — только на платной основе
const baseTabs = lazyList(() =>
  allTabs.filter((t) => t.id !== "deanery" || FEATURES.deanery),
);
// «plan» — прежняя вкладка ИУП: ссылка /student#plan открывает «Расписание → ИУП»
const PAID_TAB_IDS: Tab[] = [...baseTabs.map((t) => t.id), "plan"];
const TAB_IDS = PAID_TAB_IDS.filter((id) => id !== "payment");

/** Куда ведёт уведомление (target → вкладка). */
const NOTIFICATION_TAB: Partial<Record<InboxTarget, Tab>> = {
  grades: "grades",
  assignments: "assignments",
  test: "testing",
  "test-review": "testing",
  attendance: "overview",
  payment: "payment",
  exam: "schedule",
};

export function StudentPortal() {
  const now = useNow();
  const session = useTestSession();
  // Вкладка — в адресе (/student#transcript: прямая ссылка, перезагрузка);
  // null — адрес ещё не прочитан: панель — «Обзор», подсветки нет
  const { student } = useCurrentStudent();
  const paid = student.funding === "Платное";
  const tabs = paid ? baseTabs : baseTabs.filter((t) => t.id !== "payment");
  const [hashTab, setTab] = useHashTab(
    paid ? PAID_TAB_IDS : TAB_IDS,
    "overview",
  );
  const tab = hashTab === "plan" ? "schedule" : (hashTab ?? "overview");
  // Старая ссылка на ИУП (#plan) — вкладка «ИУП» в «Расписании», адрес — #schedule
  const [scheduleOpen, setScheduleOpen] = useState<ScheduleOpen | null>(null);
  const [lastHash, setLastHash] = useState(hashTab);
  if (hashTab !== lastHash) {
    setLastHash(hashTab);
    if (hashTab === "plan")
      setScheduleOpen((o) => ({ tab: "plan", at: (o?.at ?? 0) + 1 }));
  }
  useEffect(() => {
    if (hashTab === "plan") setTab("schedule");
  }, [hashTab, setTab]);
  // Задание, к которому прокрутить «Модули» (дедлайн с «Обзора», уведомление)
  const [focus, setFocus] = useState<{
    assignmentId: string;
    at: number;
  } | null>(null);
  // Уведомление «тест проверен»: разбор этого теста (null — список)
  const [review, setReview] = useState<TestingOpen | null>(null);
  const { assignments, submit } = useAssignments();
  const tabsRef = useRef<HTMLDivElement>(null);
  // Вкладка монтируется при первом открытии и дальше держится («Справки» и
  // «Оплата» к тому же спрашивают сервер — не из снимка кабинета)
  const shown = useShownScreens<Tab>(tab);
  usePreloadWhenIdle(PRELOAD);
  useActiveTabInView(tabsRef, hashTab);

  function switchTab(next: Tab) {
    setTab(next);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Blink — поверх кабинета, без перехода: вкладки, загрузки и таймер теста
  // остаются смонтированными под hidden; чат — с первого открытия
  const blinkOpen = useBlinkOpen();
  const [blinkShown, setBlinkShown] = useState(false);
  if (blinkOpen && !blinkShown) setBlinkShown(true);
  /** Кнопка под ответом: закрыть чат, затем открыть вкладку. */
  const fromBlink = (next: Tab) =>
    closeBlink({ toTop: true, then: () => switchTab(next) });
  const blinkActions = {
    home: () => fromBlink("overview"),
    schedule: () => fromBlink("schedule"),
    grades: () => fromBlink("grades"),
    study: () => fromBlink("assignments"),
    tests: () => fromBlink("testing"),
    test: () => fromBlink("testing"),
    // «Blink запомнил» — раздел «Память Blink» вкладки «Настройки», раскрытый
    memory: () => {
      openSection(BLINK_MEMORY_SECTION);
      closeBlink({
        then: () => {
          setTab("settings");
          window.setTimeout(
            () =>
              document
                .getElementById(BLINK_MEMORY_ANCHOR)
                ?.scrollIntoView({ behavior: "smooth", block: "start" }),
            150,
          );
        },
      });
    },
  };

  const pendingCount = assignments.filter(
    (a) => a.status === "Не сдано",
  ).length;

  return (
    <>
      <main
        hidden={blinkOpen}
        className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col gap-5 px-6 py-7 sm:px-8"
      >
        <MobileVersionBanner href={STUDENT_MOBILE_HOME} />
        <StudentHeader
          onSettings={() => switchTab("settings")}
          onNotification={(item) => {
            const next = NOTIFICATION_TAB[item.target];
            if (next) switchTab(next);
            if (next === "assignments" && item.ref.assignmentId)
              setFocus({ assignmentId: item.ref.assignmentId, at: Date.now() });
            if (item.target === "test-review")
              setReview({ testId: item.ref.testId ?? null, at: Date.now() });
          }}
        />

        <div
          ref={tabsRef}
          role="tablist"
          aria-label={tr("student.student_portal.razdely_kabineta")}
          className="g-surface g-blur g-tabs flex scroll-mt-4 gap-1 overflow-x-auto rounded-[1.75rem] px-3"
        >
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = hashTab === id;
            return (
              <button
                key={id}
                id={`tab-${id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`panel-${id}`}
                onClick={() => switchTab(id)}
                className={`g-tab ${active ? "g-tab-on" : ""}`}
              >
                <Icon className="size-[17px]" strokeWidth={1.7} />
                {label}
                {id === "assignments" && pendingCount > 0 && (
                  <span className="rounded-full bg-blk-accent/15 px-1.5 text-[11px] font-medium text-blk-accent">
                    {pendingCount}
                  </span>
                )}
                {id === "testing" && session.status === "running" && (
                  <span className="flex items-center gap-1 rounded-full bg-blk-accent/15 px-1.5 text-[11px] font-medium text-blk-accent tabular-nums">
                    <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
                    {formatTimer(session.remainingSec)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Панели остаются смонтированными: загрузки и прохождение теста не сбрасываются при смене вкладки */}
        <div
          id="panel-overview"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-overview"
          hidden={tab !== "overview"}
        >
          <OverviewTab
            now={now}
            session={session}
            assignments={assignments}
            onOpenTest={() => {
              session.start();
              switchTab("testing");
            }}
            onOpenAssignments={(assignmentId) => {
              switchTab("assignments");
              if (assignmentId) setFocus({ assignmentId, at: Date.now() });
            }}
          />
        </div>
        <div
          id="panel-schedule"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-schedule"
          hidden={tab !== "schedule"}
        >
          {shown("schedule") && <ScheduleTab now={now} open={scheduleOpen} />}
        </div>
        <div
          id="panel-grades"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-grades"
          hidden={tab !== "grades"}
        >
          {shown("grades") && <GradesTab />}
        </div>
        <div
          id="panel-transcript"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-transcript"
          hidden={tab !== "transcript"}
        >
          {shown("transcript") && <TranscriptTab />}
        </div>
        <div
          id="panel-assignments"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-assignments"
          hidden={tab !== "assignments"}
        >
          {shown("assignments") && (
            <ModulesTab
              assignments={assignments}
              onSubmit={submit}
              focus={focus}
            />
          )}
        </div>
        <div
          id="panel-testing"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-testing"
          hidden={tab !== "testing"}
        >
          {shown("testing") && <TestingTab session={session} open={review} />}
        </div>
        <div
          id="panel-certificates"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-certificates"
          hidden={tab !== "certificates"}
        >
          {shown("certificates") && <CertificatesPanel />}
        </div>
        {paid && (
          <div
            id="panel-payment"
            role="tabpanel"
            data-screen
            aria-labelledby="tab-payment"
            hidden={tab !== "payment"}
          >
            {shown("payment") && <TuitionPanel />}
          </div>
        )}
        <div
          id="panel-settings"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-settings"
          hidden={tab !== "settings"}
        >
          {shown("settings") && <SettingsTab />}
        </div>
        {FEATURES.deanery && (
          <div
            id="panel-deanery"
            role="tabpanel"
            data-screen
            aria-labelledby="tab-deanery"
            hidden={tab !== "deanery"}
          >
            {shown("deanery") && <DeaneryTab />}
          </div>
        )}
      </main>
      {blinkShown && (
        <div hidden={!blinkOpen} className="w-full">
          <WebBlink actions={blinkActions} active={blinkOpen} />
        </div>
      )}
    </>
  );
}
