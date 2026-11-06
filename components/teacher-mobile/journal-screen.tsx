"use client";

import {
  Check,
  CheckCheck,
  CircleCheck,
  Clock,
  QrCode,
  Save,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { statusTone } from "@/components/ui/attendance-tone";
import {
  isValidJournalGrade,
  JOURNAL_GRADE_MAX,
  qrScanned,
  useAttendanceJournal,
} from "@/components/teacher/use-attendance-journal";
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUSES,
  formatClock,
  formatRoom,
  isPresentStatus,
  slots,
  type AttendanceStatus,
} from "@/lib/data";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Journal = NonNullable<ReturnType<typeof useAttendanceJournal>>;

/** Короткие подписи под палец; полные — в aria-label */
const SHORT: Record<AttendanceStatus, { label: string; icon: LucideIcon }> = lazyMap(() => ({
  present: { label: tr("teacher.journal_screen.byl"), icon: Check },
  late: { label: tr("teacher.journal_screen.opozdal"), icon: Clock },
  absent: { label: tr("common.teacher_reports_data.net"), icon: X },
  excused: { label: tr("teacher.journal_screen.uvazh"), icon: ShieldCheck },
}));

export function JournalScreen({
  journal: j,
  keyboardOpen,
  onLessonChange,
}: {
  /** Журнал из оболочки (черновики общие с QR-экраном) */
  journal: Journal | null;
  keyboardOpen: boolean;
  onLessonChange: (id: string) => void;
}) {
  if (!j) {
    return (
      <p className="rounded-2xl bg-blk-card px-4 py-10 text-center text-sm text-blk-muted">
        {tr("teacher.journal_screen.v_raspisanii_net_vashih_par")}
      </p>
    );
  }

  const { lesson, lessons, students, byStudent, entry } = j;
  const slot = slots()[lesson.slot];

  return (
    <div className="flex flex-col gap-4">
      <p className="-mt-2 px-1 text-sm text-blk-muted">
        {j.day.isToday ? tr("common.week_schedule.segodnya") : j.day.label}{" "}{tr("teacher.journal_screen.buduschie_pary_otmechat_nelzya")}
      </p>

      {/* Выбор пары дня */}
      <div
        role="tablist"
        aria-label={tr("teacher.journal_screen.para")}
        data-no-swipe
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      >
        {lessons.map((l) => {
          const active = l.id === lesson.id;
          return (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onLessonChange(l.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-sm ${
                active
                  ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                  : "border-blk-border bg-blk-card text-[#c9c9cf]"
              }`}
            >
              {tr("teacher.journal_screen.para_2", { value: l.slot + 1, group: l.group })}
              {j.hasRecords(l.id) && (
                <Check className="size-4 text-emerald-300" />
              )}
            </button>
          );
        })}
      </div>

      <section className="rounded-2xl border border-blk-border bg-blk-card p-4">
        <div className="text-base font-semibold">{lesson.subject}</div>
        <div className="mt-0.5 text-sm text-blk-muted">
          {valueLabel(lesson.type)} · {slot.start}–{slot.end} · {formatRoom(lesson.room)}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm text-[#c9c9cf]">
            {tr("teacher.journal_screen.prisutstvuyut")}{" "}
            <span className="font-semibold text-blk-text tabular-nums">
              {j.presentCount}/{students.length}
            </span>
          </span>
          <button
            type="button"
            onClick={j.markAllPresent}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-blk-accent/10 px-3 text-sm font-medium text-blk-accent active:scale-[0.98]"
          >
            <CheckCheck className="size-4" />
            {tr("teacher.journal_screen.vse_prishli")}
          </button>
        </div>
      </section>

      <ul className="flex flex-col gap-2.5">
        {students.map((s) => {
          const { attendance, grade } = entry(s.id);
          const gradeInvalid = !isValidJournalGrade(grade);
          const record = byStudent.get(s.id);
          return (
            <li
              key={s.id}
              className="rounded-2xl border border-blk-border bg-blk-card p-3"
            >
              <div className="flex items-center gap-3">
                <Avatar seed={s.id} name={s.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{s.name}</div>
                  {qrScanned(record) && (
                    <div className="flex items-center gap-1 text-sm text-blk-muted tabular-nums">
                      <QrCode className="size-3.5" />
                      {tr("teacher.journal_screen.po_qr_v", { formatClock: formatClock(record.markedAt) })}
                    </div>
                  )}
                </div>
                <input
                  inputMode="numeric"
                  aria-label={tr("teacher.journal_screen.ball_za_zanyatie", { name: s.name })}
                  aria-invalid={gradeInvalid}
                  value={grade}
                  disabled={attendance !== null && !isPresentStatus(attendance)}
                  onChange={(e) =>
                    j.updateEntry(s.id, {
                      grade: e.target.value.replace(/[^\d]/g, "").slice(0, 3),
                    })
                  }
                  placeholder={tr("common.teacher_reports_data.ball")}
                  className={`h-11 w-[4.5rem] shrink-0 rounded-xl border bg-(--blk-surface) px-2 text-center tabular-nums outline-none placeholder:text-blk-muted focus:border-blk-accent/60 disabled:opacity-40 ${
                    gradeInvalid
                      ? "border-[#ff5c8a]/60 text-[#ff8fae]"
                      : "border-blk-border"
                  }`}
                />
              </div>
              <div
                role="radiogroup"
                aria-label={tr("teacher.journal_screen.poseschaemost", { name: s.name })}
                className="mt-2.5 grid grid-cols-4 gap-1.5"
              >
                {ATTENDANCE_STATUSES.map((v) => {
                  const { label, icon: Icon } = SHORT[v];
                  const on = attendance === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={ATTENDANCE_STATUS_LABEL[v]}
                      onClick={() => j.updateEntry(s.id, { attendance: v })}
                      className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-medium active:scale-[0.97] ${
                        on
                          ? `${statusTone[v]} ring-1 ring-current/30`
                          : "bg-(--blk-surface) text-blk-muted"
                      }`}
                    >
                      <Icon className="size-4" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>

      {/* Сохранение — над нижней навигацией */}
      <div
        className={`sticky z-20 ${keyboardOpen ? "bottom-2" : "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"}`}
      >
        <div className="rounded-2xl border border-blk-border bg-(--blk-surface-deep)/95 p-2 backdrop-blur-xl">
          <button
            type="button"
            onClick={() => void j.save()}
            disabled={!j.isDirty}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blk-accent text-sm font-semibold text-[#1a1014] active:scale-[0.99] disabled:bg-(--blk-surface-2) disabled:text-blk-muted"
          >
            {j.isDirty ? (
              <>
                <Save className="size-4" />
                {tr("teacher.journal_screen.sohranit_otmecheno", { markedCount: j.markedCount, count: students.length })}
              </>
            ) : j.savedAt ? (
              <>
                <CircleCheck className="size-4" />
                {tr("teacher.journal_screen.sohraneno_v", { formatClock: formatClock(j.savedAt) })}
              </>
            ) : (
              tr("teacher.journal_screen.bally_0_u_otsutstvuyuschih_ne", { JOURNAL_GRADE_MAX })
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
