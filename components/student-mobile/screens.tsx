"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import {
  ArrowRight,
  CalendarClock,
  ChevronRight,
  Pencil,
  Settings,
  CircleCheck,
  Clock,
  ExternalLink,
  FileBadge,
  Wallet,
  ListChecks,
  LogOut,
  MapPin,
  Play,
  Timer,
  User,
} from "lucide-react";
import Link from "next/link";
import {
  DAYS,
  findNextLesson,
  fundingText,
  formatRoom,
  lessonStatus,
  nearestDay,
  slots,
  weekdayIndex,
  type LessonType,
  type LessonView,
} from "@/lib/data";
import {
  isOverdue,
  studentTestResults,
  useCurrentStudent,
  useStudentId,
  type Assignment,
} from "@/components/student/data";
import { useDatabase } from "@/lib/data/provider";
import { IdCard } from "@/components/student/id-card";
import { Avatar } from "@/components/ui/avatar";
import { useMyProfile } from "./my-profile";
import { timeLeft } from "./pending";
import { BlinkEntry } from "@/components/blink/blink-entry";
import { GPA_PENDING } from "@/components/student/subject-progress";
import { useSignOut } from "@/components/ui/use-sign-out";
import { WeekScheduleDays } from "@/components/ui/week-schedule";
import {
  formatTimer,
  type TestSession,
} from "@/components/student/use-test-session";

const typeDot: Record<LessonType, string> = {
  Лекция: "bg-blk-accent",
  Практика: "bg-[#c9c9cf]",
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
  urgent,
  onTest,
  onSchedule,
  onStudy,
  preloadBlink,
}: {
  now: Date | null;
  session: TestSession;
  markedAt: string | null;
  /** Самое срочное несданное задание; null — нет */
  urgent: Assignment | null;
  onTest: () => void;
  onSchedule: () => void;
  onStudy: () => void;
  /** Код экрана Blink — заранее, пока карточка на экране */
  preloadBlink: () => Promise<unknown>;
}) {
  const { lessons } = useCurrentStudent();
  const next = now ? findNextLesson(lessons, now) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Next lesson */}
      <section className="relative isolate transform-gpu overflow-hidden rounded-3xl border border-blk-border bg-linear-to-br from-[#1c1c21] to-[#121215] p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[radial-gradient(circle_at_top_right,color-mix(in_srgb,var(--color-blk-accent)_16%,transparent),transparent_60%)]"
        />
        {!now ? (
          <div className="h-36 animate-pulse rounded-2xl bg-[#17171b]" />
        ) : next ? (
          <div className="relative">
            <div className="flex items-center justify-between">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium ${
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
              <span className="text-sm text-blk-muted">
                {dayLabel(next.daysAhead, next.lesson.day)} · {next.lesson.type}
              </span>
            </div>
            <h2 className="mt-3 text-[22px] leading-tight font-semibold">
              {next.lesson.subject}
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-[#0f0f12]/70 px-3.5 py-3">
                <div className="flex items-center gap-1 text-sm text-blk-muted">
                  <MapPin className="size-3" />
                  Кабинет
                </div>
                <div className="mt-0.5 text-2xl font-semibold">
                  {next.lesson.room}
                </div>
              </div>
              <div className="rounded-2xl bg-[#0f0f12]/70 px-3.5 py-3">
                <div className="flex items-center gap-1 text-sm text-blk-muted">
                  <Clock className="size-3" />
                  {next.lesson.slot + 1} пара
                </div>
                <div className="mt-0.5 text-2xl font-semibold tabular-nums">
                  {slots()[next.lesson.slot].start}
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

      {/* Blink — ассистент: свой экран поверх кабинета (#blink) */}
      <BlinkEntry
        hint="Пары, оценки, дедлайны — одним вопросом"
        preload={preloadBlink}
      />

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

      {/* Самый срочный дедлайн → «Учёба» */}
      {urgent && now && (
        <button
          type="button"
          onClick={onStudy}
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left ${
            isOverdue(urgent, now)
              ? "border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06]"
              : "border-blk-border bg-blk-card"
          }`}
        >
          <CalendarClock
            className={`size-5 shrink-0 ${isOverdue(urgent, now) ? "text-[#ff8fae]" : "text-blk-accent"}`}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{urgent.title}</div>
            <div
              className={`truncate text-sm ${isOverdue(urgent, now) ? "text-[#ff8fae]" : "text-blk-muted"}`}
            >
              {urgent.subject} · {timeLeft(urgent.deadlineAt, now)}
            </div>
          </div>
          <ChevronRight className="size-4 shrink-0 text-blk-muted" />
        </button>
      )}

      {/* Тест — компактно, только если у группы идёт тест (или недавно сданный — ради разбора).
          Тап: начать / продолжить / открыть разбор */}
      {session.test && (
        <button
          type="button"
          onClick={onTest}
          disabled={session.resuming}
          className="flex w-full items-center gap-3 rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-[#141417] px-4 py-3 text-left active:scale-[0.99]"
        >
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-blk-accent">
              {session.status === "finished"
                ? "Тест завершён"
                : session.status === "running"
                  ? "Продолжить тест"
                  : "Активный тест"}{" "}
              · {session.test.subject}
            </div>
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold">
                {session.test.title}
              </span>
              <TestKindBadge kind={session.test.kind} className="text-sm" />
            </div>
            {session.status === "finished" && (
              <div className="truncate text-sm text-blk-muted">
                {session.test.finished
                  ? "Разбор с правильными ответами"
                  : "Ваши ответы · ключи — после завершения"}
              </div>
            )}
          </div>
          {session.status === "finished" && session.result ? (
            <span className="flex shrink-0 items-center gap-1">
              <span className="rounded-xl bg-[#0f0f12]/70 px-2.5 py-1.5 text-sm font-semibold tabular-nums">
                {session.result.score}
                <span className="text-sm font-normal text-blk-muted">/100</span>
              </span>
              <ChevronRight className="size-4 text-blk-muted" />
            </span>
          ) : (
            <span className="flex shrink-0 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 py-2 text-sm font-semibold text-blk-accent">
              {session.resuming ? (
                <>
                  <Timer className="size-3.5" />
                  <span className="h-4 w-10 animate-pulse rounded bg-blk-accent/20" />
                </>
              ) : session.status === "running" ? (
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
            </span>
          )}
        </button>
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
        {day && <span className="text-sm text-blk-muted">{day.label}</span>}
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
                  {slots()[l.slot].start}
                </div>
                <div className="text-sm text-blk-muted">
                  {slots()[l.slot].end}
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
                <div className="truncate text-sm text-blk-muted">
                  {l.type} · {formatRoom(l.room)} · {l.teacher}
                </div>
              </div>
              {live && (
                <span className="shrink-0 rounded-full bg-blk-accent/15 px-2 py-0.5 text-sm font-medium text-blk-accent">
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
          className="flex items-center justify-center gap-1 py-1.5 text-sm text-blk-accent"
        >
          Всё расписание
          <ArrowRight className="size-3.5" />
        </button>
      </div>
    </section>
  );
}

export function ScheduleScreen({ now }: { now: Date | null }) {
  const { lessons } = useCurrentStudent();
  return (
    <WeekScheduleDays
      lessons={lessons}
      now={now}
      secondary={(l) => l.teacher}
    />
  );
}

// ─── Профиль ────────────────────────────────────────────────────────────────

export type ProfileSection = "edit" | "settings" | "certificates" | "payment";

export function ProfileScreen({
  onOpen,
  onGrades,
  onTests,
}: {
  onOpen: (section: ProfileSection) => void;
  /** GPA и посещаемость — подробно в «Оценках» */
  onGrades: () => void;
  /** «Мои тесты» */
  onTests: () => void;
}) {
  const { signOut, pending: signingOut } = useSignOut();
  const { student, groupLine, gpa, credits, attendance } = useCurrentStudent();
  const { profile } = useMyProfile();
  const db = useDatabase();
  const studentId = useStudentId();
  const testCount = studentTestResults(db, studentId).reduce(
    (n, g) => n + g.tests.length,
    0,
  );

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
          <div className="truncate text-sm text-blk-muted">
            {profile?.nickname ? student.name : "Фото и ник"}
          </div>
        </div>
        <span className="flex items-center gap-1 text-sm text-blk-accent">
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
          <button
            key={s.label}
            type="button"
            onClick={onGrades}
            className="rounded-2xl bg-blk-card px-3 py-3 text-center active:bg-[#17171b]"
          >
            <div className="text-lg font-semibold">{s.value}</div>
            <div className="text-sm text-blk-muted">{s.label}</div>
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={onTests}
        className="flex items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left active:bg-[#17171b]"
      >
        <ListChecks className="size-4 shrink-0 text-blk-accent" />
        <span className="flex-1 text-sm">Мои тесты</span>
        <span className="text-lg font-semibold tabular-nums">{testCount}</span>
        <span className="text-sm text-blk-muted">сдано</span>
        <ChevronRight className="size-4 text-blk-muted" />
      </button>

      {gpa === null && (
        <p className="-mt-2 px-1 text-center text-sm text-blk-muted">
          GPA {GPA_PENDING}
        </p>
      )}

      <div className="divide-y divide-blk-border rounded-2xl bg-blk-card">
        <button
          type="button"
          onClick={() => onOpen("certificates")}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <FileBadge className="size-4 text-blk-accent" />
          <span className="flex-1">Справки</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        {student.funding === "Платное" && (
          <button
            type="button"
            onClick={() => onOpen("payment")}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
          >
            <Wallet className="size-4 text-blk-accent" />
            <span className="flex-1">Оплата обучения</span>
            <ChevronRight className="size-4 text-blk-muted" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpen("settings")}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Settings className="size-4 text-blk-accent" />
          <span className="flex-1">Настройки</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <div className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
          <div className="text-[#e4e4e9]">{groupLine}</div>
          <div className="mt-0.5">
            Основа обучения:{" "}
            <span className={student.funding ? "text-[#e4e4e9]" : ""}>
              {fundingText(student.funding)}
            </span>
          </div>
          <div className="mt-0.5 truncate">{student.email}</div>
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
