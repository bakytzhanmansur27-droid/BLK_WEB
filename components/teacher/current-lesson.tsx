import {
  ClipboardCheck,
  Clock,
  MapPin,
  Moon,
  QrCode,
  Users,
} from "lucide-react";
import {
  DAYS,
  QR_OPEN_ERRORS,
  qrButtonHint,
  qrWindow,
  slots,
  toMinutes,
  type NextLesson,
} from "@/lib/data";
import type { TodayLesson } from "./data";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** «1 ч 20 мин» */
export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return tr("teacher.current_lesson.min", { m });
  return m === 0 ? tr("teacher.current_lesson.ch", { h }) : tr("teacher.current_lesson.ch_min", { h, m });
}

/** День ближайшей пары не сегодня: «завтра», «пятница». */
export function nextDayLabel(next: NextLesson<TodayLesson>) {
  if (next.daysAhead === 1) return tr("common.teacher_data.zavtra");
  return DAYS[next.lesson.day].full.toLowerCase();
}

export function CurrentLesson({
  next,
  todayCount,
  nowMin,
  onOpenJournal,
  onShowQr,
}: {
  /** Текущая или ближайшая пара преподавателя; null — в расписании пар нет. */
  next: NextLesson<TodayLesson> | null;
  /** Сколько пар у преподавателя сегодня */
  todayCount: number;
  nowMin: number | null;
  onOpenJournal: (lesson: TodayLesson) => void;
  onShowQr: (lesson: TodayLesson) => void;
}) {
  if (!next) {
    return (
      <section className="flex h-full flex-col justify-center rounded-2xl border border-blk-border bg-blk-card p-6">
        <div className="flex items-center gap-2 text-sm text-blk-muted">
          <Moon className="size-4 text-blk-accent" />{tr("teacher.current_lesson.v_raspisanii_net_vashih_par")}
        </div>
      </section>
    );
  }

  const { lesson } = next;
  const slot = slots()[lesson.slot];
  const start = toMinutes(slot.start);
  const end = toMinutes(slot.end);
  const isToday = next.daysAhead === 0;
  const isLive = next.live;
  // Ближайшая пара не сегодня: либо сегодня всё закончилось, либо пар нет
  const dayOver = !isToday;
  const progress =
    isLive && nowMin !== null ? ((nowMin - start) / (end - start)) * 100 : 0;
  // Отметку по QR открывают только во время пары (за 10 мин до начала — можно)
  const qrState =
    isToday && nowMin !== null ? qrWindow(lesson.slot, nowMin) : null;
  const qrHint = !isToday
    ? tr("teacher.current_lesson.otmetka_po_qr_v_den")
    : qrState && qrState !== "open"
      ? QR_OPEN_ERRORS[qrState]
      : null;
  // Видимая подпись у неактивной кнопки (title — подробнее)
  const qrLabel = !isToday
    ? qrButtonHint(lesson.slot, "otherDay", nextDayLabel(next))
    : qrState && qrState !== "open"
      ? qrButtonHint(lesson.slot, qrState)
      : null;

  return (
    <section className="relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-blk-border bg-linear-to-br from-[#1a1a1f] to-[#121215] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_40px_-16px_color-mix(in_srgb,var(--color-blk-accent)_30%,transparent)]">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-blk-accent/10 blur-3xl"
      />

      <div className="relative flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium ${
              isLive
                ? "border-blk-accent/40 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border bg-(--blk-surface-2) text-[#c9c9cf]"
            }`}
          >
            {isLive && (
              <span className="relative flex size-2">
                <span className="absolute inset-0 animate-ping rounded-full bg-blk-accent opacity-75" />
                <span className="relative size-2 rounded-full bg-blk-accent" />
              </span>
            )}
            {dayOver
              ? tr("teacher.current_lesson.sleduyuschaya_para", { nextDayLabel: nextDayLabel(next) })
              : isLive
                ? tr("common.blink_screen.idet_seychas")
                : tr("teacher.current_lesson.sleduyuschaya_para_2")}
          </span>

          <h2 className="mt-4 text-[26px] leading-tight font-semibold tracking-tight">
            {lesson.subject}
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#c9c9cf]">
            <span className="flex items-center gap-1.5">
              <Clock className="size-4 text-blk-accent" />
              {tr("teacher.current_lesson.para", { value: lesson.slot + 1, start: slot.start, end: slot.end })}
            </span>
            <span className="flex items-center gap-1.5">
              <Users className="size-4 text-blk-accent" />
              {lesson.group} · {valueLabel(lesson.type)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-blk-border bg-(--blk-surface-deep)/70 px-5 py-3 text-center">
          <div className="flex items-center justify-center gap-1 text-xs text-blk-muted">
            <MapPin className="size-3.5" />
            {tr("common.value.19p6wt1")}
          </div>
          <div className="mt-0.5 text-4xl font-semibold tracking-tight">
            {lesson.room}
          </div>
        </div>
      </div>

      <div className="relative mt-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-[220px] flex-1">
          {isLive && nowMin !== null ? (
            <>
              <div className="flex justify-between text-xs text-blk-muted">
                <span>{tr("teacher.current_lesson.proshlo", { formatDuration: formatDuration(nowMin - start) })}</span>
                <span>{tr("teacher.current_lesson.do_konca", { formatDuration: formatDuration(end - nowMin) })}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-(--blk-track)">
                <div
                  className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-700"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </>
          ) : dayOver ? (
            <p className="flex items-center gap-2 text-sm text-blk-muted">
              <Moon className="size-4 text-blk-accent" />
              {todayCount > 0
                ? tr("teacher.current_lesson.pary_na_segodnya_zaversheny", { todayCount })
                : tr("teacher.current_lesson.segodnya_par_net")}
            </p>
          ) : (
            nowMin !== null && (
              <p className="text-sm text-blk-muted">
                {tr("teacher.current_lesson.nachalo_cherez")}{" "}
                <span className="font-medium text-blk-text">
                  {formatDuration(start - nowMin)}
                </span>
              </p>
            )
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onOpenJournal(lesson)}
            className={secondaryButtonClass}
          >
            <ClipboardCheck className="size-4" />
            {tr("teacher.current_lesson.otkryt_zhurnal")}
          </button>
          <button
            type="button"
            onClick={() => onShowQr(lesson)}
            disabled={qrHint !== null}
            title={qrHint ?? undefined}
            className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <QrCode className="size-4" />
            {tr("teacher.current_lesson.otmetit_poseschaemost")}
          </button>
        </div>
      </div>
      {qrLabel && (
        <p className="relative mt-2 text-right text-xs text-blk-muted">
          {qrLabel}
        </p>
      )}
    </section>
  );
}
