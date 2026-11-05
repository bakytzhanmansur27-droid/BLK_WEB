import { institution, longBreakAfterIndex } from "./institution";
import { tr, lazyList, intlLocale, pluralForm, locale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

export const DAYS = lazyList(() => ([
  { short: valueLabel("Пн"), full: tr("errors.calendar.ponedelnik") },
  { short: tr("errors.calendar.vt"), full: tr("errors.calendar.vtornik") },
  { short: tr("errors.calendar.sr"), full: tr("errors.calendar.sreda") },
  { short: tr("errors.calendar.cht"), full: tr("errors.calendar.chetverg") },
  { short: tr("errors.calendar.pt"), full: tr("errors.calendar.pyatnica") },
  { short: tr("errors.calendar.sb"), full: tr("errors.calendar.subbota") },
]));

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
 * Семестр ведомости (grades.academic_year + grades.semester): учебный год —
 * год начала его 1-го семестра, semester — 1 или 2.
 */
export type Term = { year: number; semester: number };

/** Учебный год настроек учреждения — год начала 1-го семестра. */
export const academicYear = () =>
  Number(institution().semesters[0].start.slice(0, 4));

/**
 * Текущий семестр учреждения — как public.current_term() в базе: учебный
 * год из настроек, семестр — по дате (currentSemester()).
 */
export function activeTerm(now = new Date()): Term {
  return { year: academicYear(), semester: currentSemester(now).index };
}

/** Предыдущий семестр: 2-й → 1-й того же года, 1-й → 2-й прошлого. */
export function previousTerm(t: Term): Term {
  return t.semester === 2
    ? { year: t.year, semester: 1 }
    : { year: t.year - 1, semester: 2 };
}

export const sameTerm = (a: Term, b: Term) =>
  a.year === b.year && a.semester === b.semester;

/** Ключ семестра для списков и select: «2026-1». */
export const termKey = (t: Term) => `${t.year}-${t.semester}`;

/** Новее — раньше. */
export const compareTerms = (a: Term, b: Term) =>
  b.year - a.year || b.semester - a.semester;

/**
 * Даты семестра (YYYY-MM-DD) по настройкам учреждения: from — начало,
 * to — последний день до начала следующего (у 2-го — null, без конца).
 * Только для учебного года настроек; другой год — null (дат нет).
 */
export function termRange(t: Term): { from: string; to: string | null } | null {
  if (t.year !== academicYear()) return null;
  const [s1, s2] = institution().semesters;
  if (t.semester === 1)
    return { from: s1.start, to: isoDate(addDays(parseIsoDate(s2.start), -1)) };
  return t.semester === 2 ? { from: s2.start, to: null } : null;
}

/** Дата внутри семестра (диапазон termRange; нет диапазона — false). */
export function inTerm(date: string, t: Term) {
  const r = termRange(t);
  return !!r && date >= r.from && (r.to === null || date <= r.to);
}

/**
 * Сколько дней после начала нового семестра преподаватель ещё меняет
 * ведомость прошлого (экзамены сессии) — = public.grade_grace_days().
 */
export const GRADE_GRACE_DAYS = 30;

/**
 * Семестры, в которые преподаватель может писать ведомость (как
 * public.grade_term_open()): текущий и, первые GRADE_GRACE_DAYS дней
 * текущего, — прошлый. Админ — любой (в базе).
 */
export function editableTerms(now = new Date()): Term[] {
  const term = activeTerm(now);
  const started = parseIsoDate(currentSemester(now).start);
  return isoDate(now) < isoDate(addDays(started, GRADE_GRACE_DAYS))
    ? [term, previousTerm(term)]
    : [term];
}

/**
 * «1 семестр 2026» — номер семестра и год его начала: по датам настроек
 * учреждения, у другого учебного года — осень года / весна следующего.
 */
export function semesterLabel(t: Term) {
  const range = termRange(t);
  const year = range
    ? range.from.slice(0, 4)
    : t.year + (t.semester === 2 ? 1 : 0);
  return tr("errors.calendar.semestr", { semester: t.semester, year });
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
  return /^\d/.test(room) ? tr("errors.calendar.aud", { room }) : room;
}

/** «1 пара», «2 пары», «5 пар». */
export function pairsLabel(n: number) {
  return pluralForm(
    n,
    tr("errors.calendar.para", { n }),
    tr("errors.calendar.pary", { n }),
    tr("errors.calendar.par", { n }),
  );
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

const KK_MONTHS = [
  "қаң.",
  "ақп.",
  "нау.",
  "сәу.",
  "мам.",
  "мау.",
  "шіл.",
  "там.",
  "қыр.",
  "қаз.",
  "қар.",
  "жел.",
];

const KK_MONTHS_LONG = [
  "қаңтар",
  "ақпан",
  "наурыз",
  "сәуір",
  "мамыр",
  "маусым",
  "шілде",
  "тамыз",
  "қыркүйек",
  "қазан",
  "қараша",
  "желтоқсан",
];

/** getUTCDay(): 0 — воскресенье. */
const KK_WEEKDAYS = [
  "жексенбі",
  "дүйсенбі",
  "сейсенбі",
  "сәрсенбі",
  "бейсенбі",
  "жұма",
  "сенбі",
];

/*
 * Даты на экране и в выгрузках — только форматтеры этого файла. Node знает
 * kk-KZ, а браузеры нет («M11 5, Thu»), поэтому Intl с этой локалью не
 * вызывается: названия для kk — таблицы выше, числа — как у ru-RU. Проверка —
 * scripts/dates.test.ts. iso — время или дата без времени (2026-10-05).
 */

/** Поля даты по времени вуза (UTC+5, как almatyMinutes). */
function almatyFields(iso: string) {
  const at = new Date(new Date(iso).getTime() + 5 * 3_600_000);
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth(),
    day: at.getUTCDate(),
    weekday: at.getUTCDay(),
  };
}

const numericLocale = () => (locale() === "kk" ? "ru-RU" : intlLocale());

/** «12:45» по времени вуза. */
export function formatClock(iso: string) {
  // ЧЧ:ММ одинаково на всех языках; kk-KZ у Node и браузеров расходится
  return new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

/** «27 сент.» по времени вуза. */
export function formatShortDate(iso: string) {
  if (locale() === "kk") {
    const { day, month } = almatyFields(iso);
    return `${day} ${KK_MONTHS[month]}`;
  }
  return new Date(iso).toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "short",
    timeZone: APP_TIME_ZONE,
  });
}

/** «5 нояб. 2026 г.» по времени вуза. */
export function formatShortDateYear(iso: string) {
  if (locale() === "kk") {
    const { day, month, year } = almatyFields(iso);
    return `${day} ${KK_MONTHS[month]} ${year}`;
  }
  return new Date(iso).toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

/** «05.11» по времени вуза. */
export function formatDayMonth(iso: string) {
  return new Date(iso).toLocaleDateString(numericLocale(), {
    day: "2-digit",
    month: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

/** «05.11.2026» по времени вуза. */
export function formatNumericDate(iso: string) {
  return new Date(iso).toLocaleDateString(numericLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

/** «05.11.2026, 14:35» по времени вуза. */
export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(numericLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

/** «четверг, 5 ноября» по времени вуза. */
export function formatLongDate(iso: string) {
  if (locale() === "kk") {
    const { day, month, weekday } = almatyFields(iso);
    return `${day} ${KK_MONTHS_LONG[month]}, ${KK_WEEKDAYS[weekday]}`;
  }
  return new Date(iso).toLocaleDateString(intlLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: APP_TIME_ZONE,
  });
}

/** «ноябрь» по времени вуза. */
export function formatMonthName(iso: string) {
  if (locale() === "kk") return KK_MONTHS_LONG[almatyFields(iso).month];
  return new Date(iso).toLocaleDateString(intlLocale(), {
    month: "long",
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
