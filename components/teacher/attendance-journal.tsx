"use client";

import { Check, CheckCheck, NotebookPen, QrCode, Save } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { primaryButtonClass } from "@/components/ui/modal";
import { statusTone } from "@/components/ui/attendance-tone";
import { useNow } from "@/components/ui/use-now";
import { AttendanceQrScreen } from "./attendance-qr-screen";
import type { WorkDay } from "./data";
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUSES,
  attendanceFor,
  attendanceStatus,
  formatClock,
  groupRoster,
  isPresentStatus,
  QR_OPEN_ERRORS,
  qrButtonHint,
  qrWindow,
  slots,
  type AttendanceRecord,
  type AttendanceStatus,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";

/** Студент сам отсканировал QR (а не получил «Отсутствовал» при завершении) */
function qrScanned(r: AttendanceRecord | undefined): r is AttendanceRecord {
  return r?.method === "qr" && isPresentStatus(attendanceStatus(r));
}

type Entry = { attendance: AttendanceStatus | null; grade: string };
type Journal = Record<string, Entry>;

const GRADE_MAX = 100;
const emptyEntry: Entry = { attendance: null, grade: "" };

/** Сохраненные записи журнала → состояние формы. */
function toJournal(records: AttendanceRecord[]): Journal {
  return Object.fromEntries(
    records.map((r) => [
      r.studentId,
      {
        attendance: attendanceStatus(r),
        grade: r.score === undefined ? "" : String(r.score),
      } satisfies Entry,
    ]),
  );
}

function isValidGrade(grade: string) {
  if (grade === "") return true;
  const n = Number(grade);
  return Number.isInteger(n) && n >= 0 && n <= GRADE_MAX;
}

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
  const db = useDatabase();
  const api = useDataApi();
  // Несохраненные правки по всем парам дня: переключение вкладок их не теряет
  const [drafts, setDrafts] = useState<Record<string, Journal>>({});
  const closeQr = useCallback(() => onQrOpenChange(false), [onQrOpenChange]);
  const now = useNow();

  const lessons = day?.lessons ?? [];
  const lesson = lessons.find((l) => l.id === lessonId) ?? lessons[0];

  if (!day || !lesson) {
    return (
      <section className="rounded-2xl border border-blk-border bg-blk-card px-6 py-12 text-center text-sm text-blk-muted">
        В расписании нет ваших пар — журнал пуст
      </section>
    );
  }

  const dayIso = day.iso;
  const key = `${lesson.id}:${dayIso}`;
  const records = attendanceFor(db, lesson.id, dayIso);
  const stored = toJournal(records);
  const students = groupRoster(db, lesson.group);
  const journal = drafts[key] ?? stored;
  const entry = (id: string) => journal[id] ?? emptyEntry;
  const savedAt = records.reduce<string | null>(
    (latest, r) => (!latest || r.markedAt > latest ? r.markedAt : latest),
    null,
  );

  const presentCount = students.filter((s) => {
    const a = entry(s.id).attendance;
    return a !== null && isPresentStatus(a);
  }).length;
  const byStudent = new Map(records.map((r) => [r.studentId, r]));
  const markedCount = students.filter(
    (s) => entry(s.id).attendance !== null,
  ).length;
  // QR — только в день пары и во время неё (за 10 мин до начала — можно)
  const qrState = now ? qrWindow(lesson.slot, now) : null;
  const qrHint = !day.isToday
    ? "Отметка по QR — только в день пары"
    : qrState && qrState !== "open"
      ? QR_OPEN_ERRORS[qrState]
      : null;
  // Видимая подпись у неактивной кнопки (title — подробнее)
  const qrLabel = !day.isToday
    ? qrButtonHint(lesson.slot, "after")
    : qrState && qrState !== "open"
      ? qrButtonHint(lesson.slot, qrState)
      : null;
  const isDirty =
    drafts[key] !== undefined &&
    JSON.stringify(drafts[key]) !== JSON.stringify(stored);

  function updateEntry(studentId: string, patch: Partial<Entry>) {
    setDrafts((prev) => {
      const current = prev[key] ?? stored;
      const next = { ...(current[studentId] ?? emptyEntry), ...patch };
      // У отсутствующих оценку не ставим
      if (next.attendance && !isPresentStatus(next.attendance)) next.grade = "";
      return { ...prev, [key]: { ...current, [studentId]: next } };
    });
  }

  function markAllPresent() {
    setDrafts((prev) => {
      const current = prev[key] ?? stored;
      const next: Journal = { ...current };
      // Уже отмеченных (опоздал, уваж. причина) не перезаписываем
      for (const s of students) {
        const prevEntry = current[s.id] ?? emptyEntry;
        if (prevEntry.attendance === null)
          next[s.id] = { ...prevEntry, attendance: "present" };
      }
      return { ...prev, [key]: next };
    });
  }

  function finishQr() {
    onQrOpenChange(false);
    // Итог сессии уже в базе — черновик этой пары больше не нужен
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function handleSave() {
    const unmarked = students.length - markedCount;
    if (unmarked > 0) {
      toast.error("Журнал не сохранен", {
        description: `Отметьте посещаемость ещё ${unmarked} студент(ов)`,
      });
      return;
    }
    if (students.some((s) => !isValidGrade(entry(s.id).grade))) {
      toast.error("Журнал не сохранен", {
        description: `Оценка — целое число от 0 до ${GRADE_MAX}`,
      });
      return;
    }

    // Только изменённые строки: отметки по QR остаются как есть
    const changed = students.filter(
      (s) => JSON.stringify(entry(s.id)) !== JSON.stringify(stored[s.id]),
    );
    try {
      await api.saveAttendance(
        lesson.id,
        dayIso,
        changed.map((s) => {
          const { attendance, grade } = entry(s.id);
          return {
            studentId: s.id,
            status: attendance ?? "absent",
            score: grade === "" ? undefined : Number(grade),
          };
        }),
      );
    } catch (e) {
      toast.error("Журнал не сохранен", {
        description: (e as Error).message,
      });
      return;
    }
    // Черновик сохранен — дальше журнал показывает данные из базы
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    const graded = students.filter((s) => entry(s.id).grade !== "").length;
    toast.success("Журнал сохранен", {
      description: `${lesson.group} · присутствовали ${presentCount} из ${students.length} · оценок: ${graded}`,
    });
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <div className="flex items-center gap-3">
          <NotebookPen className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">
            {day.isToday ? "Журнал за сегодня" : `Журнал · ${day.label}`}
          </h2>
        </div>
        <div
          role="tablist"
          aria-label="Пара"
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
                {l.slot + 1} пара · {l.group}
                {attendanceFor(db, l.id, day.iso).length > 0 && (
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
            {lesson.type} · {slots()[lesson.slot].start}–
            {slots()[lesson.slot].end} ·{" "}
          </span>
          Присутствуют{" "}
          <span className="font-medium text-blk-text tabular-nums">
            {presentCount}/{students.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={markAllPresent}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-blk-accent transition-colors hover:bg-blk-accent/10"
          >
            <CheckCheck className="size-4" />
            Отметить всех присутствующими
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
            Отметить посещаемость
          </button>
        </div>
      </div>

      <ul className="px-3 py-3">
        {students.map((s, i) => {
          const { attendance, grade } = entry(s.id);
          const gradeInvalid = !isValidGrade(grade);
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
                    title={`Отметка по QR в ${formatClock(byStudent.get(s.id)!.markedAt)}`}
                    className="flex items-center gap-0.5 text-[11px] font-normal text-blk-muted tabular-nums"
                  >
                    <QrCode className="size-3" />
                    {formatClock(byStudent.get(s.id)!.markedAt)}
                  </span>
                )}
              </span>

              <div
                role="radiogroup"
                aria-label={`Посещаемость: ${s.name}`}
                className="flex flex-wrap rounded-lg border border-blk-border bg-[#0f0f12] p-0.5"
              >
                {ATTENDANCE_STATUSES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={attendance === v}
                    onClick={() => updateEntry(s.id, { attendance: v })}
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
                aria-label={`Оценка: ${s.name}`}
                aria-invalid={gradeInvalid}
                value={grade}
                disabled={attendance !== null && !isPresentStatus(attendance)}
                onChange={(e) =>
                  updateEntry(s.id, {
                    grade: e.target.value.replace(/[^\d]/g, "").slice(0, 3),
                  })
                }
                placeholder="—"
                title={`Оценка 0–${GRADE_MAX}`}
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
          {isDirty
            ? `Есть несохраненные изменения · отмечено ${markedCount}/${students.length}`
            : savedAt
              ? `Сохранено в ${new Date(savedAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`
              : `Оценки по шкале 0–${GRADE_MAX}, у отсутствующих не ставятся`}
        </span>
        <button
          type="button"
          onClick={handleSave}
          disabled={!isDirty}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`}
        >
          <Save className="size-4" />
          Сохранить журнал
        </button>
      </div>

      {qrOpen && day.isToday && (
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
