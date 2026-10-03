"use client";

import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Calculator,
  ChevronRight,
  Pencil,
  Settings,
  CircleAlert,
  CircleCheck,
  Clock,
  Download,
  ExternalLink,
  FolderOpen,
  FileText,
  Hourglass,
  LogOut,
  MapPin,
  Paperclip,
  Play,
  Timer,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  addDays,
  DAYS,
  formatClock,
  formatShortDate,
  formatSize,
  findNextLesson,
  formatRoom,
  lessonStatus,
  nearestDay,
  SLOTS,
  weekdayIndex,
  type LessonType,
  type LessonView,
} from "@/lib/data";
import {
  ACCEPTED_SOLUTIONS,
  isOverdue,
  splitDeadlines,
  useCurrentStudent,
  type Assignment,
} from "@/components/student/data";
import { useNow } from "@/components/ui/use-now";
import { AttachedFiles } from "@/components/student/attached-files";
import { useMaterialsView } from "@/components/student/materials-tab";
import { IdCard } from "@/components/student/student-header";
import { Avatar } from "@/components/ui/avatar";
import { useMyProfile } from "./my-profile";
import {
  GPA_PENDING,
  ScoreDetails,
  SubjectScore,
} from "@/components/student/subject-progress";
import { fileIcon } from "@/components/ui/file-icon";
import { useOpenFile } from "@/components/ui/use-open-file";
import { useSignOut } from "@/components/ui/use-sign-out";
import type { SubmitSolution } from "@/components/student/use-solution-upload";
import {
  formatTimer,
  type TestSession,
} from "@/components/student/use-test-session";

const typeDot: Record<LessonType, string> = {
  Лекция: "bg-blk-accent",
  Практика: "bg-violet-300",
  Лабораторная: "bg-sky-300",
};

function dayLabel(daysAhead: number, day: number) {
  if (daysAhead === 0) return "Сегодня";
  if (daysAhead === 1) return "Завтра";
  return DAYS[day].full;
}

// ─── Главная ────────────────────────────────────────────────────────────────

export function HomeScreen({
  now,
  session,
  markedAt,
  onTest,
  onSchedule,
}: {
  now: Date | null;
  session: TestSession;
  markedAt: string | null;
  onTest: () => void;
  onSchedule: () => void;
}) {
  const { lessons } = useCurrentStudent();
  const next = now ? findNextLesson(lessons, now) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Next lesson */}
      <section className="relative overflow-hidden rounded-3xl border border-blk-border bg-linear-to-br from-[#1c1c21] to-[#121215] p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-16 -right-12 size-48 rounded-full bg-blk-accent/15 blur-3xl"
        />
        {!now ? (
          <div className="h-36 animate-pulse rounded-2xl bg-[#17171b]" />
        ) : next ? (
          <div className="relative">
            <div className="flex items-center justify-between">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                  next.live
                    ? "bg-blk-accent/15 text-blk-accent"
                    : "bg-[#1f1f24] text-[#c9c9cf]"
                }`}
              >
                {next.live && (
                  <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
                )}
                {next.live ? "Идёт сейчас" : "Следующая пара"}
              </span>
              <span className="text-xs text-blk-muted">
                {dayLabel(next.daysAhead, next.lesson.day)} · {next.lesson.type}
              </span>
            </div>
            <h2 className="mt-3 text-[22px] leading-tight font-semibold">
              {next.lesson.subject}
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-[#0f0f12]/70 px-3.5 py-3">
                <div className="flex items-center gap-1 text-[11px] text-blk-muted">
                  <MapPin className="size-3" />
                  Кабинет
                </div>
                <div className="mt-0.5 text-2xl font-semibold">
                  {next.lesson.room}
                </div>
              </div>
              <div className="rounded-2xl bg-[#0f0f12]/70 px-3.5 py-3">
                <div className="flex items-center gap-1 text-[11px] text-blk-muted">
                  <Clock className="size-3" />
                  {next.lesson.slot + 1} пара
                </div>
                <div className="mt-0.5 text-2xl font-semibold tabular-nums">
                  {SLOTS[next.lesson.slot].start}
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-sm text-[#c9c9cf]">
              <User className="size-4 text-blk-accent" />
              {next.lesson.teacher}
            </div>
          </div>
        ) : (
          <p className="text-sm text-blk-muted">
            На этой неделе пар больше нет
          </p>
        )}
      </section>

      {/* Отметка после скана (сам сканер — в центре нижней навигации) */}
      {markedAt && (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-emerald-300">
          <CircleCheck className="size-5 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Вы отмечены на паре</span>
            <span className="opacity-80"> · {markedAt}</span>
          </div>
        </div>
      )}

      {/* Тест — компактно, только если у группы идёт тест */}
      {session.test && (
        <section className="flex items-center gap-3 rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-[#141417] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-medium text-blk-accent">
              {session.status === "finished"
                ? "Тест завершён"
                : "Активный тест"}{" "}
              · {session.test.subject}
            </div>
            <div className="truncate text-sm font-semibold">
              {session.test.title}
            </div>
          </div>
          {session.status === "finished" && session.result ? (
            <span
              title={`Верно ${session.result.correct} из ${session.result.total}`}
              className="shrink-0 rounded-xl bg-[#0f0f12]/70 px-2.5 py-1.5 text-sm font-semibold tabular-nums"
            >
              {session.result.score}
              <span className="text-xs font-normal text-blk-muted">/100</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={onTest}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 py-2 text-xs font-semibold text-blk-accent active:scale-[0.98]"
            >
              {session.status === "running" ? (
                <>
                  <Timer className="size-3.5" />
                  <span className="tabular-nums">
                    {formatTimer(session.remainingSec)}
                  </span>
                </>
              ) : (
                <>
                  <Play className="size-3.5" />
                  {session.test.minutes} мин
                </>
              )}
            </button>
          )}
        </section>
      )}

      <UpcomingLessons now={now} onSchedule={onSchedule} />
    </div>
  );
}

/**
 * Ближайшие пары: оставшиеся сегодня, а если сегодня больше нет — на
 * следующий учебный день. Идущая пара подсвечена.
 */
function UpcomingLessons({
  now,
  onSchedule,
}: {
  now: Date | null;
  onSchedule: () => void;
}) {
  const { lessons } = useCurrentStudent();
  let day: { label: string; lessons: LessonView[] } | null = null;
  const nowMin = now ? now.getHours() * 60 + now.getMinutes() : 0;
  if (now) {
    const today = weekdayIndex(now);
    const left = lessons
      .filter((l) => l.day === today && lessonStatus(l, nowMin) !== "done")
      .sort((a, b) => a.slot - b.slot);
    if (left.length) day = { label: "Сегодня", lessons: left };
    else {
      const next = nearestDay(lessons, now, { includeToday: false });
      if (next)
        day = {
          label: dayLabel(next.daysAhead, next.lessons[0].day),
          lessons: next.lessons,
        };
    }
  }

  return (
    <section>
      <div className="flex items-baseline justify-between px-1">
        <h3 className="text-sm font-medium">Ближайшие пары</h3>
        {day && <span className="text-xs text-blk-muted">{day.label}</span>}
      </div>
      <div className="mt-2 flex flex-col gap-2">
        {!now && <div className="h-16 animate-pulse rounded-2xl bg-blk-card" />}
        {day?.lessons.map((l) => {
          const live =
            day.label === "Сегодня" && lessonStatus(l, nowMin) === "live";
          return (
            <div
              key={l.id}
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
                live
                  ? "border-blk-accent/50 bg-blk-accent/10"
                  : "border-blk-border bg-blk-card"
              }`}
            >
              <div className="w-12 shrink-0 text-center tabular-nums">
                <div
                  className={`text-sm font-semibold ${live ? "text-blk-accent" : ""}`}
                >
                  {SLOTS[l.slot].start}
                </div>
                <div className="text-[10px] text-blk-muted">
                  {SLOTS[l.slot].end}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${typeDot[l.type]}`}
                  />
                  <span className="truncate text-sm font-medium">
                    {l.subject}
                  </span>
                </div>
                <div className="truncate text-xs text-blk-muted">
                  {l.type} · {formatRoom(l.room)} · {l.teacher}
                </div>
              </div>
              {live && (
                <span className="shrink-0 rounded-full bg-blk-accent/15 px-2 py-0.5 text-[10px] font-medium text-blk-accent">
                  Сейчас
                </span>
              )}
            </div>
          );
        })}
        {now && !day && (
          <p className="rounded-2xl bg-blk-card px-4 py-4 text-sm text-blk-muted">
            В расписании пока нет пар
          </p>
        )}
        <button
          type="button"
          onClick={onSchedule}
          className="flex items-center justify-center gap-1 py-1.5 text-xs text-blk-accent"
        >
          Всё расписание
          <ArrowRight className="size-3.5" />
        </button>
      </div>
    </section>
  );
}

// ─── Дедлайны ───────────────────────────────────────────────────────────────

/**
 * Компактный список несданных заданий по датам: ближайшие и отдельно
 * просроченные. Сдать файл — на вкладке «Задания» (onOpen).
 */
export function DeadlinesScreen({
  now,
  assignments,
  onOpen,
}: {
  now: Date | null;
  assignments: Assignment[];
  onOpen: () => void;
}) {
  const { upcoming, overdue } = splitDeadlines(assignments, now);
  const todayKey = now ? formatShortDate(now.toISOString()) : "";
  const tomorrowKey = now ? formatShortDate(addDays(now, 1).toISOString()) : "";
  const byDate = new Map<string, Assignment[]>();
  for (const a of upcoming) {
    const key = formatShortDate(a.deadlineAt);
    byDate.set(key, [...(byDate.get(key) ?? []), a]);
  }
  const dateLabel = (key: string) =>
    key === todayKey ? "Сегодня" : key === tomorrowKey ? "Завтра" : key;

  const row = (a: Assignment, late: boolean) => (
    <button
      key={a.id}
      type="button"
      onClick={onOpen}
      className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left ${
        late
          ? "border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06]"
          : "border-blk-border bg-blk-card"
      }`}
    >
      <span
        className={`w-14 shrink-0 text-center font-semibold tabular-nums ${late ? "text-xs text-[#ff8fae]" : "text-sm"}`}
      >
        {late ? formatShortDate(a.deadlineAt) : formatClock(a.deadlineAt)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{a.title}</div>
        <div
          className={`truncate text-xs ${late ? "text-[#ff8fae]" : "text-blk-muted"}`}
        >
          {late ? `Просрочено · ${a.subject}` : a.subject}
        </div>
      </div>
      <ChevronRight className="size-4 text-blk-muted" />
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {!now && <div className="h-16 animate-pulse rounded-2xl bg-blk-card" />}
      {[...byDate].map(([key, list]) => (
        <section key={key}>
          <h3 className="px-1 text-xs font-medium text-blk-muted">
            {dateLabel(key)}
          </h3>
          <div className="mt-2 flex flex-col gap-2">
            {list.map((a) => row(a, false))}
          </div>
        </section>
      ))}
      {now && upcoming.length === 0 && (
        <p className="rounded-2xl bg-blk-card px-4 py-4 text-sm text-blk-muted">
          {overdue.length ? "Новых дедлайнов нет" : "Все задания сданы"}
        </p>
      )}
      {overdue.length > 0 && (
        <section>
          <h3 className="flex items-center gap-1.5 px-1 text-xs font-medium text-[#ff8fae]">
            <CircleAlert className="size-3.5" />
            Просрочено: {overdue.length}
          </h3>
          <div className="mt-2 flex flex-col gap-2">
            {overdue.map((a) => row(a, true))}
          </div>
        </section>
      )}
      <p className="px-1 text-center text-xs text-blk-muted">
        Сдать решение и посмотреть оценки — во вкладке «Задания»
      </p>
    </div>
  );
}

// ─── Расписание ─────────────────────────────────────────────────────────────

export function ScheduleScreen({ now }: { now: Date | null }) {
  const { lessons: weekLessons } = useCurrentStudent();
  const today = now ? weekdayIndex(now) : -1;
  const [picked, setPicked] = useState<number | null>(null);
  const day = picked ?? Math.max(today, 0);
  const lessons = weekLessons
    .filter((l) => l.day === day)
    .sort((a, b) => a.slot - b.slot);

  return (
    <div className="flex flex-col gap-4">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {DAYS.map((d, i) => {
          const active = i === day;
          return (
            <button
              key={d.full}
              type="button"
              onClick={() => setPicked(i)}
              aria-pressed={active}
              className={`relative flex min-w-14 shrink-0 flex-col items-center rounded-2xl px-3 py-2.5 ${
                active
                  ? "bg-blk-accent text-[#1a1014]"
                  : "bg-blk-card text-[#c9c9cf]"
              }`}
            >
              <span className="text-sm font-semibold">{d.short}</span>
              <span
                className={`text-[10px] ${active ? "text-[#1a1014]/70" : "text-blk-muted"}`}
              >
                {weekLessons.filter((l) => l.day === i).length} пар.
              </span>
              {i === today && !active && (
                <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-blk-accent" />
              )}
            </button>
          );
        })}
      </div>

      <h2 className="px-1 text-lg font-semibold">
        {DAYS[day].full}
        {day === today && (
          <span className="ml-2 text-sm font-normal text-blk-accent">
            сегодня
          </span>
        )}
      </h2>

      <div className="flex flex-col gap-2.5">
        {lessons.map((l) => (
          <div
            key={l.id}
            className="flex gap-3 rounded-2xl border border-blk-border bg-blk-card p-4"
          >
            <div className="w-12 shrink-0 text-center">
              <div className="text-sm font-semibold tabular-nums">
                {SLOTS[l.slot].start}
              </div>
              <div className="text-[11px] text-blk-muted tabular-nums">
                {SLOTS[l.slot].end}
              </div>
            </div>
            <div className="min-w-0 flex-1 border-l border-blk-border pl-3">
              <div className="flex items-center gap-1.5 text-[11px] text-blk-muted">
                <span className={`size-1.5 rounded-full ${typeDot[l.type]}`} />
                {l.type}
              </div>
              <div className="mt-0.5 text-sm font-medium">{l.subject}</div>
              <div className="mt-1 text-xs text-blk-muted">
                {formatRoom(l.room)} · {l.teacher}
              </div>
            </div>
          </div>
        ))}
        {lessons.length === 0 && (
          <p className="rounded-2xl bg-blk-card px-4 py-8 text-center text-sm text-blk-muted">
            В этот день занятий нет
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Задания ────────────────────────────────────────────────────────────────

function TaskCard({
  a,
  onFile,
}: {
  a: Assignment;
  onFile: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const overdue = isOverdue(a, useNow());

  return (
    <div className="rounded-2xl border border-blk-border bg-blk-card p-4">
      <div className="text-[11px] text-blk-muted">{a.subject}</div>
      <div className="mt-0.5 text-sm font-medium">{a.title}</div>
      <div
        className={`mt-1 flex items-center gap-1 text-xs ${overdue ? "text-[#ff8fae]" : "text-blk-muted"}`}
      >
        <CalendarClock className="size-3.5" />
        до {a.deadline}
        {overdue && (
          <span className="ml-1 rounded-full bg-[#ff5c8a]/15 px-2 py-0.5 text-[10px] font-medium">
            Просрочено
          </span>
        )}
      </div>

      <AttachedFiles files={a.files} compact />

      {a.status === "Не сдано" && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_SOLUTIONS.join(",")}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-blk-accent/40 py-3 text-sm text-blk-accent active:bg-blk-accent/5"
          >
            <Paperclip className="size-4" />
            Прикрепить решение
          </button>
        </>
      )}

      {a.status === "Загрузка" && (
        <div className="mt-3">
          <div className="flex justify-between text-xs text-[#c9c9cf]">
            <span className="truncate">{a.file}</span>
            <span className="tabular-nums">{Math.round(a.progress ?? 0)}%</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#26262c]">
            <div
              className="h-full rounded-full bg-blk-accent transition-[width] duration-150"
              style={{ width: `${a.progress ?? 0}%` }}
            />
          </div>
        </div>
      )}

      {a.status === "На проверке" && (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <span className="flex min-w-0 items-center gap-1.5 text-[#c9c9cf]">
            <FileText className="size-3.5 shrink-0 text-blk-accent" />
            <span className="truncate">{a.file}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-400/10 px-2 py-0.5 font-medium text-amber-300">
            <Hourglass className="size-3" />
            На проверке
          </span>
        </div>
      )}

      {a.status === "Оценено" && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="truncate text-xs text-blk-muted">{a.feedback}</span>
          <span className="shrink-0 rounded-full bg-emerald-400/10 px-2.5 py-1 text-sm font-semibold text-emerald-300">
            {a.grade}/100
          </span>
        </div>
      )}
    </div>
  );
}

function MaterialsList() {
  const { total, filter, setFilter, filters, bySubject } = useMaterialsView();
  const openFile = useOpenFile();

  return (
    <div className="flex flex-col gap-4">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
              filter === f.id
                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border text-[#c9c9cf]"
            }`}
          >
            {f.label}
            <span className="text-blk-muted tabular-nums">{f.count}</span>
          </button>
        ))}
      </div>

      {bySubject.map(({ subject, files }) => (
        <section key={subject} className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 px-1 text-sm font-medium">
            <BookOpen className="size-4 text-blk-accent" />
            {subject}
          </h3>
          {files.map((m) => {
            const Icon = fileIcon(m.name);
            return (
              <div
                key={m.id}
                className="flex items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#1f1f24] text-blk-accent">
                  <Icon className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{m.name}</div>
                  <div className="truncate text-[11px] text-blk-muted">
                    <span className="text-blk-accent/90">{m.category}</span>
                    {m.assignment && <> · ТЗ: {m.assignment}</>} ·{" "}
                    {formatSize(m.size)} · {m.date}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Скачать ${m.name}`}
                  onClick={() => openFile("material", m.storagePath, m.name)}
                  className="shrink-0 rounded-xl border border-blk-border p-2.5 text-[#c9c9cf] active:bg-blk-accent/5 active:text-blk-accent"
                >
                  <Download className="size-4" />
                </button>
              </div>
            );
          })}
        </section>
      ))}

      {bySubject.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-12 text-center">
          <FolderOpen className="size-7 text-[#3a3a42]" />
          <p className="text-sm text-blk-muted">
            {total === 0
              ? "Материалов для вашей группы пока нет"
              : "В этой категории материалов нет"}
          </p>
        </div>
      )}
    </div>
  );
}

export function TasksScreen({
  assignments,
  onSubmit: submit,
}: {
  assignments: Assignment[];
  onSubmit: SubmitSolution;
}) {
  const [view, setView] = useState<"tasks" | "materials">("tasks");
  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        aria-label="Задания и материалы"
        className="flex rounded-2xl border border-blk-border bg-blk-card p-1"
      >
        {(
          [
            ["tasks", "Задания"],
            ["materials", "Материалы"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => setView(id)}
            className={`flex-1 rounded-xl py-2 text-sm transition-colors ${
              view === id
                ? "bg-[#1f1f24] font-medium text-blk-text"
                : "text-blk-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Обе панели смонтированы: загрузка решения не сбрасывается при переключении */}
      <div hidden={view !== "tasks"} className="flex flex-col gap-2.5">
        {assignments.map((a) => (
          <TaskCard key={a.id} a={a} onFile={(file) => submit(a, file)} />
        ))}
      </div>
      <div hidden={view !== "materials"}>
        <MaterialsList />
      </div>
    </div>
  );
}

// ─── Профиль ────────────────────────────────────────────────────────────────

export type ProfileSection = "edit" | "gpa" | "settings";

export function ProfileScreen({
  onOpen,
}: {
  onOpen: (section: ProfileSection) => void;
}) {
  const { signOut, pending: signingOut } = useSignOut();
  const { student, program, results, gpa, credits, attendance } =
    useCurrentStudent();
  const { profile } = useMyProfile();

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => onOpen("edit")}
        className="flex items-center gap-3 rounded-2xl bg-blk-card p-3.5 text-left"
      >
        <Avatar seed={student.id} name={student.name} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            {profile?.nickname ?? student.name}
          </div>
          <div className="truncate text-xs text-blk-muted">
            {profile?.nickname ? student.name : "Фото и ник"}
          </div>
        </div>
        <span className="flex items-center gap-1 text-xs text-blk-accent">
          <Pencil className="size-3.5" />
          Изменить
        </span>
      </button>

      <IdCard large />

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "GPA", value: gpa === null ? "—" : gpa.toFixed(2) },
          {
            label: "Посещаемость",
            value: attendance.total ? `${attendance.percent}%` : "—",
          },
          {
            label: "Кредитов",
            value: credits,
          },
        ].map((s) => (
          <div
            key={s.label}
            className="rounded-2xl bg-blk-card px-3 py-3 text-center"
          >
            <div className="text-lg font-semibold">{s.value}</div>
            <div className="text-[10px] text-blk-muted">{s.label}</div>
          </div>
        ))}
      </div>

      {gpa === null && (
        <p className="-mt-2 px-1 text-center text-[11px] text-blk-muted">
          GPA {GPA_PENDING}
        </p>
      )}

      <section className="rounded-2xl bg-blk-card p-4">
        <h3 className="text-sm font-medium">Оценки за семестр</h3>
        <ul className="mt-2 divide-y divide-blk-border">
          {results.map((g) => (
            <li key={g.subjectId}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ChevronRight className="size-3.5 shrink-0 text-blk-muted transition-transform group-open:rotate-90" />
                    <span className="truncate text-[#e4e4e9]">{g.subject}</span>
                  </span>
                  <SubjectScore result={g} />
                </summary>
                <div className="pb-3 pl-5">
                  <ScoreDetails result={g} />
                </div>
              </details>
            </li>
          ))}
          {results.length === 0 && (
            <li className="py-3 text-sm text-blk-muted">
              В расписании группы пока нет дисциплин
            </li>
          )}
        </ul>
      </section>

      <div className="divide-y divide-blk-border rounded-2xl bg-blk-card">
        {(
          [
            ["gpa", "Калькулятор GPA", Calculator],
            ["settings", "Настройки", Settings],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => onOpen(id)}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
          >
            <Icon className="size-4 text-blk-accent" />
            <span className="flex-1">{label}</span>
            <ChevronRight className="size-4 text-blk-muted" />
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <div className="rounded-2xl bg-blk-card px-4 py-3 text-xs text-blk-muted">
          {student.email} · {program}
        </div>
        <Link
          href="/student"
          className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm"
        >
          Полная версия кабинета
          <ExternalLink className="size-4 text-blk-muted" />
        </Link>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm text-[#ff8fae] disabled:opacity-80"
        >
          Выйти
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}
