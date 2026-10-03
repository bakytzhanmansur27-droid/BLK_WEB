import { SITE_URL } from "../supabase/env";
import type { AttendanceRecord, AttendanceStatus } from "./types";

/**
 * Посещаемость по QR — общие правила для приложения (localStorage) и базы
 * (supabase/migrations/20261007120000_qr_attendance.sql).
 */

/** Как часто меняется токен в QR. Принимается текущее и предыдущее окно. */
export const QR_ROTATE_SEC = 15;
/** Позже стольких минут от начала пары — «Опоздал». */
export const LATE_AFTER_MIN = 15;

export const ATTENDANCE_STATUSES = [
  "present",
  "late",
  "absent",
  "excused",
] as const satisfies readonly AttendanceStatus[];

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: "Присутствовал",
  late: "Опоздал",
  absent: "Отсутствовал",
  excused: "Уваж. причина",
};

/** Тексты ошибок отметки — те же, что raise exception в mark_attendance_qr. */
export const QR_ERRORS = {
  notStudent: "Отметиться по QR может только студент",
  notQr: "Это не QR посещаемости Blvck.App",
  badToken: "Неверный QR-код — отсканируйте код с экрана преподавателя",
  closed: "Отметка на эту пару уже закрыта",
  expired: "QR устарел — отсканируйте ещё раз",
  wrongGroup: "Это не ваша группа",
  inactive: "Ваша запись студента неактивна — обратитесь в деканат",
  /** Уже стоит «Отсутствовал»/«уваж.» от преподавателя */
  teacherMarked:
    "Преподаватель уже поставил отметку на этой паре — обратитесь к нему",
} as const;

/** Статус записи; у старых записей (только present) — из present. */
export function attendanceStatus(r: AttendanceRecord): AttendanceStatus {
  return r.status ?? (r.present ? "present" : "absent");
}

/** Присутствовал на паре (опоздавший — тоже). */
export const isPresentStatus = (s: AttendanceStatus) =>
  s === "present" || s === "late";

export function attendanceWindow(at = Date.now()) {
  return Math.floor(at / 1000 / QR_ROTATE_SEC);
}

/** Ссылка в QR: её открывает и обычная камера телефона. */
export function attendUrl(token: string) {
  return `${SITE_URL}/m/attend?t=${encodeURIComponent(token)}`;
}

/**
 * Токен из отсканированного текста: ссылка …/m/attend?t=… (с любого
 * адреса сайта) или сам токен. null — это не QR посещаемости.
 */
export function tokenFromScan(raw: string): string | null {
  const text = raw.trim();
  if (/^[0-9a-f-]{36}\.\d+\.[0-9a-f]+$/i.test(text)) return text;
  try {
    const url = new URL(text);
    if (!url.pathname.endsWith("/m/attend")) return null;
    return url.searchParams.get("t") || null;
  } catch {
    return null;
  }
}

/** Подпись токена — как public.attendance_sign() в базе. */
export async function signAttendance(
  secret: string,
  sessionId: string,
  window: number,
) {
  const data = new TextEncoder().encode(
    `${secret}:${sessionId}:${window}:${secret}`,
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

export type AttendanceSession = {
  id: string;
  lessonId: string;
  /** YYYY-MM-DD */
  date: string;
  startedAt: string;
};

export type AttendanceToken = {
  token: string;
  /** Когда токен сменится (ISO) */
  expiresAt: string;
};

/** Итог завершения отметки. */
export type AttendanceSummary = Record<AttendanceStatus, number> & {
  /** Сколько не отметившихся получили «Отсутствовал» */
  autoAbsent: number;
};

/** Ответ студенту после успешной отметки. */
export type QrMarkResult = {
  subject: string;
  group: string;
  slot: number;
  /** Начало пары, HH:MM */
  start: string;
  status: AttendanceStatus;
  markedAt: string;
  /** Студент уже был отмечен раньше — показываем ту же отметку */
  already: boolean;
};

/** Кука с одноразовым пропуском (claim_attendance_token), см. proxy. */
export const ATTEND_CLAIM_COOKIE = "blk_attend_claim";
