import type { AttendanceStatus } from "@/lib/data";

/** Цвет статуса посещаемости — журнал, QR-экран, журнал группы у админа. */
export const statusTone: Record<AttendanceStatus, string> = {
  present: "bg-emerald-400/15 text-emerald-300",
  late: "bg-amber-400/15 text-amber-300",
  absent: "bg-[#ff5c6c]/15 text-[#ff8a94]",
  excused: "bg-[#26262c] text-[#c9c9cf]",
};
