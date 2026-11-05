import { SITE_URL } from "../supabase/env";
import { almatyIso, almatyMinutes, slots, toMinutes } from "./calendar";
import type { AttendanceRecord, AttendanceStatus } from "./types";
import { tr, lazyMap } from "@/lib/i18n";

/**
 * Посещаемость по QR — общие правила для приложения (localStorage) и базы
 * (supabase/migrations/20261007120000_qr_attendance.sql,
 * 20261011120000_attendance_time_rules.sql — правила по времени,
 * 20261012120000_attendance_code.sql — запасной код).
 */

/** Как часто меняется токен в QR. Принимается текущее и предыдущее окно. */
export const QR_ROTATE_SEC = 5;
/** Позже стольких минут от начала пары — «Опоздал». */
export const LATE_AFTER_MIN = 15;
/** За сколько минут до начала пары можно открыть отметку по QR. */
export const QR_OPEN_BEFORE_MIN = 10;

/**
 * Можно ли сейчас открыть отметку по QR на пару (время — Алматы):
 * before — раньше чем за 10 минут до начала, after — пара закончилась.
 * День пары проверяется отдельно. now — момент или минуты от полуночи по Алматы.
 */
export type QrWindow = "before" | "open" | "after";

export function qrWindow(slot: number, now: Date | number): QrWindow {
  const min = typeof now === "number" ? now : almatyMinutes(now);
  if (min < toMinutes(slots()[slot].start) - QR_OPEN_BEFORE_MIN)
    return "before";
  if (min >= toMinutes(slots()[slot].end)) return "after";
  return "open";
}

/**
 * Видимая подпись у неактивной кнопки «Отметить посещаемость».
 * otherDay — пара не сегодня (dayLabel — «завтра», «в пятницу»…).
 */
export function qrButtonHint(
  slot: number,
  state: Exclude<QrWindow, "open"> | "otherDay",
  dayLabel = tr("errors.attendance.v_den_pary"),
) {
  const { start, end } = slots()[slot];
  if (state === "after") return tr("errors.attendance.para_uzhe_zakonchilas");
  if (state === "before") {
    const from = toMinutes(start) - QR_OPEN_BEFORE_MIN;
    const pad = (n: number) => String(n).padStart(2, "0");
    return tr("errors.attendance.para_esche_ne_nachalas_dostupno", { pad: pad(Math.floor(from / 60)), pad2: pad(from % 60), end });
  }
  return tr("errors.attendance.dostupno_vo_vremya_pary", { dayLabel, start, end });
}

/** Подробная подсказка (title) — те же тексты, что у open_attendance_session. */
export const QR_OPEN_ERRORS = {
  before: `Пара ещё не началась — отметку по QR можно открыть за ${QR_OPEN_BEFORE_MIN} минут до начала`,
  after: "Пара уже закончилась — отметка по QR недоступна",
} as const satisfies Record<Exclude<QrWindow, "open">, string>;

/** Конец пары в день date (YYYY-MM-DD) — момент автозакрытия сессии. */
export function lessonEndsAt(date: string, slot: number) {
  return new Date(almatyIso(date, slots()[slot].end));
}

export const ATTENDANCE_STATUSES = [
  "present",
  "late",
  "absent",
  "excused",
] as const satisfies readonly AttendanceStatus[];

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = lazyMap(() => ({
  present: tr("errors.attendance.prisutstvoval"),
  late: tr("errors.attendance.opozdal"),
  absent: tr("errors.attendance.otsutstvoval"),
  excused: tr("errors.attendance.uvazh_prichina"),
}));

/** Тексты ошибок отметки — те же, что raise exception в mark_attendance_qr. */
export const QR_ERRORS = {
  notStudent: "Отметиться по QR может только студент",
  notQr: "Это не QR посещаемости Blvck.App",
  badToken: "Неверный QR-код — отсканируйте код с экрана преподавателя",
  closed: "Отметка на эту пару уже закрыта",
  ended: "Пара уже закончилась — обратитесь к преподавателю",
  expired: "QR устарел — отсканируйте ещё раз",
  wrongGroup: "Это не ваша группа",
  inactive: "Ваша запись студента неактивна — обратитесь в деканат",
  /** Уже стоит «Отсутствовал»/«уваж.» от преподавателя */
  teacherMarked:
    "Преподаватель уже поставил отметку на этой паре — обратитесь к нему",
} as const;

/** Ошибки ввода кода — те же тексты, что в mark_attendance_code. */
export const QR_CODE_ERRORS = {
  format: "Код — 6 цифр под QR на экране преподавателя",
  wrong: "Неверный код — проверьте цифры на экране преподавателя",
  stale: "Код устарел — введите новый с экрана преподавателя",
  tooMany:
    "Слишком много неверных кодов — подождите 10 минут или отсканируйте QR",
  noSession:
    "Сейчас у вашей группы нет открытой отметки — если пара закончилась, обратитесь к преподавателю",
} as const;

/** Не больше QR_CODE_MAX_ATTEMPTS неверных кодов за 10 минут на студента. */
export const QR_CODE_MAX_ATTEMPTS = 10;
export const QR_CODE_ATTEMPTS_WINDOW_MS = 10 * 60_000;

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

/**
 * Запасной 6-значный код того же окна — как public.attendance_code():
 * первые 28 бит sha256 по модулю 10^6.
 */
export async function attendanceCode(
  secret: string,
  sessionId: string,
  window: number,
) {
  const data = new TextEncoder().encode(
    `${secret}:code:${sessionId}:${window}`,
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const bits =
    ((hash[0] << 20) | (hash[1] << 12) | (hash[2] << 4) | (hash[3] >> 4)) >>> 0;
  return String(bits % 1_000_000).padStart(6, "0");
}

/** Введённый код без пробелов; null — не 6 цифр. */
export function normalizeAttendanceCode(raw: string) {
  const code = raw.replace(/\s/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

export type AttendanceSession = {
  id: string;
  lessonId: string;
  /** YYYY-MM-DD */
  date: string;
  startedAt: string;
  /** Конец пары (ISO): в этот момент сессия закроется сама */
  endsAt: string;
};

export type AttendanceToken = {
  token: string;
  /** Запасной код для ручного ввода (6 цифр), меняется вместе с токеном */
  code: string;
  /** Когда токен сменится (ISO) */
  expiresAt: string;
};

/** Итог завершения отметки. */
export type AttendanceSummary = Record<AttendanceStatus, number> & {
  /** Сколько не отметившихся получили «Отсутствовал» */
  autoAbsent: number;
  /** Сессию закрыло автоматически по окончании пары */
  autoClosed: boolean;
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
