"use client";

import {
  BookOpenCheck,
  MapPin,
  MonitorCheck,
  Pencil,
  Trash2,
  User,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { StatusBadge, type StatusTone } from "@/components/glass/status-badge";
import {
  countdownText,
  examCountdown,
  formatLabel,
  kindLabel,
  placeLine,
  type Countdown,
  type Exam,
} from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";

const tone = (c: Countdown): StatusTone =>
  c.kind === "now" || c.kind === "today"
    ? "danger"
    : c.kind === "tomorrow" || (c.kind === "days" && c.days <= 3)
      ? "warning"
      : "neutral";

/** Чип обратного отсчёта: «через 12 дней», «завтра в 09:00», «сегодня 14:15». */
export function CountdownChip({ exam, now }: { exam: Exam; now: Date | null }) {
  if (!now) return null;
  const c = examCountdown(exam, now);
  return (
    <StatusBadge tone={tone(c)} className="shrink-0 whitespace-nowrap">
      {countdownText(c)}
    </StatusBadge>
  );
}

/**
 * Карточка экзамена: время слева, дисциплина, место (корпус · аудитория ·
 * тип), группа, форма, преподаватель. Длинные названия и аудитории
 * переносятся целиком — без обрезки.
 */
export function ExamCard({
  exam,
  now,
  showGroup = true,
  action,
  onEdit,
  onDelete,
  muted = false,
}: {
  exam: Exam;
  now: Date | null;
  showGroup?: boolean;
  /** «Подготовиться» / «Готовность группы» */
  action?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  /** Прошедший — приглушённо */
  muted?: boolean;
}) {
  const place = placeLine(exam);
  return (
    <article
      data-exam={exam.id}
      aria-label={exam.subject}
      className={`relative flex gap-3 overflow-hidden rounded-2xl border border-blk-border bg-(--blk-surface) p-3.5 ${muted ? "opacity-70" : ""}`}
    >
      <span
        aria-hidden
        className={`absolute top-3 bottom-3 left-0 w-[3px] rounded-r-full ${exam.kind === "iga" ? "bg-sky-300" : exam.kind === "credit" ? "bg-[#c9c9cf]" : "bg-blk-accent"}`}
      />
      <div className="flex w-14 shrink-0 flex-col items-start pl-1 tabular-nums">
        <span className="text-base font-semibold">{exam.startsAt}</span>
        <span className="text-sm text-blk-muted">{exam.endsAt}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
          <h4 className="min-w-0 text-[15px] leading-snug font-medium [overflow-wrap:anywhere]">
            {exam.subject}
          </h4>
          <CountdownChip exam={exam} now={now} />
        </div>
        <div className="text-sm text-[#c9c9cf]">
          {kindLabel(exam.kind)}
        </div>
        {place && (
          <div className="flex items-start gap-1.5 text-sm text-blk-muted">
            <MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{place}</span>
          </div>
        )}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-blk-muted">
          {showGroup && (
            <span className="flex items-center gap-1.5">
              <Users aria-hidden className="size-3.5 shrink-0" />
              <span className="[overflow-wrap:anywhere]">{exam.group}</span>
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <MonitorCheck aria-hidden className="size-3.5 shrink-0" />
            {formatLabel(exam.format)}
          </span>
        </div>
        {exam.teacherName && (
          <div className="flex items-start gap-1.5 text-sm text-blk-muted">
            <User aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {exam.teacherName}
            </span>
          </div>
        )}
        {exam.note && (
          <p className="text-sm text-blk-muted [overflow-wrap:anywhere]">
            {exam.note}
          </p>
        )}
        {(action || onEdit || onDelete) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {action}
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                aria-label={tr("common.exams.edit_named", { subject: exam.subject })}
                className="flex min-h-9 items-center gap-1.5 rounded-xl border border-blk-border px-3 text-sm text-[#c9c9cf] hover:bg-(--blk-surface-2)"
              >
                <Pencil aria-hidden className="size-3.5" />
                {tr("common.exams.edit")}
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                aria-label={tr("common.exams.delete_named", { subject: exam.subject })}
                className="flex min-h-9 items-center gap-1.5 rounded-xl border border-blk-border px-3 text-sm text-[#ff8fae] hover:bg-[#ff5c8a]/10"
              >
                <Trash2 aria-hidden className="size-3.5" />
                {tr("common.exams.delete")}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** Кнопка «Подготовиться» под карточкой студента. */
export function PrepareButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-9 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 text-sm font-medium text-blk-accent hover:bg-blk-accent/25"
    >
      <BookOpenCheck aria-hidden className="size-4" />
      {tr("common.exams.prepare")}
    </button>
  );
}
