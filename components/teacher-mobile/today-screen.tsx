"use client";

import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  MapPin,
  Moon,
  NotebookPen,
  QrCode,
  UserRound,
  UserX,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Glass, GlassSkeleton } from "@/components/glass/glass";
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
import { BlinkTile } from "@/components/blink/blink-entry";
import { plural } from "./format";
import type { TeacherDay } from "./use-teacher-day";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Плитка раздела на «Сегодня»: тот же вид, что на Главной студента. */
function HomeTile({
  icon: Icon,
  title,
  hint,
  open,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  open: string;
  onClick: () => void;
}) {
  return (
    <Glass
      as="button"
      type="button"
      data-open={open}
      onClick={onClick}
      className="g-tile g-pressable"
    >
      <Icon className="size-6 text-[#eceef5]" strokeWidth={1.7} aria-hidden />
      <span className="flex min-w-0 flex-col gap-px">
        <span className="truncate text-base font-semibold">{title}</span>
        <span className="truncate text-xs text-[#b4b6c2]">{hint}</span>
      </span>
    </Glass>
  );
}

export function TodayScreen({
  now,
  day,
  onQr,
  onJournal,
  onReview,
  onSchedule,
  onProfile,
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
  onProfile: () => void;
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

      <div className="g-saturate grid grid-cols-2 gap-3">
        <BlinkTile preload={preloadBlink} neon={false} />
        <HomeTile
          icon={CalendarDays}
          open="schedule"
          title={tr("teacher.teacher_mobile_app.raspisanie")}
          hint={tr("teacher.today_screen.vsya_nedelya")}
          onClick={onSchedule}
        />
        <HomeTile
          icon={ClipboardCheck}
          open="review"
          title={tr("teacher.teacher_mobile_app.proverka")}
          hint={
            toReview > 0
              ? `${toReview} ${plural(toReview, tr("teacher.today_screen.rabota"), tr("teacher.today_screen.raboty"), tr("teacher.today_screen.rabot"))}`
              : tr("teacher.review_screen.vse_raboty_provereny")
          }
          onClick={onReview}
        />
        <HomeTile
          icon={UserRound}
          open="profile"
          title={tr("teacher.teacher_mobile_app.profil")}
          hint={tr("teacher.profile_screen.moi_gruppy_i_predmety")}
          onClick={onProfile}
        />
      </div>

      {toReview > 0 && (
        <button
          type="button"
          onClick={onReview}
          className="flex items-center gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] px-4 py-3.5 text-left"
        >
          <ClipboardCheck className="size-5 shrink-0 text-amber-300" />
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-semibold text-amber-200">
              {toReview} {plural(toReview, tr("teacher.today_screen.rabota"), tr("teacher.today_screen.raboty"), tr("teacher.today_screen.rabot"))}
            </span>{" "}
            <span className="text-[#c9c9cf]">
              {plural(toReview, tr("teacher.today_screen.zhdet"), tr("teacher.today_screen.zhdut"), tr("teacher.today_screen.zhdut"))}{" "}{tr("teacher.today_screen.proverki")}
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
                ? tr("teacher.today_screen.na_proshloy_pare", { absent: past.absent, plural: plural(past.absent, tr("teacher.today_screen.student_otsutstvoval"), tr("teacher.today_screen.studenta_otsutstvovali"), tr("teacher.today_screen.studentov_otsutstvovali")) })
                : tr("teacher.today_screen.proshlaya_para_ne_otmechena")}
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
            ? tr("teacher.today_screen.pary_segodnya")
            : tr("teacher.today_screen.pary", { label: planDay.label })}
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
                      {l.group} · {valueLabel(l.type)} · {formatRoom(l.room)}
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
              {tr("teacher.current_lesson.v_raspisanii_net_vashih_par")}
            </li>
          )}
        </ol>
        <button
          type="button"
          onClick={onSchedule}
          className="mt-1 flex w-full items-center justify-center gap-1 py-1.5 text-sm text-blk-accent"
        >
          {tr("teacher.today_screen.vsya_nedelya")}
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
    <Glass
      as="section"
      neon
      blur
      className="rounded-[var(--g-radius-hero)] px-[22px] pt-5 pb-[22px]"
    >
      {!now ? (
        <GlassSkeleton className="h-44" />
      ) : !next ? (
        <p className="relative flex items-center gap-2 text-sm text-blk-muted">
          <Moon className="size-4 text-blk-accent" />{tr("teacher.current_lesson.v_raspisanii_net_vashih_par")}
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
    </Glass>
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
              : "bg-(--blk-surface-2) text-[#c9c9cf]"
          }`}
        >
          {next.live && (
            <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
          )}
          {next.live
            ? tr("common.blink_screen.idet_seychas")
            : isToday
              ? tr("teacher.current_lesson.sleduyuschaya_para_2")
              : tr("teacher.today_screen.sleduyuschaya", { nextDayLabel: nextDayLabel(next) })}
        </span>
        <span className="text-sm text-blk-muted">{valueLabel(lesson.type)}</span>
      </div>
      <h2 className="mt-3 text-[22px] leading-tight font-semibold">
        {lesson.subject}
      </h2>
      <div className="mt-2 flex items-center gap-2 text-sm text-[#c9c9cf]">
        <Users className="size-4 text-blk-accent" />
        {lesson.group}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-(--blk-surface-deep)/70 px-3.5 py-3">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <MapPin className="size-3.5" />
            {tr("common.blink_screen.kabinet")}
          </div>
          <div className="mt-0.5 truncate text-2xl font-semibold">
            {lesson.room}
          </div>
        </div>
        <div className="rounded-2xl bg-(--blk-surface-deep)/70 px-3.5 py-3">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <Clock className="size-3.5" />
            {tr("teacher.today_screen.para", { value: lesson.slot + 1 })}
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
              <span>{tr("teacher.current_lesson.proshlo", { formatDuration: formatDuration(nowMin - start) })}</span>
              <span>{tr("teacher.current_lesson.do_konca", { formatDuration: formatDuration(end - nowMin) })}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-(--blk-track)">
              <div
                className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
                style={{ width: `${progress}%` }}
              />
            </div>
          </>
        ) : isToday && nowMin !== null ? (
          <p className="text-sm text-blk-muted">
            {tr("teacher.current_lesson.nachalo_cherez")}{" "}
            <span className="font-semibold text-blk-text">
              {formatDuration(start - nowMin)}
            </span>
          </p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-blk-muted">
            <Moon className="size-4 text-blk-accent" />
            {valueLabel(todayCount > 0 ? tr("teacher.today_screen.pary_na_segodnya_zaversheny") : tr("teacher.current_lesson.segodnya_par_net"))}
          </p>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onJournal(lesson)}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-blk-border bg-(--blk-surface) text-sm font-medium active:scale-[0.98]"
        >
          <NotebookPen className="size-4" />
          {tr("teacher.today_screen.zhurnal")}
        </button>
        <button
          type="button"
          onClick={onQr}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold active:scale-[0.98] ${
            qrOpen
              ? "g-primary bg-blk-accent text-(--blk-on-accent)"
              : "border border-blk-border bg-(--blk-surface) text-blk-muted"
          }`}
        >
          <QrCode className="size-4" />
          {tr("teacher.today_screen.qr_otmetka")}
        </button>
      </div>
    </div>
  );
}
