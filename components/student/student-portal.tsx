"use client";

import {
  CalendarDays,
  ClipboardList,
  FileBadge,
  GraduationCap,
  ScrollText,
  Landmark,
  Layers,
  LayoutDashboard,
  ListChecks,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { useHashTab } from "@/components/ui/use-hash-tab";
import { useNow } from "@/components/ui/use-now";
import { FEATURES } from "@/lib/features";
import type { InboxTarget } from "@/lib/data";
import { CertificatesPanel } from "./certificates-panel";
import { DeaneryTab } from "./deanery-tab";
import { GradesTab } from "./grades-tab";
import { ModulesTab } from "./modules-tab";
import { MobileVersionBanner } from "@/components/ui/mobile-banner";
import { STUDENT_MOBILE_HOME } from "@/lib/supabase/home";
import { OverviewTab } from "./overview-tab";
import { ScheduleTab } from "./schedule-tab";
import { StudentHeader } from "./student-header";
import { StudyPlanTab } from "./study-plan-tab";
import { TranscriptTab } from "./transcript-tab";
import { TestingTab, type TestingOpen } from "./testing-tab";
import { TuitionPanel } from "./tuition-panel";
import { useAssignments } from "./use-solution-upload";
import { useCurrentStudent } from "./data";
import { formatTimer, useTestSession } from "./use-test-session";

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
  | "deanery";

const allTabs: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Обзор", icon: LayoutDashboard },
  { id: "schedule", label: "Расписание", icon: CalendarDays },
  { id: "plan", label: "ИУП", icon: ClipboardList },
  { id: "grades", label: "Оценки & GPA", icon: GraduationCap },
  { id: "transcript", label: "Транскрипт", icon: ScrollText },
  { id: "assignments", label: "Модули", icon: Layers },
  { id: "testing", label: "Тестирование", icon: ListChecks },
  { id: "certificates", label: "Справки", icon: FileBadge },
  { id: "payment", label: "Оплата", icon: Wallet },
  { id: "deanery", label: "Цифровой Деканат", icon: Landmark },
];

// Деканат скрыт до пилота (FEATURES.deanery); «Оплата» — только на платной основе
const baseTabs = allTabs.filter((t) => t.id !== "deanery" || FEATURES.deanery);
const PAID_TAB_IDS = baseTabs.map((t) => t.id);
const TAB_IDS = PAID_TAB_IDS.filter((id) => id !== "payment");

/** Куда ведёт уведомление (target → вкладка). */
const NOTIFICATION_TAB: Partial<Record<InboxTarget, Tab>> = {
  grades: "grades",
  assignments: "assignments",
  test: "testing",
  "test-review": "testing",
  attendance: "overview",
  payment: "payment",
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
  const tab = hashTab ?? "overview";
  // Задание, к которому прокрутить «Модули» (дедлайн с «Обзора», уведомление)
  const [focus, setFocus] = useState<{
    assignmentId: string;
    at: number;
  } | null>(null);
  // Уведомление «тест проверен»: разбор этого теста (null — список)
  const [review, setReview] = useState<TestingOpen | null>(null);
  const { assignments, submit } = useAssignments();
  const tabsRef = useRef<HTMLDivElement>(null);
  // «Справки» спрашивают сервер — монтируем при первом открытии, дальше держим
  const [certificatesShown, setCertificatesShown] = useState(false);
  if (tab === "certificates" && !certificatesShown) setCertificatesShown(true);
  // «Оплата» — тоже по запросу (paymentsApi), не из снимка кабинета
  const [paymentShown, setPaymentShown] = useState(false);
  if (tab === "payment" && !paymentShown) setPaymentShown(true);

  function switchTab(next: Tab) {
    setTab(next);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const pendingCount = assignments.filter(
    (a) => a.status === "Не сдано",
  ).length;

  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col gap-6 px-6 py-7 sm:px-8">
      <MobileVersionBanner href={STUDENT_MOBILE_HOME} />
      <StudentHeader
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
        aria-label="Разделы кабинета"
        className="flex scroll-mt-4 gap-1 overflow-x-auto rounded-2xl border border-blk-border bg-blk-card p-1.5"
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
              className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm transition-colors ${
                active
                  ? "bg-[#1f1f24] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                  : "text-blk-muted hover:bg-[#17171b] hover:text-blk-text"
              }`}
            >
              <Icon className={`size-4 ${active ? "text-blk-accent" : ""}`} />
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
        aria-labelledby="tab-schedule"
        hidden={tab !== "schedule"}
      >
        <ScheduleTab now={now} />
      </div>
      <div
        id="panel-plan"
        role="tabpanel"
        aria-labelledby="tab-plan"
        hidden={tab !== "plan"}
      >
        <StudyPlanTab />
      </div>
      <div
        id="panel-grades"
        role="tabpanel"
        aria-labelledby="tab-grades"
        hidden={tab !== "grades"}
      >
        <GradesTab />
      </div>
      <div
        id="panel-transcript"
        role="tabpanel"
        aria-labelledby="tab-transcript"
        hidden={tab !== "transcript"}
      >
        <TranscriptTab />
      </div>
      <div
        id="panel-assignments"
        role="tabpanel"
        aria-labelledby="tab-assignments"
        hidden={tab !== "assignments"}
      >
        <ModulesTab assignments={assignments} onSubmit={submit} focus={focus} />
      </div>
      <div
        id="panel-testing"
        role="tabpanel"
        aria-labelledby="tab-testing"
        hidden={tab !== "testing"}
      >
        <TestingTab session={session} open={review} />
      </div>
      <div
        id="panel-certificates"
        role="tabpanel"
        aria-labelledby="tab-certificates"
        hidden={tab !== "certificates"}
      >
        {certificatesShown && <CertificatesPanel />}
      </div>
      {paid && (
        <div
          id="panel-payment"
          role="tabpanel"
          aria-labelledby="tab-payment"
          hidden={tab !== "payment"}
        >
          {paymentShown && <TuitionPanel />}
        </div>
      )}
      {FEATURES.deanery && (
        <div
          id="panel-deanery"
          role="tabpanel"
          aria-labelledby="tab-deanery"
          hidden={tab !== "deanery"}
        >
          <DeaneryTab />
        </div>
      )}
    </main>
  );
}
