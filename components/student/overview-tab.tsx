"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import {
  ArrowRight,
  CalendarClock,
  CircleCheck,
  Clock,
  CircleAlert,
  FileClock,
  MapPin,
  Play,
  Timer,
  User,
} from "lucide-react";
import {
  ATTENDANCE_STATUS_LABEL,
  attendancePercent,
  DAYS,
  findNextLesson,
  formatRoom,
  formatShortDate,
  isPresentStatus,
  slots,
} from "@/lib/data";
import { primaryButtonClass } from "@/components/ui/modal";
import { splitDeadlines, useCurrentStudent, type Assignment } from "./data";
import { formatTimer, type TestSession } from "./use-test-session";

function dayLabel(daysAhead: number, day: number) {
  if (daysAhead === 0) return "Сегодня";
  if (daysAhead === 1) return "Завтра";
  return DAYS[day].full;
}

function TestBanner({
  session,
  onOpen,
}: {
  session: TestSession;
  onOpen: () => void;
}) {
  const { status, remainingSec, result, test, resuming } = session;
  // Тестов у группы сейчас нет — баннер не показываем
  if (!test) return null;
  return (
    <section className="relative overflow-hidden rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] via-[#16141a] to-[#121215] p-6 shadow-[0_16px_50px_-20px_color-mix(in_srgb,var(--color-blk-accent)_45%,transparent)] sm:p-7">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-10 size-72 rounded-full bg-blk-accent/20 blur-3xl"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-blk-accent/40 bg-blk-accent/10 px-2.5 py-1 text-xs font-medium text-blk-accent">
            {status === "finished" ? (
              <CircleCheck className="size-3.5" />
            ) : (
              <span className="relative flex size-2">
                <span className="absolute inset-0 animate-ping rounded-full bg-blk-accent opacity-75" />
                <span className="relative size-2 rounded-full bg-blk-accent" />
              </span>
            )}
            {status === "finished" ? "Тест завершён" : "Активный тест"} ·{" "}
            {test.subject}
          </span>
          <h2 className="mt-4 text-2xl leading-tight font-semibold tracking-tight sm:text-[28px]">
            {test.title}
          </h2>
          {test.kind !== "Обычный" && (
            <div className="mt-2">
              <TestKindBadge kind={test.kind} className="text-xs" />
            </div>
          )}
          <p className="mt-2 text-sm text-[#c9c9cf]">
            {test.questions.length} вопросов · {test.teacher}
          </p>
        </div>

        <div className="flex flex-col items-end gap-3">
          {status === "finished" && result ? (
            <div className="text-right">
              <div className="text-xs text-blk-muted">Результат</div>
              <div className="text-4xl font-semibold tabular-nums">
                {result.score}
                <span className="text-base font-normal text-blk-muted">
                  {" "}
                  / 100
                </span>
              </div>
              <div className="text-xs text-blk-muted">
                верно {result.correct} из {result.total}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-blk-border bg-[#0f0f12]/70 px-4 py-2.5">
              <Timer className="size-5 text-blk-accent" />
              <div>
                <div className="text-[11px] text-blk-muted">Осталось</div>
                <div className="text-xl font-semibold tabular-nums">
                  {status === "running" ? (
                    formatTimer(remainingSec)
                  ) : resuming ? (
                    <span className="block h-7 w-16 animate-pulse rounded-md bg-[#26262c]" />
                  ) : (
                    `${test.minutes} минут`
                  )}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onOpen}
            disabled={resuming}
            className={primaryButtonClass}
          >
            {status === "finished" ? (
              <>
                Посмотреть разбор
                <ArrowRight className="size-4" />
              </>
            ) : (
              <>
                <Play className="size-4" />
                {status === "running" ? "Продолжить тест" : "Начать тест"}
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}

function NextLessonCard({ now }: { now: Date | null }) {
  const { lessons } = useCurrentStudent();
  const next = now ? findNextLesson(lessons, now) : null;

  return (
    <section className="flex flex-col rounded-2xl border border-blk-border bg-blk-card p-5">
      <div className="flex items-center gap-2 text-sm text-blk-muted">
        <CalendarClock className="size-4 text-blk-accent" />
        {next?.live ? "Сейчас идёт" : "Следующая пара"}
      </div>
      {!now ? (
        <div className="mt-4 h-24 animate-pulse rounded-xl bg-[#17171b]" />
      ) : next ? (
        <>
          <div className="mt-3 flex items-center gap-2">
            <span className="rounded-md bg-blk-accent/10 px-1.5 py-0.5 text-[11px] font-medium text-blk-accent">
              {next.lesson.type}
            </span>
            <span className="text-xs text-blk-muted">
              {dayLabel(next.daysAhead, next.lesson.day)}
            </span>
          </div>
          <h3 className="mt-2 text-lg leading-snug font-semibold">
            {next.lesson.subject}
          </h3>
          <div className="mt-auto flex flex-col gap-1.5 pt-4 text-sm text-[#c9c9cf]">
            <span className="flex items-center gap-2">
              <Clock className="size-4 text-blk-accent" />
              {next.lesson.slot + 1} пара · {slots()[next.lesson.slot].start}–
              {slots()[next.lesson.slot].end}
            </span>
            <span className="flex items-center gap-2">
              <MapPin className="size-4 text-blk-accent" />
              {formatRoom(next.lesson.room)}
            </span>
            <span className="flex items-center gap-2">
              <User className="size-4 text-blk-accent" />
              {next.lesson.teacher}
            </span>
          </div>
        </>
      ) : (
        <p className="mt-4 text-sm text-blk-muted">
          На этой неделе пар больше нет
        </p>
      )}
    </section>
  );
}

function AttendanceCard() {
  const { results, attendance } = useCurrentStudent();
  const { attended, total, percent, late, latest } = attendance;
  const subjectPercent = (g: { attended: number; total: number }) =>
    attendancePercent(g.attended, g.total);
  const weakest = results
    .filter((g) => g.total > 0)
    .sort((a, b) => subjectPercent(a) - subjectPercent(b))
    .slice(0, 3);

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
      <div className="text-sm text-blk-muted">Посещаемость</div>
      <div className="mt-3 flex items-center gap-4">
        <div
          className="relative flex size-20 shrink-0 items-center justify-center rounded-full"
          style={{
            background: `conic-gradient(var(--color-blk-accent) ${percent}%, #26262c ${percent}% 100%)`,
          }}
        >
          <div className="flex size-[66px] items-center justify-center rounded-full bg-blk-card text-xl font-bold">
            {total ? `${percent}%` : "—"}
          </div>
        </div>
        <div className="text-sm">
          {total ? (
            <>
              <div className="font-medium">
                {attended} из {total} занятий
              </div>
              <div className="mt-0.5 text-xs text-blk-muted">
                с начала семестра ·{" "}
                <span className="whitespace-nowrap">
                  пропущено {total - attended}
                </span>
                {late > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span className="whitespace-nowrap">опозданий {late}</span>
                  </>
                )}
              </div>
              {latest && (
                <div className="mt-1 text-xs text-blk-muted">
                  Последняя отметка: {latest.subject} ·{" "}
                  {formatShortDate(latest.date)} —{" "}
                  <span
                    className={
                      latest.status === "late"
                        ? "text-amber-300"
                        : isPresentStatus(latest.status)
                          ? "text-emerald-300"
                          : "text-[#ff8fae]"
                    }
                  >
                    {ATTENDANCE_STATUS_LABEL[latest.status].toLowerCase()}
                  </span>
                  {latest.method === "qr" && " (QR)"}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="font-medium">Отметок пока нет</div>
              <div className="mt-0.5 text-xs text-blk-muted">
                появятся после первых занятий
              </div>
            </>
          )}
        </div>
      </div>
      <ul className="mt-4 flex flex-col gap-2.5">
        {weakest.map((g) => {
          const p = subjectPercent(g);
          return (
            <li key={g.subject}>
              <div className="flex justify-between gap-2 text-xs">
                <span className="truncate text-[#c9c9cf]">{g.subject}</span>
                <span className="text-blk-muted tabular-nums">{p}%</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#26262c]">
                <div
                  className={`h-full rounded-full ${p < 80 ? "bg-amber-300" : "bg-blk-accent"}`}
                  style={{ width: `${p}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function OverviewTab({
  now,
  session,
  assignments,
  onOpenTest,
  onOpenAssignments,
}: {
  now: Date | null;
  session: TestSession;
  assignments: Assignment[];
  onOpenTest: () => void;
  /** id — открыть задание в «Модулях»; без него — вкладку */
  onOpenAssignments: (assignmentId?: string) => void;
}) {
  const { upcoming, overdue } = splitDeadlines(assignments, now);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-3">
        <TestBanner session={session} onOpen={onOpenTest} />
      </div>
      <NextLessonCard now={now} />
      <AttendanceCard />
      <section className="flex flex-col rounded-2xl border border-blk-border bg-blk-card p-5">
        <div className="flex items-center gap-2 text-sm text-blk-muted">
          <FileClock className="size-4 text-blk-accent" />
          Ближайшие дедлайны
        </div>
        {!now ? (
          <div className="mt-3 h-16 animate-pulse rounded-xl bg-[#17171b]" />
        ) : upcoming.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-2">
            {upcoming.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onOpenAssignments(a.id)}
                  className="w-full rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-3 text-left transition-colors hover:border-blk-accent/40"
                >
                  <div className="text-sm font-medium">{a.title}</div>
                  <div className="mt-0.5 text-xs text-blk-muted">
                    {a.subject} · до {a.deadline}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-blk-muted">
            {overdue.length ? "Новых дедлайнов нет" : "Все задания сданы"}
          </p>
        )}
        {overdue.length > 0 && (
          <>
            <div className="mt-4 flex items-center gap-2 text-xs font-medium text-[#ff8fae]">
              <CircleAlert className="size-3.5" />
              Просрочено: {overdue.length}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {overdue.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => onOpenAssignments(a.id)}
                    className="w-full rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06] px-3.5 py-3 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium">{a.title}</div>
                      <span className="shrink-0 rounded-full bg-[#ff5c8a]/15 px-2 py-0.5 text-[11px] font-medium text-[#ff8fae]">
                        Просрочено
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-blk-muted">
                      {a.subject} · срок был {a.deadline}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <button
          type="button"
          onClick={() => onOpenAssignments()}
          className="mt-auto flex items-center justify-center gap-1 pt-4 text-xs text-blk-accent/90 transition-colors hover:text-blk-accent"
        >
          Все задания
          <ArrowRight className="size-3.5" />
        </button>
      </section>
    </div>
  );
}
