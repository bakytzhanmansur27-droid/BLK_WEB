import {
  daysAgo,
  enrolledStudents,
  formatClock,
  formatShortDate,
  workingTeachers,
  type Database,
} from "@/lib/data";
import type { Recipient } from "@/lib/data";
import { tr, lazyList } from "@/lib/i18n";

export {
  NOTIFICATION_TYPES,
  type DeliveryStatus,
  type Notification,
  type NotificationType,
  type Recipient,
} from "@/lib/data";

export const RECIPIENT_OPTIONS: { value: Recipient; label: string }[] = lazyList(() => ([
  { value: "students", label: tr("common.admin_data.vse_studenty") },
  { value: "teachers", label: tr("common.titles.prepodavateli") },
  { value: "everyone", label: tr("common.admin_data.vse_studenty_i_prepodavateli") },
]));

export function recipientLabel(recipient: Recipient) {
  if (recipient.startsWith("group:")) return tr("common.admin_data.gruppa", { slice: recipient.slice(6) });
  return (
    RECIPIENT_OPTIONS.find((o) => o.value === recipient)?.label ?? recipient
  );
}

/** Сколько человек получат рассылку — считается по базе (без отчисленных и неактивных). */
export function recipientCount(db: Database, recipient: Recipient) {
  if (recipient === "students") return enrolledStudents(db).length;
  if (recipient === "teachers") return workingTeachers(db).length;
  if (recipient === "everyone")
    return enrolledStudents(db).length + workingTeachers(db).length;
  const group = recipient.slice(6);
  return enrolledStudents(db).filter((s) => s.group === group).length;
}

/** «Сегодня, 12:45» / «Вчера, 09:30» / «27 сент., 16:40». now = null на сервере. */
export function formatSentAt(iso: string, now: Date | null) {
  const time = formatClock(iso);
  const ago = now ? daysAgo(iso, now) : null;
  if (ago === 0) return tr("common.admin_data.segodnya", { time });
  if (ago === 1) return tr("common.admin_data.vchera", { time });
  return `${formatShortDate(iso)}, ${time}`;
}
