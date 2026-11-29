"use client";

import {
  BookCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronRight,
  ClipboardList,
  Layers,
  LayoutDashboard,
  MapPin,
  NotebookPen,
  Settings,
  UserRoundCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import {
  usePreloadWhenIdle,
  useShownScreens,
} from "@/components/ui/lazy-screens";
import { AfterFullLoad } from "@/components/ui/after-full-load";
import { TabSkeleton } from "@/components/ui/tab-skeleton";
import { useActiveTabInView, useHashTab } from "@/components/ui/use-hash-tab";
import { CurrentLesson } from "./current-lesson";
import { curatedGroups } from "@/lib/curator/data";
import {
  teacherGroups,
  teacherWorkDay,
  useCurrentTeacher,
  type GroupInfo,
  type TodayLesson,
  type WorkDay,
} from "./data";
import {
  almatyMinutes,
  findNextLesson,
  formatRoom,
  lessonStatus,
  parseIsoDate,
  semesterStart,
  slots,
  teacherLessons,
  type LessonStatus,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { TeacherHeader } from "./teacher-header";
import { useNow } from "@/components/ui/use-now";
import { MobileVersionBanner } from "@/components/ui/mobile-banner";
import { TEACHER_MOBILE_HOME } from "@/lib/supabase/home";
import { tr, lazyMap, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Tab =
  | "overview"
  | "schedule"
  | "journal"
  | "gradebook"
  | "tests"
  | "assignments"
  | "reports"
  | "curator"
  | "settings";

const tabs: { id: Tab; label: string; icon: LucideIcon }[] = lazyList(() => ([
  { id: "overview", label: tr("teacher.teacher_dashboard.obzor"), icon: LayoutDashboard },
  { id: "schedule", label: tr("teacher.teacher_mobile_app.raspisanie"), icon: CalendarDays },
  { id: "journal", label: tr("teacher.today_screen.zhurnal"), icon: NotebookPen },
  { id: "gradebook", label: tr("common.teacher_reports_data.vedomost"), icon: BookCheck },
  { id: "tests", label: tr("teacher.profile_screen.testy"), icon: ClipboardList },
  { id: "assignments", label: tr("teacher.modules_section.moduli"), icon: Layers },
  { id: "reports", label: tr("teacher.teacher_dashboard.otchety"), icon: ChartColumn },
  // «Моя группа» — только у куратора группы (groups.curator_id)
  { id: "curator", label: tr("teacher.curator.tab"), icon: UserRoundCheck },
  { id: "settings", label: tr("teacher.profile_screen.nastroyki"), icon: Settings },
]));

const TAB_IDS = tabs.map((t) => t.id);

// Вкладки, кроме «Обзора», — код по требованию (next/dynamic)
const loading = () => <TabSkeleton />;
/** Код вкладок — заранее, когда браузер свободен после первого экрана */
const PRELOAD = [
  () => import("./schedule-section"),
  () => import("./attendance-journal"),
  () => import("./gradebook-section"),
  () => import("./tests-section"),
  () => import("./modules-section"),
  () => import("./reports-section"),
  () => import("./settings-section"),
  () => import("./curator/curator-section"),
];
const ScheduleSection = dynamic(
  () => import("./schedule-section").then((m) => m.ScheduleSection),
  { loading },
);
const AttendanceJournal = dynamic(
  () => import("./attendance-journal").then((m) => m.AttendanceJournal),
  { loading },
);
const GradebookSection = dynamic(
  () => import("./gradebook-section").then((m) => m.GradebookSection),
  { loading },
);
const TestsSection = dynamic(
  () => import("./tests-section").then((m) => m.TestsSection),
  { loading },
);
const ModulesSection = dynamic(
  () => import("./modules-section").then((m) => m.ModulesSection),
  { loading },
);
const ReportsSection = dynamic(
  () => import("./reports-section").then((m) => m.ReportsSection),
  { loading },
);

const CuratorSection = dynamic(
  () => import("./curator/curator-section").then((m) => m.CuratorSection),
  { loading },
);

const SettingsSection = dynamic(
  () => import("./settings-section").then((m) => m.SettingsSection),
  { loading },
);

const statusBadge: Record<LessonStatus, { label: string; className: string }> = lazyMap(() => ({
    done: { label: tr("teacher.teacher_dashboard.zavershena"), className: "text-blk-muted" },
    live: { label: tr("teacher.teacher_dashboard.idet"), className: "text-blk-accent" },
    upcoming: { label: tr("teacher.teacher_dashboard.predstoit"), className: "text-[#c9c9cf]" },
  }));

function TodaySchedule({
  day,
  nowMin,
  onSelect,
}: {
  day: WorkDay | null;
  nowMin: number | null;
  onSelect: (lesson: TodayLesson) => void;
}) {
  const lessons = day?.lessons ?? [];
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex items-center gap-3 border-b border-blk-border px-5 py-4">
        <CalendarClock className="size-5 text-blk-accent" />
        <h2 className="text-lg font-medium">
          {!day || day.isToday ? tr("teacher.today_screen.pary_segodnya") : tr("teacher.today_screen.pary", { label: day.label })}
        </h2>
        <span className="ml-auto rounded-full bg-(--blk-surface-2) px-2 py-0.5 text-xs text-blk-muted">
          {lessons.length}
        </span>
      </div>
      <ol className="flex flex-col gap-1 p-2">
        {lessons.map((l) => {
          const status =
            nowMin === null || !day?.isToday ? null : lessonStatus(l, nowMin);
          const slot = slots()[l.slot];
          return (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onSelect(l)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-(--blk-surface) ${
                  status === "live"
                    ? "bg-blk-accent/5 ring-1 ring-blk-accent/30"
                    : ""
                } ${status === "done" ? "opacity-60" : ""}`}
              >
                <div className="w-12 shrink-0 text-center">
                  <div className="text-sm font-medium tabular-nums">
                    {slot.start}
                  </div>
                  <div className="text-[11px] text-blk-muted tabular-nums">
                    {slot.end}
                  </div>
                </div>
                <div className="min-w-0 flex-1 border-l border-blk-border pl-3">
                  <div className="truncate text-sm font-medium">
                    {l.subject}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-blk-muted">
                    {valueLabel(l.type)} · {l.group}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-xs text-blk-muted">
                    <MapPin className="size-3" />
                    {formatRoom(l.room)}
                  </div>
                </div>
                {status && (
                  <span
                    className={`flex shrink-0 items-center gap-1 text-[11px] font-medium ${statusBadge[status].className}`}
                  >
                    {status === "done" && <Check className="size-3" />}
                    {status === "live" && (
                      <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
                    )}
                    {statusBadge[status].label}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function GroupsList({
  groups,
  day,
  journalGroups,
  onOpenJournal,
}: {
  groups: GroupInfo[];
  day: WorkDay | null;
  /** Группы, у которых есть пары в дне журнала */
  journalGroups: Set<string>;
  onOpenJournal: (groupId: string) => void;
}) {
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex items-center gap-3 border-b border-blk-border px-5 py-4">
        <Users className="size-5 text-blk-accent" />
        <h2 className="text-lg font-medium">{tr("teacher.teacher_dashboard.moi_gruppy")}</h2>
      </div>
      <ul className="grid gap-3 p-4 md:grid-cols-2">
        {groups.map((g) => {
          const lessonsToday = (day?.lessons ?? []).filter(
            (l) => l.group === g.id,
          ).length;
          return (
            <li
              key={g.id}
              className="rounded-xl border border-blk-border bg-(--blk-surface) p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold">{g.id}</span>
                <span className="rounded-full bg-blk-accent/10 px-2 py-0.5 text-[11px] font-medium text-blk-accent">
                  {tr("teacher.teacher_dashboard.kurs", { course: g.course })}
                </span>
              </div>
              <div className="mt-1 text-xs text-blk-muted">{g.subject}</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-blk-muted">{tr("common.teacher_reports_data.studentov")}</div>
                  <div className="mt-0.5 text-sm font-medium">
                    {g.students.length}
                  </div>
                </div>
                <div>
                  <div className="text-blk-muted">
                    {!day || day.isToday ? tr("teacher.teacher_dashboard.par_segodnya") : tr("teacher.teacher_dashboard.par", { label: day.label })}
                  </div>
                  <div className="mt-0.5 text-sm font-medium">
                    {lessonsToday}
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <div className="flex justify-between text-xs">
                  <span className="text-blk-muted">
                    {tr("teacher.teacher_dashboard.poseschaemost_na_vashih_parah")}
                  </span>
                  <span className="tabular-nums">{g.attendance}%</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-(--blk-track)">
                  <div
                    className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
                    style={{ width: `${g.attendance}%` }}
                  />
                </div>
              </div>
              {journalGroups.has(g.id) && (
                <button
                  type="button"
                  onClick={() => onOpenJournal(g.id)}
                  className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg border border-blk-border py-2 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
                >
                  {tr("teacher.current_lesson.otkryt_zhurnal")}
                  <ChevronRight className="size-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function TeacherDashboard() {
  const db = useDatabase();
  const { id: teacherId } = useCurrentTeacher();
  const now = useNow();
  // Время вуза (Алматы) — как проверки отметки по QR в базе
  const nowMin = now ? almatyMinutes(now) : null;

  const lessons = teacherLessons(db, teacherId);
  const groups = teacherGroups(db, teacherId);
  // До гидратации времени нет — считаем от начала семестра, после подставится реальная дата
  const base = now ?? parseIsoDate(semesterStart());
  // План на ближайший учебный день и журнал за сегодня / последний прошедший день
  const day = teacherWorkDay(lessons, base, 1);
  const journalDay = teacherWorkDay(lessons, base, -1);
  const dayLessons = journalDay?.lessons ?? [];
  const next = findNextLesson(lessons, base);
  const todayCount = day?.isToday ? day.lessons.length : 0;
  // Вкладка — в адресе (/teacher#gradebook: ссылки из мобилки, перезагрузка);
  // null — адрес ещё не прочитан: панель — «Обзор», подсветки нет
  const [rawHashTab, setTab] = useHashTab(TAB_IDS, "overview");
  // «Моя группа» без кураторской группы (#curator по старой ссылке) — «Обзор»
  const isCurator = curatedGroups(db, teacherId).length > 0;
  const hashTab = rawHashTab === "curator" && !isCurator ? "overview" : rawHashTab;
  const tab = hashTab ?? "overview";
  // Вкладка монтируется при первом открытии и дальше держится под hidden
  const shown = useShownScreens<Tab>(tab);
  usePreloadWhenIdle(PRELOAD);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  useActiveTabInView(tabsRef, hashTab);

  // Пока пользователь не выбрал пару сам — журнал следует за текущей/следующей
  const focusId =
    next && dayLessons.some((l) => l.id === next.lesson.id)
      ? next.lesson.id
      : dayLessons[0]?.id;
  const journalLessonId =
    (selectedLessonId && dayLessons.some((l) => l.id === selectedLessonId)
      ? selectedLessonId
      : focusId) ?? null;

  function switchTab(next: Tab) {
    setTab(next);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openJournal(lesson: TodayLesson) {
    setSelectedLessonId(lesson.id);
    switchTab("journal");
  }

  function openGroupJournal(groupId: string) {
    const groupLessons = dayLessons.filter((l) => l.group === groupId);
    const target =
      (journalDay?.isToday &&
        nowMin !== null &&
        groupLessons.find((l) => lessonStatus(l, nowMin) !== "done")) ||
      groupLessons[0];
    if (target) openJournal(target);
  }

  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col gap-6 px-6 py-7 sm:px-8">
      <TeacherHeader
        now={now}
        onSettings={() => switchTab("settings")}
        onNotification={(item) => {
          // Новые сдачи — проверка во вкладке «Модули» (очередь «На проверке»)
          if (item.target === "review") switchTab("assignments");
        }}
      />
      <MobileVersionBanner href={TEACHER_MOBILE_HOME} />

      <div
        ref={tabsRef}
        role="tablist"
        aria-label={tr("teacher.teacher_dashboard.razdely_kabineta")}
        className="g-surface g-blur g-tabs flex scroll-mt-4 gap-1 overflow-x-auto rounded-[1.75rem] px-3"
      >
        {tabs.filter((t) => t.id !== "curator" || isCurator).map(({ id, label, icon: Icon }) => {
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
            </button>
          );
        })}
      </div>

      {/* Панели остаются смонтированными: несохраненные отметки и загрузки не теряются при смене вкладки */}
      <div
        id="panel-overview"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-overview"
        hidden={tab !== "overview"}
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <CurrentLesson
              next={next}
              todayCount={todayCount}
              nowMin={nowMin}
              onOpenJournal={openJournal}
              onShowQr={(lesson) => {
                openJournal(lesson);
                setQrOpen(true);
              }}
            />
          </div>
          <TodaySchedule day={day} nowMin={nowMin} onSelect={openJournal} />
          <div className="lg:col-span-3">
            <GroupsList
              groups={groups}
              day={day}
              journalGroups={new Set(dayLessons.map((l) => l.group))}
              onOpenJournal={openGroupJournal}
            />
          </div>
        </div>
      </div>

      <div
        id="panel-schedule"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-schedule"
        hidden={tab !== "schedule"}
      >
        {shown("schedule") && <ScheduleSection now={now} />}
      </div>

      <div
        id="panel-journal"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-journal"
        hidden={tab !== "journal"}
      >
        {shown("journal") && (
          <AttendanceJournal
            day={journalDay}
            lessonId={journalLessonId}
            onLessonChange={setSelectedLessonId}
            qrOpen={qrOpen}
            onQrOpenChange={setQrOpen}
          />
        )}
      </div>

      <div
        id="panel-gradebook"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-gradebook"
        hidden={tab !== "gradebook"}
      >
        {shown("gradebook") && (
          <AfterFullLoad>
            <GradebookSection />
          </AfterFullLoad>
        )}
      </div>

      <div
        id="panel-tests"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-tests"
        hidden={tab !== "tests"}
      >
        {shown("tests") && (
          <AfterFullLoad>
            <TestsSection
              defaultGroup={
                dayLessons.find((l) => l.id === journalLessonId)?.group ??
                groups[0]?.id ??
                ""
              }
            />
          </AfterFullLoad>
        )}
      </div>

      <div
        id="panel-assignments"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-assignments"
        hidden={tab !== "assignments"}
      >
        {shown("assignments") && (
          <AfterFullLoad>
            <ModulesSection />
          </AfterFullLoad>
        )}
      </div>

      <div
        id="panel-reports"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-reports"
        hidden={tab !== "reports"}
      >
        {shown("reports") && (
          <AfterFullLoad>
            <ReportsSection />
          </AfterFullLoad>
        )}
      </div>

      {isCurator && (
        <div
          id="panel-curator"
          role="tabpanel"
          data-screen
          aria-labelledby="tab-curator"
          hidden={tab !== "curator"}
        >
          {shown("curator") && <CuratorSection now={now} />}
        </div>
      )}

      <div
        id="panel-settings"
        role="tabpanel"
        data-screen
        aria-labelledby="tab-settings"
        hidden={tab !== "settings"}
      >
        {shown("settings") && <SettingsSection />}
      </div>
    </main>
  );
}
