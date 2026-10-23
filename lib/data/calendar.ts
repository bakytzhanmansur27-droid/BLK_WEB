import { institution, longBreakAfterIndex } from "./institution";

export const DAYS = [
  { short: "Пн", full: "Понедельник" },
  { short: "Вт", full: "Вторник" },
  { short: "Ср", full: "Среда" },
  { short: "Чт", full: "Четверг" },
  { short: "Пт", full: "Пятница" },
  { short: "Сб", full: "Суббота" },
];

/** Пары по расписанию звонков учреждения (настройки, по умолчанию 08:30–17:50). */
export const slots = () => institution().slots;

/** После какой пары большая перемена (индекс в slots()); -1 — нет. */
export const lunchAfterSlot = () => longBreakAfterIndex(institution().slots);

/**
 * Текущий семестр по дате: тот, в который попадает now, иначе последний
 * начавшийся, иначе первый. index — 1 или 2 (в учебном году).
 */
export function currentSemester(now = new Date()) {
  const today = isoDate(now);
  const list = institution().semesters;
  let i = 0;
  list.forEach((s, k) => {
    if (s.start <= today) i = k;
  });
  return { index: i + 1, ...list[i] };
}

/**
 * «1 семестр 2026» — номер семестра учебного года и год его начала по
 * настройкам учреждения. Без даты — можно в рендере.
 */
export function semesterLabel(index: number) {
  const list = institution().semesters;
  const s = list[index - 1] ?? list[0];
  return `${index} семестр ${s.start.slice(0, 4)}`;
}

/** Понедельник первой недели текущего семестра (YYYY-MM-DD) — от него считаются недели РК. */
export const semesterStart = (now?: Date) => currentSemester(now).start;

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
