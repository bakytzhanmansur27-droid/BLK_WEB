/**
 * Экзамены, зачёты и ИГА: типы, очистка и проверки ввода, разбор вставки
 * строк, группировка по дате и обратный отсчёт. Чистые функции — общие для
 * браузера, демо и тестов (scripts/exams.test.ts). Таблица — exams
 * (миграция 20261128120000_exams); тексты и пределы — те же, что у check и
 * триггера exams_clean.
 */
import { almatyIso, formatLongDate } from "@/lib/data/calendar";
import { pluralForm, tr } from "@/lib/i18n";

export const EXAM_KINDS = ["exam", "credit", "iga"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

export const EXAM_FORMATS = [
  "computer_test",
  "oral",
  "written",
  "practice",
  "other",
] as const;
export type ExamFormat = (typeof EXAM_FORMATS)[number];

export type Exam = {
  id: string;
  group: string;
  subject: string;
  /** Модуль подготовки (его тесты); null — без привязки */
  moduleId: string | null;
  kind: ExamKind;
  format: ExamFormat;
  /** YYYY-MM-DD (Алматы) */
  date: string;
  /** HH:MM */
  startsAt: string;
  endsAt: string;
  building: string;
  room: string;
  roomType: string;
  /** Преподаватель из системы; null — только ФИО (teacherName) */
  teacherId: string | null;
  teacherName: string;
  note: string;
};

export type ExamInput = Omit<Exam, "id">;

/** Пределы — как check в базе. */
export const EXAM_LIMITS = {
  subject: 200,
  building: 100,
  room: 60,
  roomType: 100,
  teacherName: 200,
  note: 500,
} as const;

/**
 * Текст без «*» (вставка из мессенджеров: «**Философия**»), без управляющих
 * символов, с одним пробелом между словами — как exam_clean_text() в базе.
 */
export function cleanExamText(text: string): string {
  return (
    text
      .replace(/\*/g, "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Все текстовые поля — через cleanExamText (примечание — только без «*»). */
export function cleanExamInput(input: ExamInput): ExamInput {
  return {
    ...input,
    group: input.group.trim(),
    subject: cleanExamText(input.subject),
    building: cleanExamText(input.building),
    room: cleanExamText(input.room),
    roomType: cleanExamText(input.roomType),
    teacherName: cleanExamText(input.teacherName),
    note: input.note.replace(/\*/g, "").trim(),
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isIsoDate = (s: string) => {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
export const isTime = (s: string) => TIME_RE.test(s);

export type ExamErrors = Partial<Record<keyof ExamInput, string>>;

/** Ошибки ввода по полям (после cleanExamInput). Пусто — можно сохранять. */
export function examErrors(input: ExamInput): ExamErrors {
  const e: ExamErrors = {};
  if (!input.group) e.group = tr("common.exams.err_group");
  if (!input.subject) e.subject = tr("common.exams.err_subject");
  else if (input.subject.length > EXAM_LIMITS.subject)
    e.subject = tr("common.exams.err_too_long", { max: EXAM_LIMITS.subject });
  if (!input.date) e.date = tr("common.exams.err_date");
  else if (!isIsoDate(input.date)) e.date = tr("common.exams.err_date_format");
  if (!isTime(input.startsAt)) e.startsAt = tr("common.exams.err_time");
  if (!isTime(input.endsAt)) e.endsAt = tr("common.exams.err_time");
  else if (isTime(input.startsAt) && input.endsAt <= input.startsAt)
    e.endsAt = tr("common.exams.err_end_before_start");
  for (const key of [
    "building",
    "room",
    "roomType",
    "teacherName",
    "note",
  ] as const)
    if (input[key].length > EXAM_LIMITS[key])
      e[key] = tr("common.exams.err_too_long", { max: EXAM_LIMITS[key] });
  if (!EXAM_KINDS.includes(input.kind)) e.kind = tr("common.exams.err_kind");
  if (!EXAM_FORMATS.includes(input.format))
    e.format = tr("common.exams.err_format");
  return e;
}

const subjectKey = (s: string) =>
  cleanExamText(s).toLowerCase().replace(/ё/g, "е");

/**
 * Дубль: та же группа, дисциплина и дата. Не запрет — предупреждение в
 * форме (бывает экзамен в два потока).
 */
export function findDuplicate(
  exams: Exam[],
  input: Pick<ExamInput, "group" | "subject" | "date">,
  exceptId?: string,
): Exam | null {
  const key = subjectKey(input.subject);
  return (
    exams.find(
      (e) =>
        e.id !== exceptId &&
        e.group === input.group &&
        e.date === input.date &&
        subjectKey(e.subject) === key,
    ) ?? null
  );
}

export const emptyExamInput = (group = ""): ExamInput => ({
  group,
  subject: "",
  moduleId: null,
  kind: "exam",
  format: "computer_test",
  date: "",
  startsAt: "09:00",
  endsAt: "11:00",
  building: "",
  room: "",
  roomType: "",
  teacherId: null,
  teacherName: "",
  note: "",
});

// ─── Вставка строк ──────────────────────────────────────────────────────────

/** Форма по слову из вставки: «тест», «устно», «письменно», «практика». */
export function parseFormat(text: string): ExamFormat | null {
  const t = text.toLowerCase().replace(/ё/g, "е").trim();
  if (!t) return "other";
  if (/тест|компьют|test|computer|тестілеу/.test(t)) return "computer_test";
  if (/устн|ауызша|oral/.test(t)) return "oral";
  if (/письм|жазбаша|written/.test(t)) return "written";
  if (/практ|practice|practical/.test(t)) return "practice";
  if (/друг|другое|басқа|other/.test(t)) return "other";
  return null;
}

/** «14.12.2026», «14.12», «2026-12-14» → YYYY-MM-DD; год по умолчанию — year. */
export function parseDate(text: string, year: number): string | null {
  const t = text.trim();
  if (DATE_RE.test(t)) return isIsoDate(t) ? t : null;
  const m = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?$/.exec(t);
  if (!m) return null;
  const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : year;
  const iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

const pad = (t: string) => {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(t.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
};

/** «09:00-11:00», «9.00 – 11.00», «09:00» (конец — через 2 часа). */
export function parseTimeRange(
  text: string,
): { startsAt: string; endsAt: string } | null {
  const parts = text.split(/\s*[-–—]\s*/).filter(Boolean);
  const start = parts[0] ? pad(parts[0]) : null;
  if (!start || !isTime(start)) return null;
  let end = parts[1] ? pad(parts[1]) : null;
  if (!parts[1]) {
    const [h, min] = start.split(":").map(Number);
    end = h + 2 < 24 ? `${String(h + 2).padStart(2, "0")}:${String(min).padStart(2, "0")}` : null;
  }
  if (!end || !isTime(end)) return null;
  return { startsAt: start, endsAt: end };
}

/** «2.4-305 (Компьютерный класс)» → аудитория и тип; «корпус 2, 305» — как есть. */
export function parseRoom(text: string): { room: string; roomType: string } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(text.trim());
  return m
    ? { room: cleanExamText(m[1]), roomType: cleanExamText(m[2]) }
    : { room: cleanExamText(text), roomType: "" };
}

export type ParsedExamLine = {
  /** Номер строки во вставке, с 1 */
  line: number;
  source: string;
  input: ExamInput | null;
  errors: string[];
};

/**
 * Массовое добавление: строка — «дата; время; дисциплина; аудитория; форма»
 * (разделитель — «;», табуляция или «|»; аудитория и форма необязательны).
 * Группа — одна на всю вставку. Пустые строки пропускаются.
 */
export function parseExamLines(
  text: string,
  base: Pick<ExamInput, "group" | "kind">,
  year: number,
): ParsedExamLine[] {
  const out: ParsedExamLine[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const source = raw.trim();
    if (!source) return;
    const cells = source.split(/\s*[;\t|]\s*/).map((c) => c.trim());
    const errors: string[] = [];
    const [dateText = "", timeText = "", subjectText = "", roomText = "", formatText = ""] =
      cells;
    const date = parseDate(dateText, year);
    if (!date) errors.push(tr("common.exams.bulk_err_date", { value: dateText }));
    const time = parseTimeRange(timeText);
    if (!time) errors.push(tr("common.exams.bulk_err_time", { value: timeText }));
    const format = parseFormat(formatText);
    if (!format)
      errors.push(tr("common.exams.bulk_err_format", { value: formatText }));
    const { room, roomType } = parseRoom(roomText);
    const input: ExamInput = cleanExamInput({
      ...emptyExamInput(base.group),
      kind: base.kind,
      subject: subjectText,
      date: date ?? "",
      startsAt: time?.startsAt ?? "",
      endsAt: time?.endsAt ?? "",
      room,
      roomType,
      format: format ?? "other",
    });
    if (!input.subject) errors.push(tr("common.exams.err_subject"));
    if (time && time.endsAt <= time.startsAt)
      errors.push(tr("common.exams.err_end_before_start"));
    if (!errors.length) {
      const more = examErrors(input);
      delete more.date;
      delete more.startsAt;
      delete more.endsAt;
      delete more.subject;
      errors.push(...Object.values(more).filter((x): x is string => !!x));
    }
    out.push({
      line: i + 1,
      source,
      input: errors.length ? null : input,
      errors,
    });
  });
  return out;
}

// ─── Время и отсчёт ─────────────────────────────────────────────────────────

/** Сегодня и минуты от полуночи по Алматы (UTC+5). */
export function almatyNow(now: Date): { date: string; minutes: number } {
  const shifted = new Date(now.getTime() + 5 * 3600_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Дней от сегодня до даты (по календарю Алматы); отрицательное — прошло. */
export function daysUntil(date: string, now: Date): number {
  const today = almatyNow(now).date;
  return Math.round(
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86_400_000,
  );
}

export type Countdown =
  | { kind: "past" }
  | { kind: "now" }
  | { kind: "today"; time: string }
  | { kind: "tomorrow"; time: string }
  | { kind: "days"; days: number };

/** Сколько до экзамена: идёт, сегодня в …, завтра, через N дней, прошёл. */
export function examCountdown(exam: Pick<Exam, "date" | "startsAt" | "endsAt">, now: Date): Countdown {
  const { minutes } = almatyNow(now);
  const days = daysUntil(exam.date, now);
  if (days < 0) return { kind: "past" };
  if (days === 0) {
    if (minutes >= toMinutes(exam.endsAt)) return { kind: "past" };
    if (minutes >= toMinutes(exam.startsAt)) return { kind: "now" };
    return { kind: "today", time: exam.startsAt };
  }
  if (days === 1) return { kind: "tomorrow", time: exam.startsAt };
  return { kind: "days", days };
}

export const isPastExam = (exam: Exam, now: Date) =>
  examCountdown(exam, now).kind === "past";

/** Текст чипа отсчёта: «через 12 дней», «завтра в 09:00», «сегодня 14:15». */
export function countdownText(c: Countdown): string {
  switch (c.kind) {
    case "past":
      return tr("common.exams.cd_past");
    case "now":
      return tr("common.exams.cd_now");
    case "today":
      return tr("common.exams.cd_today", { time: c.time });
    case "tomorrow":
      return tr("common.exams.cd_tomorrow", { time: c.time });
    case "days":
      return pluralForm(
        c.days,
        tr("common.exams.cd_days_one", { n: c.days }),
        tr("common.exams.cd_days_few", { n: c.days }),
        tr("common.exams.cd_days_many", { n: c.days }),
      );
  }
}

/** «Понедельник, 14 декабря» на языке интерфейса (с заглавной). */
export function examDayTitle(date: string): string {
  const text = formatLongDate(almatyIso(date, "12:00"));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const sortExams = (list: Exam[]) =>
  [...list].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.startsAt.localeCompare(b.startsAt) ||
      a.subject.localeCompare(b.subject),
  );

/** Группы по дате в порядке дат. */
export function groupByDate(list: Exam[]): { date: string; exams: Exam[] }[] {
  const out: { date: string; exams: Exam[] }[] = [];
  for (const exam of sortExams(list)) {
    const last = out[out.length - 1];
    if (last?.date === exam.date) last.exams.push(exam);
    else out.push({ date: exam.date, exams: [exam] });
  }
  return out;
}

export type ExamPeriod = "all" | "week" | "14d" | "month";
export const EXAM_PERIODS: ExamPeriod[] = ["all", "week", "14d", "month"];

/** Подходит ли экзамен периоду фильтра (прошедшие — в любом периоде). */
export function inPeriod(exam: Exam, period: ExamPeriod, now: Date): boolean {
  if (period === "all") return true;
  const days = daysUntil(exam.date, now);
  if (days < 0) return true;
  if (period === "14d") return days <= 14;
  if (period === "month") return days <= 31;
  // Эта неделя: до воскресенья включительно
  const weekday = (new Date(`${almatyNow(now).date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return days <= 6 - weekday;
}

/** Метка вида и формы (для экрана и Blink). */
export const kindLabel = (kind: ExamKind) => tr(`common.exams.kind_${kind}`);
export const formatLabel = (format: ExamFormat) =>
  tr(`common.exams.format_${format}`);

/** «Корпус 2 · ауд. 2.4-305 · Компьютерный класс» — пустые части не выводятся. */
export function placeLine(exam: Pick<Exam, "building" | "room" | "roomType">) {
  return [
    exam.building,
    exam.room ? tr("common.exams.room", { room: exam.room }) : "",
    exam.roomType,
  ]
    .filter(Boolean)
    .join(" · ");
}
