"use client";

import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  MapPin,
  Moon,
  NotebookPen,
  QrCode,
  UserX,
  Users,
} from "lucide-react";
import {
  almatyMinutes,
  formatRoom,
  lessonStatus,
  slots,
  toMinutes,
} from "@/lib/data";
import {
  formatDuration,
  nextDayLabel,
} from "@/components/teacher/current-lesson";
import type { TodayLesson } from "@/components/teacher/data";
import { BlinkEntry } from "@/components/blink/blink-entry";
import { plural } from "./format";
import type { TeacherDay } from "./use-teacher-day";

export function TodayScreen({
  now,
  day,
  onQr,
  onJournal,
  onReview,
  onSchedule,
  preloadBlink,
}: {
  now: Date | null;
  day: TeacherDay;
  onQr: () => void;
  /** Открыть журнал на паре (если она в дне журнала) */
  onJournal: (lesson?: TodayLesson) => void;
  onReview: () => void;
  /** «Вся неделя» — экран «Расписание» */
  onSchedule: () => void;
  /** Код экрана Blink — заранее, пока карточка на экране */
  preloadBlink: () => Promise<unknown>;
}) {
  const { planDay, journalDay, past, toReview, qrLesson } = day;
  const nowMin = now ? almatyMinutes(now) : null;
  const inJournal = (l: TodayLesson) =>
    journalDay?.lessons.some((x) => x.id === l.id) ?? false;
  const pastInJournal =
    past !== null && journalDay?.iso === past.iso && inJournal(past.lesson);

  return (
    <div className="flex flex-col gap-4">
      <NextLessonCard
        now={now}
        nowMin={nowMin}
        day={day}
        onQr={onQr}
        onJournal={onJournal}
      />

      <BlinkEntry
        hint="Пары, пропуски, проверка, успеваемость"
        preload={preloadBlink}
      />

      {toReview > 0 && (
        <button
          type="button"
          onClick={onReview}
          className="flex items-center gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] px-4 py-3.5 text-left"
        >
          <ClipboardCheck className="size-5 shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-semibold text-amber-200">
              {toReview} {plural(toReview, "работа", "работы", "работ")}
            </span>{" "}
            <span className="text-[#c9c9cf]">
              {plural(toReview, "ждёт", "ждут", "ждут")} проверки
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-blk-muted" />
        </button>
      )}

      {past && (past.absent > 0 || !past.marked) && (
        <button
          type="button"
          onClick={() => pastInJournal && onJournal(past.lesson)}
          disabled={!pastInJournal}
          className="flex items-center gap-3 rounded-2xl border border-blk-border bg-blk-card px-4 py-3.5 text-left disabled:cursor-default"
        >
          <UserX
            className={`size-5 shrink-0 ${past.marked ? "text-[#ff8fae]" : "text-blk-muted"}`}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">
              {past.marked
                ? `${past.absent} ${plural(past.absent, "студент отсутствовал", "студента отсутствовали", "студентов отсутствовали")} на прошлой паре`
                : "Прошлая пара не отмечена"}
            </span>
            <span className="block truncate text-sm text-blk-muted">
              {past.lesson.subject} · {past.lesson.group} ·{" "}
              {slots()[past.lesson.slot].start}
            </span>
          </span>
          {pastInJournal && (
            <ChevronRight className="size-4 shrink-0 text-blk-muted" />
          )}
        </button>
      )}

      {/* Пары на сегодня (или на ближайший учебный день) */}
      <section>
        <h2 className="flex items-center gap-2 px-1 text-sm font-medium text-blk-muted">
          <CalendarClock className="size-4 text-blk-accent" />
          {!planDay || planDay.isToday
            ? "Пары сегодня"
            : `Пары · ${planDay.label}`}
          <span className="ml-auto tabular-nums">
            {planDay?.lessons.length ?? 0}
          </span>
        </h2>
        <ol className="mt-2 flex flex-col gap-2">
          {(planDay?.lessons ?? []).map((l) => {
            const status =
              nowMin === null || !planDay?.isToday
                ? null
                : lessonStatus(l, nowMin);
            const slot = slots()[l.slot];
            const qr = qrLesson?.id === l.id;
            const tappable = inJournal(l);
            return (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => tappable && onJournal(l)}
                  disabled={!tappable}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left disabled:cursor-default ${
                    status === "live"
                      ? "border-blk-accent/50 bg-blk-accent/10"
                      : "border-blk-border bg-blk-card"
                  } ${status === "done" ? "opacity-60" : ""}`}
                >
                  <div className="w-12 shrink-0 text-center tabular-nums">
                    <div className="text-sm font-semibold">{slot.start}</div>
                    <div className="text-sm text-blk-muted">{slot.end}</div>
                  </div>
                  <div className="min-w-0 flex-1 border-l border-blk-border pl-3">
                    <div className="truncate text-sm font-medium">
                      {l.subject}
                    </div>
                    <div className="truncate text-sm text-blk-muted">
                      {l.group} · {l.type} · {formatRoom(l.room)}
                    </div>
                  </div>
                  {status === "done" ? (
                    <Check className="size-4 shrink-0 text-blk-muted" />
                  ) : qr ? (
                    <QrCode className="size-4 shrink-0 text-blk-accent" />
                  ) : status === "live" ? (
                    <span className="size-2 shrink-0 animate-pulse rounded-full bg-blk-accent" />
                  ) : null}
                </button>
              </li>
            );
          })}
          {!planDay && (
            <li className="rounded-2xl bg-blk-card px-4 py-8 text-center text-sm text-blk-muted">
              В расписании нет ваших пар
            </li>
          )}
        </ol>
        <button
          type="button"
          onClick={onSchedule}
          className="mt-1 flex w-full items-center justify-center gap-1 py-1.5 text-sm text-blk-accent"
        >
          Вся неделя
          <ArrowRight className="size-3.5" />
        </button>
      </section>
    </div>
  );
}

function NextLessonCard({
  now,
  nowMin,
  day,
  onQr,
  onJournal,
}: {
  now: Date | null;
  nowMin: number | null;
  day: TeacherDay;
  onQr: () => void;
  onJournal: (lesson?: TodayLesson) => void;
}) {
  const { next, qrLesson, planDay } = day;
  return (
    <section className="relative isolate transform-gpu overflow-hidden rounded-3xl border border-blk-border bg-linear-to-br from-[#1c1c21] to-[#121215] p-5">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[radial-gradient(circle_at_top_right,color-mix(in_srgb,var(--color-blk-accent)_16%,transparent),transparent_60%)]"
      />
      {!now ? (
        <div className="h-44 animate-pulse rounded-2xl bg-[#17171b]" />
      ) : !next ? (
        <p className="relative flex items-center gap-2 text-sm text-blk-muted">
          <Moon className="size-4 text-blk-accent" />В расписании нет ваших пар
        </p>
      ) : (
        <LessonBody
          next={next}
          nowMin={nowMin}
          todayCount={planDay?.isToday ? planDay.lessons.length : 0}
          qrOpen={qrLesson !== null}
          onQr={onQr}
          onJournal={onJournal}
        />
      )}
    </section>
  );
}

function LessonBody({
  next,
  nowMin,
  todayCount,
  qrOpen,
  onQr,
  onJournal,
}: {
  next: NonNullable<TeacherDay["next"]>;
  nowMin: number | null;
  todayCount: number;
  qrOpen: boolean;
  onQr: () => void;
  onJournal: (lesson?: TodayLesson) => void;
}) {
  const { lesson } = next;
  const slot = slots()[lesson.slot];
  const start = toMinutes(slot.start);
  const end = toMinutes(slot.end);
  const isToday = next.daysAhead === 0;
  const progress =
    next.live && nowMin !== null ? ((nowMin - start) / (end - start)) * 100 : 0;

  return (
    <div className="relative">
      <div className="flex items-center justify-between gap-2">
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
          {next.live
            ? "Идёт сейчас"
            : isToday
              ? "Следующая пара"
              : `Следующая · ${nextDayLabel(next)}`}
        </span>
        <span className="text-sm text-blk-muted">{lesson.type}</span>
      </div>
      <h2 className="mt-3 text-[22px] leading-tight font-semibold">
        {lesson.subject}
      </h2>
      <div className="mt-2 flex items-center gap-2 text-sm text-[#c9c9cf]">
        <Users className="size-4 text-blk-accent" />
        {lesson.group}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-[#0f0f12]/70 px-3.5 py-3">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <MapPin className="size-3.5" />
            Кабинет
          </div>
          <div className="mt-0.5 truncate text-2xl font-semibold">
            {lesson.room}
          </div>
        </div>
        <div className="rounded-2xl bg-[#0f0f12]/70 px-3.5 py-3">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <Clock className="size-3.5" />
            {lesson.slot + 1} пара
          </div>
          <div className="mt-0.5 text-2xl font-semibold tabular-nums">
            {slot.start}
            <span className="text-base font-normal text-blk-muted">
              –{slot.end}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-4">
        {next.live && nowMin !== null ? (
          <>
            <div className="flex justify-between text-sm text-blk-muted">
              <span>Прошло {formatDuration(nowMin - start)}</span>
              <span>До конца {formatDuration(end - nowMin)}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#26262c]">
              <div
                className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
                style={{ width: `${progress}%` }}
              />
            </div>
          </>
        ) : isToday && nowMin !== null ? (
          <p className="text-sm text-blk-muted">
            Начало через{" "}
            <span className="font-semibold text-blk-text">
              {formatDuration(start - nowMin)}
            </span>
          </p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-blk-muted">
            <Moon className="size-4 text-blk-accent" />
            {todayCount > 0 ? "Пары на сегодня завершены" : "Сегодня пар нет"}
          </p>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onJournal(lesson)}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-blk-border bg-[#17171b] text-sm font-medium active:scale-[0.98]"
        >
          <NotebookPen className="size-4" />
          Журнал
        </button>
        <button
          type="button"
          onClick={onQr}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold active:scale-[0.98] ${
            qrOpen
              ? "bg-blk-accent text-[#1a1014]"
              : "border border-blk-border bg-[#17171b] text-blk-muted"
          }`}
        >
          <QrCode className="size-4" />
          QR-отметка
        </button>
      </div>
    </div>
  );
}
