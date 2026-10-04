export const DAYS = [
  { short: "Пн", full: "Понедельник" },
  { short: "Вт", full: "Вторник" },
  { short: "Ср", full: "Среда" },
  { short: "Чт", full: "Четверг" },
  { short: "Пт", full: "Пятница" },
  { short: "Сб", full: "Суббота" },
];

export const SLOTS = [
  { start: "08:30", end: "09:50" },
  { start: "10:00", end: "11:20" },
  { start: "11:30", end: "12:50" },
  { start: "13:30", end: "14:50" },
  { start: "15:00", end: "16:20" },
  { start: "16:30", end: "17:50" },
];

/** Большой перерыв идёт после этой пары (индекс в SLOTS). */
export const LUNCH_AFTER_SLOT = 2;

/** Понедельник первой учебной недели — от него считаются даты занятий в демо-журнале. */
export const SEMESTER_START = "2026-08-31";

export function toMinutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** 0 = Пн … 5 = Сб, -1 = Вс. */
export function weekdayIndex(date: Date) {
  const d = date.getDay();
  return d === 0 ? -1 : d - 1;
}

/** Локальная дата в формате YYYY-MM-DD (без сдвига в UTC). */
export function isoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Дата события (ISO со временем) по Алматы: YYYY-MM-DD. */
export function almatyDate(iso: string) {
  return iso.length === 10
    ? iso
    : new Date(iso).toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(date.getDate() + days);
  return next;
}

export function parseIsoDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatRoom(room: string) {
  return /^\d/.test(room) ? `ауд. ${room}` : room;
}

/** «1 пара», «2 пары», «5 пар». */
export function pairsLabel(n: number) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} пара`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} пары`;
  return `${n} пар`;
}

/** Часовой пояс вуза: им форматируем время (как триггеры БД) — сервер и браузер совпадают. */
export const APP_TIME_ZONE = "Asia/Almaty";

/** Дата и время по Алматы (UTC+5, без перехода на летнее) → ISO. */
export const almatyIso = (date: string, time: string) =>
  `${date}T${time}:00+05:00`;

/** Минуты от полуночи по Алматы (UTC+5, как almatyIso). */
export function almatyMinutes(date: Date) {
  return (date.getUTCHours() * 60 + date.getUTCMinutes() + 5 * 60) % (24 * 60);
}

/** «12:45» по времени вуза. */
export function formatClock(iso: string) {
  return new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

/** «27 сент.» по времени вуза. */
export function formatShortDate(iso: string) {
  return new Date(iso).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: APP_TIME_ZONE,
  });
}

/** Сколько календарных дней (по времени вуза) прошло от iso до now. */
export function daysAgo(iso: string, now: Date) {
  const key = (d: Date) =>
    Date.parse(d.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE }));
  return Math.round((key(now) - key(new Date(iso))) / 86_400_000);
}

/** Компаратор «новые сверху» по ISO-времени (строки с разными поясами сравнивать нельзя). */
export const byNewest =
  <T>(at: (x: T) => string) =>
  (a: T, b: T) =>
    Date.parse(at(b)) - Date.parse(at(a));
