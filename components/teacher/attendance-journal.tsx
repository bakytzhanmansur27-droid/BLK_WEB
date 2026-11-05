"use client";

import { Check, CheckCheck, NotebookPen, QrCode, Save } from "lucide-react";
import { useCallback } from "react";
import { Avatar } from "@/components/ui/avatar";
import { primaryButtonClass } from "@/components/ui/modal";
import { statusTone } from "@/components/ui/attendance-tone";
import { AttendanceQrScreen } from "./attendance-qr-screen";
import type { WorkDay } from "./data";
import {
  isValidJournalGrade,
  JOURNAL_GRADE_MAX,
  qrScanned,
  useAttendanceJournal,
} from "./use-attendance-journal";
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUSES,
  formatClock,
  isPresentStatus,
  slots,
} from "@/lib/data";
import { tr, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

export function AttendanceJournal({
  day,
  lessonId,
  onLessonChange,
  qrOpen,
  onQrOpenChange,
}: {
  day: WorkDay | null;
  lessonId: string | null;
  onLessonChange: (id: string) => void;
  qrOpen: boolean;
  onQrOpenChange: (open: boolean) => void;
}) {
  const j = useAttendanceJournal(day, lessonId);
  const closeQr = useCallback(() => onQrOpenChange(false), [onQrOpenChange]);

  if (!j) {
    return (
      <section className="rounded-2xl border border-blk-border bg-blk-card px-6 py-12 text-center text-sm text-blk-muted">
        {tr("teacher.journal_screen.v_raspisanii_net_vashih_par")}
      </section>
    );
  }

  const { lesson, lessons, students, byStudent, entry, qrHint, qrLabel } = j;

  function finishQr() {
    onQrOpenChange(false);
    // Итог сессии уже в базе — черновик этой пары больше не нужен
    j?.discardDraft();
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <div className="flex items-center gap-3">
          <NotebookPen className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">
            {j.day.isToday ? tr("teacher.attendance_journal.zhurnal_za_segodnya") : tr("teacher.attendance_journal.zhurnal", { label: j.day.label })}
          </h2>
        </div>
        <div
          role="tablist"
          aria-label={tr("teacher.journal_screen.para")}
          className="flex flex-wrap gap-1.5"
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
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                  active
                    ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                    : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                }`}
              >
                {tr("teacher.journal_screen.para_2", { value: l.slot + 1, group: l.group })}
                {j.hasRecords(l.id) && (
                  <Check className="size-3 text-emerald-300" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-4 text-sm">
        <div className="text-[#c9c9cf]">
          <span className="text-blk-muted">
            {valueLabel(lesson.type)} · {slots()[lesson.slot].start}–
            {slots()[lesson.slot].end} ·{" "}
          </span>
          {tr("teacher.journal_screen.prisutstvuyut")}{" "}
          <span className="font-medium text-blk-text tabular-nums">
            {j.presentCount}/{students.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={j.markAllPresent}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-blk-accent transition-colors hover:bg-blk-accent/10"
          >
            <CheckCheck className="size-4" />
            {tr("teacher.attendance_journal.otmetit_vseh_prisutstvuyuschimi")}
          </button>
          {qrLabel && <span className="text-xs text-blk-muted">{qrLabel}</span>}
          <button
            type="button"
            onClick={() => onQrOpenChange(true)}
            disabled={qrHint !== null}
            title={qrHint ?? undefined}
            className="flex items-center gap-1.5 rounded-lg bg-blk-accent px-3 py-1.5 text-xs font-medium text-[#1a1014] shadow-[0_6px_18px_-8px_color-mix(in_srgb,var(--color-blk-accent)_80%,transparent)] transition-colors hover:bg-(--blk-accent-hover) disabled:cursor-not-allowed disabled:opacity-50"
          >
            <QrCode className="size-4" />
            {tr("teacher.current_lesson.otmetit_poseschaemost")}
          </button>
        </div>
      </div>

      <ul className="px-3 py-3">
        {students.map((s, i) => {
          const { attendance, grade } = entry(s.id);
          const gradeInvalid = !isValidJournalGrade(grade);
          return (
            <li
              key={s.id}
              className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-[#17171b]"
            >
              <span className="w-5 text-right text-xs text-blk-muted tabular-nums">
                {i + 1}
              </span>
              <Avatar seed={s.id} name={s.name} />
              <span className="flex min-w-[140px] flex-1 items-center gap-1.5 truncate text-sm font-medium">
                {s.name}
                {qrScanned(byStudent.get(s.id)) && (
                  <span
                    title={tr("teacher.attendance_journal.otmetka_po_qr_v", { formatClock: formatClock(byStudent.get(s.id)!.markedAt) })}
                    className="flex items-center gap-0.5 text-[11px] font-normal text-blk-muted tabular-nums"
                  >
                    <QrCode className="size-3" />
                    {formatClock(byStudent.get(s.id)!.markedAt)}
                  </span>
                )}
              </span>

              <div
                role="radiogroup"
                aria-label={tr("teacher.journal_screen.poseschaemost", { name: s.name })}
                className="flex flex-wrap rounded-lg border border-blk-border bg-[#0f0f12] p-0.5"
              >
                {ATTENDANCE_STATUSES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={attendance === v}
                    onClick={() => j.updateEntry(s.id, { attendance: v })}
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs transition-colors ${
                      attendance === v
                        ? statusTone[v]
                        : "text-blk-muted hover:text-blk-text"
                    }`}
                  >
                    {attendance === v && <Check className="size-3.5" />}
                    {ATTENDANCE_STATUS_LABEL[v]}
                  </button>
                ))}
              </div>

              <input
                inputMode="numeric"
                aria-label={tr("teacher.attendance_journal.ocenka", { name: s.name })}
                aria-invalid={gradeInvalid}
                value={grade}
                disabled={attendance !== null && !isPresentStatus(attendance)}
                onChange={(e) =>
                  j.updateEntry(s.id, {
                    grade: e.target.value.replace(/[^\d]/g, "").slice(0, 3),
                  })
                }
                placeholder="—"
                title={tr("teacher.attendance_journal.ocenka_0", { JOURNAL_GRADE_MAX })}
                className={`w-16 rounded-lg border bg-[#17171b] px-2 py-1.5 text-center text-sm tabular-nums outline-none transition-colors placeholder:text-blk-muted focus:border-blk-accent/60 disabled:cursor-not-allowed disabled:opacity-40 ${
                  gradeInvalid
                    ? "border-[#ff5c8a]/60 text-[#ff8fae]"
                    : "border-blk-border"
                }`}
              />
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-blk-border px-6 py-4">
        <span className="text-xs text-blk-muted">
          {j.isDirty
            ? tr("teacher.attendance_journal.est_nesohranennye_izmeneniya_otmecheno", { markedCount: j.markedCount, count: students.length })
            : j.savedAt
              ? tr("teacher.attendance_journal.sohraneno_v", { toLocaleTimeString: new Date(j.savedAt).toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit" }) })
              : tr("teacher.attendance_journal.ocenki_po_shkale_0_u", { JOURNAL_GRADE_MAX })}
        </span>
        <button
          type="button"
          onClick={() => void j.save()}
          disabled={!j.isDirty}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`}
        >
          <Save className="size-4" />
          {tr("teacher.attendance_journal.sohranit_zhurnal")}
        </button>
      </div>

      {qrOpen && j.day.isToday && (
        <AttendanceQrScreen
          key={lesson.id}
          lesson={lesson}
          students={students}
          onClose={closeQr}
          onFinished={finishQr}
        />
      )}
    </section>
  );
}
