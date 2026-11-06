"use client";

import { QrCode } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { selectClass } from "@/components/ui/modal";
import { statusTone } from "@/components/ui/attendance-tone";
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUSES,
  attendanceStatus,
  DAYS,
  formatClock,
  formatShortDate,
  slots,
  subjectName,
  type AttendanceRecord,
  type AttendanceStatus,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Журнал посещаемости группы для админа: занятие → отметки студентов. */
export function GroupJournal({ groupId }: { groupId: string }) {
  const db = useDatabase();
  const lessons = new Map(
    db.lessons.filter((l) => l.group === groupId).map((l) => [l.id, l]),
  );

  // Проведённые занятия (есть отметки), новые сверху
  const byClass = new Map<string, AttendanceRecord[]>();
  for (const r of db.attendance) {
    if (!lessons.has(r.lessonId)) continue;
    const key = `${r.date}|${r.lessonId}`;
    byClass.set(key, [...(byClass.get(key) ?? []), r]);
  }
  const classes = [...byClass.keys()]
    .sort((a, b) => {
      const [da, la] = a.split("|");
      const [dbb, lb] = b.split("|");
      return (
        dbb.localeCompare(da) || lessons.get(lb)!.slot - lessons.get(la)!.slot
      );
    })
    .slice(0, 40);

  const [picked, setPicked] = useState<string | null>(null);
  const key = picked && byClass.has(picked) ? picked : classes[0];

  if (!key)
    return (
      <p className="rounded-xl border border-dashed border-blk-border px-4 py-8 text-center text-sm text-blk-muted">
        {tr("admin.group_journal.otmetok_poseschaemosti_poka_net")}
      </p>
    );

  const lesson = lessons.get(key.split("|")[1])!;
  const records = byClass.get(key)!;
  const names = new Map(db.students.map((s) => [s.id, s.name]));
  const rows = [...records].sort((a, b) =>
    (names.get(a.studentId) ?? "").localeCompare(
      names.get(b.studentId) ?? "",
      "ru",
    ),
  );
  const counts = Object.fromEntries(
    ATTENDANCE_STATUSES.map((s) => [
      s,
      records.filter((r) => attendanceStatus(r) === s).length,
    ]),
  ) as Record<AttendanceStatus, number>;

  const label = (k: string) => {
    const [d, id] = k.split("|");
    const l = lessons.get(id)!;
    return tr("admin.group_journal.para", { formatShortDate: formatShortDate(d), short: DAYS[l.day].short, value: l.slot + 1, subjectName: subjectName(db, l.subjectId) });
  };

  return (
    <div className="flex flex-col gap-3">
      <select
        aria-label={tr("admin.group_journal.zanyatie")}
        value={key}
        onChange={(e) => setPicked(e.target.value)}
        className={`${selectClass} w-full`}
      >
        {classes.map((k) => (
          <option key={k} value={k}>
            {label(k)}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-full border border-blk-border px-2.5 py-1 text-[#c9c9cf]">
          {valueLabel(lesson.type)} · {slots()[lesson.slot].start}–
          {slots()[lesson.slot].end}
        </span>
        {ATTENDANCE_STATUSES.filter((s) => counts[s] > 0).map((s) => (
          <span key={s} className={`rounded-full px-2.5 py-1 ${statusTone[s]}`}>
            {ATTENDANCE_STATUS_LABEL[s]}: {counts[s]}
          </span>
        ))}
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const status = attendanceStatus(r);
          return (
            <li
              key={r.studentId}
              className="flex items-center gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5"
            >
              <Avatar seed={r.studentId} name={names.get(r.studentId) ?? ""} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {names.get(r.studentId) ?? r.studentId}
                </div>
                <div className="flex items-center gap-1 text-xs text-blk-muted tabular-nums">
                  {r.method === "qr" && status !== "absent" && (
                    <QrCode className="size-3" />
                  )}
                  {formatClock(r.markedAt)}
                  {valueLabel(r.method === "qr"
                    ? status === "absent"
                      ? tr("admin.group_journal.ne_otmetilsya_po_qr")
                      : tr("admin.group_journal.po_qr")
                    : r.method === "manual"
                      ? tr("admin.group_journal.vruchnuyu")
                      : "")}
                  {r.score !== undefined && tr("admin.group_journal.ocenka", { score: r.score })}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${statusTone[status]}`}
              >
                {ATTENDANCE_STATUS_LABEL[status]}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
