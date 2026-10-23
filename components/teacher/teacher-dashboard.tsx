"use client";

import {
  BookCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronRight,
  ClipboardList,
  FolderOpen,
  LayoutDashboard,
  MapPin,
  NotebookPen,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { AssignmentsSection } from "./assignments-section";
import { AttendanceJournal } from "./attendance-journal";
import { CurrentLesson } from "./current-lesson";
import { GradebookSection } from "./gradebook-section";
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
import { ReportsSection } from "./reports-section";
import { ScheduleSection } from "./schedule-section";
import { TeacherHeader } from "./teacher-header";
import { TestsSection } from "./tests-section";
import { useNow } from "@/components/ui/use-now";
import { MobileVersionBanner } from "@/components/ui/mobile-banner";
import { TEACHER_MOBILE_HOME } from "@/lib/supabase/home";

type Tab =
  | "overview"
  | "schedule"
  | "journal"
  | "gradebook"
  | "tests"
  | "assignments"
  | "reports";

const tabs: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Обзор", icon: LayoutDashboard },
  { id: "schedule", label: "Расписание", icon: CalendarDays },
  { id: "journal", label: "Журнал", icon: NotebookPen },
  { id: "gradebook", label: "Ведомость", icon: BookCheck },
  { id: "tests", label: "Тесты", icon: ClipboardList },
  { id: "assignments", label: "Задания & Файлы", icon: FolderOpen },
  { id: "reports", label: "Отчеты", icon: ChartColumn },
];

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Вкладка из адреса: /teacher#gradebook — ссылки из мобилки (/m/teacher). */
function useHashTab(): Tab | null {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash.slice(1),
    () => "",
  );
  return tabs.some((t) => t.id === hash) ? (hash as Tab) : null;
}

const statusBadge: Record<LessonStatus, { label: string; className: string }> =
  {
    done: { label: "Завершена", className: "text-blk-muted" },
    live: { label: "Идёт", className: "text-blk-accent" },
    upcoming: { label: "Предстоит", className: "text-[#c9c9cf]" },
  };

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
          {!day || day.isToday ? "Пары сегодня" : `Пары · ${day.label}`}
        </h2>
        <span className="ml-auto rounded-full bg-[#1f1f24] px-2 py-0.5 text-xs text-blk-muted">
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
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-[#17171b] ${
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
                    {l.type} · {l.group}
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
        <h2 className="text-lg font-medium">Мои группы</h2>
      </div>
      <ul className="grid gap-3 p-4 md:grid-cols-2">
        {groups.map((g) => {
          const lessonsToday = (day?.lessons ?? []).filter(
            (l) => l.group === g.id,
          ).length;
          return (
            <li
              key={g.id}
              className="rounded-xl border border-blk-border bg-[#17171b] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold">{g.id}</span>
                <span className="rounded-full bg-blk-accent/10 px-2 py-0.5 text-[11px] font-medium text-blk-accent">
                  {g.course} курс
                </span>
              </div>
              <div className="mt-1 text-xs text-blk-muted">{g.subject}</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-blk-muted">Студентов</div>
                  <div className="mt-0.5 text-sm font-medium">
                    {g.students.length}
                  </div>
                </div>
                <div>
                  <div className="text-blk-muted">
                    {!day || day.isToday ? "Пар сегодня" : `Пар · ${day.label}`}
                  </div>
                  <div className="mt-0.5 text-sm font-medium">
                    {lessonsToday}
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <div className="flex justify-between text-xs">
                  <span className="text-blk-muted">
                    Посещаемость на ваших парах
                  </span>
                  <span className="tabular-nums">{g.attendance}%</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#26262c]">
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
                  Открыть журнал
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
  // Выбранная вручную вкладка главнее вкладки из адреса
  const [picked, setTab] = useState<Tab | null>(null);
  const hashTab = useHashTab();
  const tab = picked ?? hashTab ?? "overview";
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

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
        onNotification={(item) => {
          // Новые сдачи — проверка во вкладке «Задания & Файлы»
          if (item.target === "review") switchTab("assignments");
        }}
      />
      <MobileVersionBanner href={TEACHER_MOBILE_HOME} />

      <div
        ref={tabsRef}
        role="tablist"
        aria-label="Разделы кабинета"
        className="flex scroll-mt-4 gap-1 overflow-x-auto rounded-2xl border border-blk-border bg-blk-card p-1.5"
      >
        {tabs.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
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
            </button>
          );
        })}
      </div>

      {/* Панели остаются смонтированными: несохраненные отметки и загрузки не теряются при смене вкладки */}
      <div
        id="panel-overview"
        role="tabpanel"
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
        aria-labelledby="tab-schedule"
        hidden={tab !== "schedule"}
      >
        <ScheduleSection now={now} />
      </div>

      <div
        id="panel-journal"
        role="tabpanel"
        aria-labelledby="tab-journal"
        hidden={tab !== "journal"}
      >
        <AttendanceJournal
          day={journalDay}
          lessonId={journalLessonId}
          onLessonChange={setSelectedLessonId}
          qrOpen={qrOpen}
          onQrOpenChange={setQrOpen}
        />
      </div>

      <div
        id="panel-gradebook"
        role="tabpanel"
        aria-labelledby="tab-gradebook"
        hidden={tab !== "gradebook"}
      >
        <GradebookSection />
      </div>

      <div
        id="panel-tests"
        role="tabpanel"
        aria-labelledby="tab-tests"
        hidden={tab !== "tests"}
      >
        <TestsSection
          defaultGroup={
            dayLessons.find((l) => l.id === journalLessonId)?.group ??
            groups[0]?.id ??
            ""
          }
        />
      </div>

      <div
        id="panel-assignments"
        role="tabpanel"
        aria-labelledby="tab-assignments"
        hidden={tab !== "assignments"}
      >
        <AssignmentsSection />
      </div>

      <div
        id="panel-reports"
        role="tabpanel"
        aria-labelledby="tab-reports"
        hidden={tab !== "reports"}
      >
        <ReportsSection />
      </div>
    </main>
  );
}
