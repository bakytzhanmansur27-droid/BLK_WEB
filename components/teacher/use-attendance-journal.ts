"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useNow } from "@/components/ui/use-now";
import type { WorkDay } from "./data";
import {
  attendanceFor,
  attendanceStatus,
  groupRoster,
  isPresentStatus,
  QR_OPEN_ERRORS,
  qrButtonHint,
  qrWindow,
  type AttendanceRecord,
  type AttendanceStatus,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";

export type JournalEntry = {
  attendance: AttendanceStatus | null;
  grade: string;
};
type Journal = Record<string, JournalEntry>;

export const JOURNAL_GRADE_MAX = 100;
const emptyEntry: JournalEntry = { attendance: null, grade: "" };

/** Студент сам отсканировал QR (а не получил «Отсутствовал» при завершении) */
export function qrScanned(
  r: AttendanceRecord | undefined,
): r is AttendanceRecord {
  return r?.method === "qr" && isPresentStatus(attendanceStatus(r));
}

/** Сохраненные записи журнала → состояние формы. */
function toJournal(records: AttendanceRecord[]): Journal {
  return Object.fromEntries(
    records.map((r) => [
      r.studentId,
      {
        attendance: attendanceStatus(r),
        grade: r.score === undefined ? "" : String(r.score),
      } satisfies JournalEntry,
    ]),
  );
}

export function isValidJournalGrade(grade: string) {
  if (grade === "") return true;
  const n = Number(grade);
  return Number.isInteger(n) && n >= 0 && n <= JOURNAL_GRADE_MAX;
}

/**
 * Журнал пары: черновик отметок и баллов поверх базы, «все присутствуют»,
 * сохранение изменённых строк и доступность QR. Общий для веб-кабинета
 * (attendance-journal.tsx) и мобилки (/m/teacher). Черновики хранятся по
 * всем парам дня — переключение пары или вкладки их не теряет.
 * null — в дне нет пар.
 */
export function useAttendanceJournal(
  day: WorkDay | null,
  lessonId: string | null,
) {
  const db = useDatabase();
  const api = useDataApi();
  const now = useNow();
  const [drafts, setDrafts] = useState<Record<string, Journal>>({});

  const lessons = day?.lessons ?? [];
  const lesson = lessons.find((l) => l.id === lessonId) ?? lessons[0];
  if (!day || !lesson) return null;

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
    ? tr("teacher.use_attendance_journal.otmetka_po_qr_tolko_v")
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

  function updateEntry(studentId: string, patch: Partial<JournalEntry>) {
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

  /**
   * Черновик пары дня больше не нужен (сохранён или итог QR уже в базе).
   * По умолчанию — выбранной пары.
   */
  function discardDraft(id = lesson.id) {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[`${id}:${dayIso}`];
      return next;
    });
  }

  async function save() {
    const unmarked = students.length - markedCount;
    if (unmarked > 0) {
      toast.error(tr("teacher.use_attendance_journal.zhurnal_ne_sohranen"), {
        description: tr("teacher.use_attendance_journal.otmette_poseschaemost_esche_student_ov", { unmarked }),
      });
      return;
    }
    if (students.some((s) => !isValidJournalGrade(entry(s.id).grade))) {
      toast.error(tr("teacher.use_attendance_journal.zhurnal_ne_sohranen"), {
        description: tr("teacher.use_attendance_journal.ocenka_celoe_chislo_ot_0", { JOURNAL_GRADE_MAX }),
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
      toast.error(tr("teacher.use_attendance_journal.zhurnal_ne_sohranen"), {
        description: (e as Error).message,
      });
      return;
    }
    // Черновик сохранен — дальше журнал показывает данные из базы
    discardDraft();
    const graded = students.filter((s) => entry(s.id).grade !== "").length;
    toast.success(tr("teacher.use_attendance_journal.zhurnal_sohranen"), {
      description: tr("teacher.use_attendance_journal.prisutstvovali_iz_ocenok", { group: lesson.group, presentCount, count: students.length, graded }),
    });
  }

  return {
    day,
    lesson,
    lessons,
    students,
    byStudent,
    /** Есть ли сохранённые отметки у пары дня — галочка у выбора пары */
    hasRecords: (id: string) => attendanceFor(db, id, dayIso).length > 0,
    entry,
    updateEntry,
    markAllPresent,
    discardDraft,
    save,
    presentCount,
    markedCount,
    savedAt,
    isDirty,
    qrHint,
    qrLabel,
  };
}
