/**
 * Оплата обучения: план на учебный год, график, чеки — расчёт и проверки
 * (без запросов; запросы — payments-api.ts).
 *
 * Деньги — тенге с копейками (numeric(12,2) в базе); считаем в тиынах
 * (целых), чтобы 0,1 + 0,2 не давало хвостов. Правила и тексты — как в
 * миграции 20261112120000_tuition_payments (tuition_schedule_error(),
 * payments_submit, payments_guard).
 */
import { APP_TIME_ZONE } from "./calendar";
import { tr, lazyMap, pluralForm } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

// ─── Лимиты (= функции базы) ────────────────────────────────────────────────

/** Чеков на проверке у студента одновременно (payment_pending_max()). */
export const PAYMENT_PENDING_MAX = 5;
/** Чеков за сутки (payment_daily_max()); файлов в час — столько же. */
export const PAYMENT_DAILY_MAX = 10;
/** Предел файла чека, МБ (= file_size_limit бакета payment-receipts). */
export const RECEIPT_MAX_MB = 5;
export const RECEIPT_MAX_BYTES = RECEIPT_MAX_MB * 1024 * 1024;
/** Ссылка на файл чека живёт столько секунд. */
export const RECEIPT_URL_TTL_SEC = 60;
export const MONEY_MAX = 100_000_000;
export const SCHEDULE_MAX = 24;
export const PLAN_COMMENT_MAX = 500;
export const REASON_MIN = 3;
export const REASON_MAX = 500;
/** За сколько дней до платежа напоминать (notify_payment_reminders()). */
export const DUE_SOON_DAYS = 3;
/** Реквизиты для оплаты учреждения — не длиннее (check в базе). */
export const PAYMENT_DETAILS_MAX = 1000;

// ─── Типы ───────────────────────────────────────────────────────────────────

export type PaymentStatus = "pending" | "confirmed" | "rejected" | "annulled";

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = lazyMap(() => ({
  pending: "На проверке",
  confirmed: tr("errors.payments.podtverzhden"),
  rejected: tr("errors.payments.otklonen"),
  annulled: tr("errors.payments.annulirovan"),
}));

export type ScheduleItem = { id?: string; dueDate: string; amount: number };

export type TuitionPlan = {
  id: string;
  studentId: string;
  /** Учебный год — год начала 1-го семестра (academicYear()) */
  academicYear: number;
  total: number;
  discount: number;
  comment: string;
  updatedAt: string | null;
  /** По дате */
  schedule: ScheduleItem[];
};

export type PaymentRecord = {
  id: string;
  studentId: string;
  planId: string;
  /** Заявленная студентом сумма */
  amount: number;
  /** YYYY-MM-DD */
  paidOn: string;
  fileName: string;
  sizeBytes: number;
  mimeType: ReceiptType;
  storagePath: string;
  status: PaymentStatus;
  /** Подтверждённая админом сумма (может отличаться от заявленной) */
  confirmedAmount: number | null;
  rejectReason: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  annulReason: string | null;
  annulledAt: string | null;
  createdAt: string;
};

// ─── Деньги ─────────────────────────────────────────────────────────────────

const tiyn = (x: number) => Math.round(x * 100);
const tenge = (t: number) => t / 100;

/** «150 000 ₸», «150 000,50 ₸» — как money_text() в базе. */
export function moneyText(value: number) {
  const t = Math.abs(tiyn(value));
  const whole = String(Math.floor(t / 100)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    " ",
  );
  const cents = t % 100;
  return `${value < 0 ? "−" : ""}${whole}${cents ? `,${String(cents).padStart(2, "0")}` : ""} ₸`;
}

/** Сумма для поля ввода: «150 000», «150 000,50» (без знака ₸). */
export const moneyInputText = (value: number) =>
  moneyText(value).replace(/ ₸$/, "");

/**
 * «150 000», «150000,50», «150 000.5 ₸», «150 000 тг» → 150000.5; пусто —
 * null, не число или больше двух знаков после запятой — NaN.
 */
export function parseMoney(raw: string | number | null | undefined) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  const s = String(raw ?? "")
    .replace(/[\s  ]/g, "")
    .replace(/(₸|тг\.?|тенге|kzt)$/i, "")
    .replace(",", ".");
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Number(s);
}

/** Больше 0, не больше MONEY_MAX, не больше двух знаков после запятой. */
const isMoney = (x: number) =>
  Number.isFinite(x) &&
  x > 0 &&
  x <= MONEY_MAX &&
  Math.abs(x * 100 - tiyn(x)) < 1e-6;

/** Сегодня по Алматы, YYYY-MM-DD. */
export const almatyToday = (now = new Date()) =>
  now.toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });

/** «01.09.2026» */
export const dayText = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const validIso = (iso: string) => {
  if (!ISO_DATE.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/**
 * Дата из файла: «01.09.2026», «1.9.2026», «2026-09-01» или число Excel
 * (дни от 30.12.1899). Пусто — null, не дата — NaN-строка "".
 */
export function parsePaymentDate(raw: string): string | null | "" {
  const s = raw.trim();
  if (!s) return null;
  let iso = "";
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (dmy)
    iso = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  else if (ISO_DATE.test(s)) iso = s;
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5);
    iso = d.toISOString().slice(0, 10);
  }
  return validIso(iso) ? iso : "";
}

// ─── План и график ──────────────────────────────────────────────────────────

export type TuitionPlanInput = {
  total: number;
  discount: number;
  comment?: string;
  schedule: ScheduleItem[];
};

/** Ошибка суммы или графика (= tuition_schedule_error() в базе) или null. */
export function tuitionPlanErrors(p: TuitionPlanInput): string | null {
  if (!Number.isFinite(p.total) || p.total <= 0 || p.total > MONEY_MAX)
    return tr("errors.payments.summa_k_oplate_bolshe_0");
  if (!isMoney(p.total))
    return tr("errors.payments.summa_k_oplate_ne_bolshe");
  if (
    !Number.isFinite(p.discount) ||
    p.discount < 0 ||
    p.discount > p.total ||
    (p.discount > 0 && !isMoney(p.discount))
  )
    return tr("errors.payments.skidka_ot_0_do_summy");
  if (p.schedule.length > SCHEDULE_MAX)
    return tr("errors.payments.ne_bolshe_platezhey_v_grafike", { SCHEDULE_MAX });
  const dates = new Set<string>();
  let sum = 0;
  for (const [i, item] of p.schedule.entries()) {
    const n = i + 1;
    if (!validIso(item.dueDate)) return tr("errors.payments.platezh_nevernaya_data", { n });
    if (!isMoney(item.amount))
      return tr("errors.payments.platezh_summa_bolshe_0_ne", { n });
    if (dates.has(item.dueDate))
      return tr("errors.payments.platezh_na_datu_uzhe_est", { n, dayText: dayText(item.dueDate) });
    dates.add(item.dueDate);
    sum += tiyn(item.amount);
  }
  if ((p.comment ?? "").trim().length > PLAN_COMMENT_MAX)
    return tr("errors.payments.kommentariy_ne_dlinnee_simvolov", { PLAN_COMMENT_MAX });
  const due = tiyn(p.total) - tiyn(p.discount);
  if (p.schedule.length && sum !== due)
    return tr("errors.payments.summa_platezhey_grafika_dolzhna_byt", { moneyText: moneyText(tenge(sum)), moneyText2: moneyText(tenge(due)) });
  return null;
}

/** Сумму поровну на count платежей; остаток копеек — в последний. */
export function splitEvenly(amount: number, count: number): number[] {
  if (count < 1) return [];
  const total = tiyn(amount);
  // Платежи — в целых тенге, если сумма целая
  const unit = total % 100 === 0 ? 100 : 1;
  const base = Math.floor(total / count / unit) * unit;
  return Array.from({ length: count }, (_, i) =>
    tenge(i === count - 1 ? total - base * (count - 1) : base),
  );
}

/** Даты платежей: первая и каждые stepMonths месяцев (31-е → последний день). */
export function monthlyDates(first: string, count: number, stepMonths = 1) {
  const [y, m, d] = first.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const month = m - 1 + i * stepMonths;
    const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, month, Math.min(d, last)))
      .toISOString()
      .slice(0, 10);
  });
}

/** График по порядку дат. */
export const sortSchedule = <T extends ScheduleItem>(items: T[]) =>
  [...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

// ─── Расчёт: оплачено, остаток, закрытые платежи ────────────────────────────

/** paid — закрыт, pending — ждёт оплаты (может быть частично), overdue — срок прошёл. */
export type ScheduleLineStatus = "paid" | "pending" | "overdue";

export const SCHEDULE_STATUS_LABEL: Record<ScheduleLineStatus, string> = lazyMap(() => ({
  paid: tr("errors.payments.oplachen"),
  pending: tr("errors.payments.ozhidaet"),
  overdue: tr("errors.payments.prosrochen"),
}));

export type ScheduleLine = ScheduleItem & {
  /** Сколько закрыто подтверждёнными (FIFO) */
  covered: number;
  /** Сколько осталось внести по этому платежу */
  left: number;
  status: ScheduleLineStatus;
};

export type TuitionSummary = {
  total: number;
  discount: number;
  /** Всего к оплате со скидкой */
  due: number;
  /** Сумма подтверждённых чеков */
  paid: number;
  /** Заявлено в чеках на проверке */
  pending: number;
  /** Остаток: due − paid, не меньше 0 */
  remaining: number;
  /** Переплата: paid − due, не меньше 0 */
  overpaid: number;
  /** Доля оплаченного 0…1 */
  progress: number;
  lines: ScheduleLine[];
  /** Первый не закрытый платёж графика */
  next: ScheduleLine | null;
  /** Не закрытые платежи с датой раньше сегодня */
  overdue: ScheduleLine[];
  overdueAmount: number;
  /** Следующий платёж — через DUE_SOON_DAYS дней или раньше (не просрочен) */
  dueSoon: boolean;
};

/** Подтверждённая сумма чека (аннулированный и отклонённый — 0). */
export const countedAmount = (
  p: Pick<PaymentRecord, "status" | "confirmedAmount" | "amount">,
) => (p.status === "confirmed" ? (p.confirmedAmount ?? p.amount) : 0);

const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5,
  );

/**
 * Оплачено = сумма подтверждённых; остаток = всего − скидка − оплачено;
 * подтверждённые закрывают платежи графика по порядку дат (FIFO, как
 * notify_payment_reminders() в базе); следующий — первый не закрытый;
 * просрочен — не закрытый с датой раньше today (YYYY-MM-DD, Алматы).
 */
export function tuitionSummary(
  plan: Pick<TuitionPlan, "total" | "discount" | "schedule">,
  payments: Pick<PaymentRecord, "status" | "confirmedAmount" | "amount">[],
  today: string,
): TuitionSummary {
  const due = tiyn(plan.total) - tiyn(plan.discount);
  const paid = payments.reduce((s, p) => s + tiyn(countedAmount(p)), 0);
  const pending = payments
    .filter((p) => p.status === "pending")
    .reduce((s, p) => s + tiyn(p.amount), 0);
  let pool = paid;
  const lines = sortSchedule(plan.schedule).map((item): ScheduleLine => {
    const amount = tiyn(item.amount);
    const covered = Math.min(amount, Math.max(0, pool));
    pool -= covered;
    const left = amount - covered;
    return {
      ...item,
      covered: tenge(covered),
      left: tenge(left),
      status:
        left === 0 ? "paid" : item.dueDate < today ? "overdue" : "pending",
    };
  });
  const next = lines.find((l) => l.status !== "paid") ?? null;
  const overdue = lines.filter((l) => l.status === "overdue");
  return {
    total: plan.total,
    discount: plan.discount,
    due: tenge(due),
    paid: tenge(paid),
    pending: tenge(pending),
    remaining: tenge(Math.max(0, due - paid)),
    overpaid: tenge(Math.max(0, paid - due)),
    progress: due > 0 ? Math.min(1, paid / due) : 1,
    lines,
    next,
    overdue,
    overdueAmount: tenge(overdue.reduce((s, l) => s + tiyn(l.left), 0)),
    dueSoon:
      !!next &&
      next.status === "pending" &&
      daysBetween(today, next.dueDate) <= DUE_SOON_DAYS,
  };
}

/** «через 3 дня», «завтра», «сегодня», «5 дней назад». */
export function dueInText(dueDate: string, today: string) {
  const n = daysBetween(today, dueDate);
  if (n === 0) return tr("errors.payments.segodnya");
  if (n === 1) return tr("errors.payments.zavtra");
  if (n === -1) return tr("errors.payments.vchera");
  const abs = Math.abs(n);
  const word = pluralForm(
    abs,
    tr("errors.payments.den"),
    tr("errors.payments.dnya"),
    tr("errors.payments.dney"),
  );
  return n > 0 ? tr("errors.payments.cherez", { abs, word }) : tr("errors.payments.nazad", { abs, word });
}

/** План на учебный год: этот год, иначе последний. */
export function currentPlan<T extends Pick<TuitionPlan, "academicYear">>(
  plans: T[],
  year: number,
): T | null {
  return (
    plans.find((p) => p.academicYear === year) ??
    [...plans].sort((a, b) => b.academicYear - a.academicYear)[0] ??
    null
  );
}

// ─── Должники ───────────────────────────────────────────────────────────────

export type DebtorRow = {
  studentId: string;
  name: string;
  group: string;
  plan: TuitionPlan;
  summary: TuitionSummary;
  /** Дней с самой ранней просрочки (0 — нет просрочки) */
  overdueDays: number;
};

/** Планы учебного года с остатком > 0, сначала с просрочкой (самой давней). */
export function debtorRows(
  plans: TuitionPlan[],
  payments: PaymentRecord[],
  students: { id: string; name: string; group: string }[],
  year: number,
  today: string,
): DebtorRow[] {
  const byStudent = new Map(students.map((s) => [s.id, s]));
  return plans
    .filter((p) => p.academicYear === year)
    .map((plan) => {
      const summary = tuitionSummary(
        plan,
        payments.filter((x) => x.planId === plan.id),
        today,
      );
      const s = byStudent.get(plan.studentId);
      return {
        studentId: plan.studentId,
        name: s?.name ?? plan.studentId,
        group: s?.group ?? "",
        plan,
        summary,
        overdueDays: summary.overdue.length
          ? daysBetween(summary.overdue[0].dueDate, today)
          : 0,
      };
    })
    .filter((r) => r.summary.remaining > 0)
    .sort(
      (a, b) =>
        b.overdueDays - a.overdueDays ||
        b.summary.remaining - a.summary.remaining ||
        a.name.localeCompare(b.name, "ru"),
    );
}

// ─── Чек ────────────────────────────────────────────────────────────────────

export const RECEIPT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;
export type ReceiptType = (typeof RECEIPT_TYPES)[number];

export const RECEIPT_EXTENSION: Record<ReceiptType, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
};

/** Тип файла по содержимому (сигнатуре), не по расширению; иначе null. */
export function receiptTypeOf(bytes: Uint8Array): ReceiptType | null {
  const b = bytes;
  if (
    b.length >= 5 &&
    b[0] === 0x25 &&
    b[1] === 0x50 &&
    b[2] === 0x44 &&
    b[3] === 0x46 &&
    b[4] === 0x2d
  )
    return "application/pdf"; // %PDF-
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return "image/jpeg";
  if (
    b.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)
  )
    return "image/png";
  return null;
}

export const RECEIPT_TYPE_ERROR = () => tr("errors.payments.chek_pdf_jpeg_ili_png");
export const RECEIPT_SIZE_ERROR = () => tr("errors.payments.fayl_cheka_ne_bolshe_mb", { RECEIPT_MAX_MB });

/** Путь файла чека: {institution_id}/{uid студента}/{uuid}.{ext}. */
export const receiptPath = (
  institutionId: string,
  uid: string,
  id: string,
  type: ReceiptType,
) => `${institutionId}/${uid}/${id}${RECEIPT_EXTENSION[type]}`;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Путь — ровно в папке этого студента, имя — uuid с допустимым расширением. */
export const isOwnReceiptPath = (
  path: string,
  institutionId: string,
  uid: string,
) => new RegExp(`^${institutionId}/${uid}/${UUID}\\.(pdf|jpg|png)$`).test(path);

export type ReceiptInput = { amount: number | null; paidOn: string };

/** Ошибки формы чека по полям (то же проверяет база). */
export function receiptInputErrors(
  input: ReceiptInput,
  today: string,
): Partial<Record<"amount" | "paidOn", string>> {
  const errors: Partial<Record<"amount" | "paidOn", string>> = {};
  if (input.amount === null) errors.amount = tr("errors.payments.ukazhite_summu");
  else if (!isMoney(input.amount))
    errors.amount = tr("errors.payments.summa_bolshe_0_ne_bolshe");
  if (!input.paidOn) errors.paidOn = tr("errors.payments.ukazhite_datu_oplaty");
  else if (!validIso(input.paidOn) || input.paidOn < "2000-01-01")
    errors.paidOn = tr("errors.payments.nevernaya_data_oplaty");
  else if (input.paidOn > today)
    errors.paidOn = tr("errors.payments.data_oplaty_ne_mozhet_byt");
  return errors;
}

/** Причина отклонения / аннулирования: 3–500 символов. */
export const reasonError = (reason: string, what: string) =>
  reason.trim().length < REASON_MIN || reason.trim().length > REASON_MAX
    ? tr("errors.payments.ukazhite_prichinu_ot_do_simvolov", { what, REASON_MIN, REASON_MAX })
    : null;

/** Имя файла при скачивании: «Чек_2026-10-01.pdf». */
export const receiptDownloadName = (
  p: Pick<PaymentRecord, "paidOn" | "mimeType">,
) => tr("errors.payments.chek", { paidOn: p.paidOn, value: RECEIPT_EXTENSION[p.mimeType] });

// ─── Импорт из Excel ────────────────────────────────────────────────────────

/** Пар «Дата N» / «Сумма N» в шаблоне. */
export const TUITION_IMPORT_PAIRS = 10;
export const TUITION_IMPORT_COLUMNS = [
  "Студент (ID)",
  "Учебный год",
  "Сумма",
  "Скидка",
  ...Array.from({ length: TUITION_IMPORT_PAIRS }, (_, i) => [
    `Дата ${i + 1}`,
    `Сумма ${i + 1}`,
  ]).flat(),
];

export type TuitionRawRow = { row: number; values: Record<string, string> };

const headerKey = (h: string) =>
  h.trim().toLowerCase().replace(/\s+/g, " ").replace(/[*:]/g, "").trim();

/**
 * Таблица из файла → строки. Колонки: «Студент (ID)» (или «ID», «Студент»),
 * «Учебный год», «Сумма», «Скидка», «Дата N» / «Сумма N» (N — с 1, сколько
 * угодно пар). Пустые строки пропускаются.
 */
export function parseTuitionTable(
  table: string[][],
): { ok: true; rows: TuitionRawRow[] } | { ok: false; error: string } {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim()));
  if (headerIndex < 0) return { ok: false, error: tr("errors.payments.fayl_pustoy") };
  const canonical = (h: string) => {
    const k = headerKey(h);
    if (["студент (id)", "студент", "id", "id студента"].includes(k))
      return "Студент (ID)";
    if (["учебный год", tr("errors.payments.god")].includes(k)) return "Учебный год";
    if (["сумма", "всего", "всего к оплате", "сумма к оплате"].includes(k))
      return "Сумма";
    if (k === "скидка") return "Скидка";
    for (const c of ["Студент (ID)", "Учебный год", "Сумма", "Скидка"])
      if (valueLabel(c).toLowerCase() === k) return c;
    const number = /^(.*) (\d{1,2})$/.exec(k);
    const pair =
      number && number[1] === valueLabel("Дата").toLowerCase()
        ? ["", "дата", number[2]]
        : number && number[1] === valueLabel("Сумма").toLowerCase()
          ? ["", "сумма", number[2]]
          : /^(дата|сумма) (\d{1,2})$/.exec(k);
    if (pair)
      return `${valueLabel(pair[1] === "дата" ? tr("errors.payments.data_2") : "Сумма")} ${Number(pair[2])}`;
    return null;
  };
  const columns = table[headerIndex].map(canonical);
  const missing = ["Студент (ID)", "Учебный год", "Сумма"].filter(
    (c) => !columns.includes(c),
  );
  if (missing.length)
    return {
      ok: false,
      error: tr("errors.payments.v_fayle_net_kolonok_skachayte", { join: missing.join(", ") }),
    };
  const rows: TuitionRawRow[] = [];
  for (let i = headerIndex + 1; i < table.length; i++) {
    const cells = table[i];
    if (!cells.some((c) => c.trim())) continue;
    const values: Record<string, string> = {};
    columns.forEach((c, j) => {
      if (c) values[c] = (cells[j] ?? "").trim();
    });
    rows.push({ row: i + 1, values });
  }
  if (!rows.length) return { ok: false, error: tr("errors.payments.v_fayle_net_strok_s") };
  return { ok: true, rows };
}

/** «2026», «2026-2027», «2026/27», «2026–2027» → 2026. */
export function parseAcademicYear(raw: string): number | null {
  const m = /^(\d{4})(?:\s*[-–/]\s*\d{2,4})?$/.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 2000 && y <= 2100 ? y : null;
}

export type TuitionImportRow = TuitionRawRow & {
  studentId: string | null;
  studentName: string | null;
  academicYear: number | null;
  total: number | null;
  discount: number;
  schedule: ScheduleItem[];
  action: "insert" | "update" | null;
  errors: string[];
};

export type TuitionImportContext = {
  students: {
    id: string;
    name: string;
    funding: string | null;
    archived: boolean;
  }[];
  /** Уже заданные планы: студент × год */
  plans: { studentId: string; academicYear: number }[];
};

/**
 * Проверка строк импорта: студент есть, не в архиве, на платной основе;
 * учебный год; сумма; скидка; график (пары «Дата N» / «Сумма N», сумма
 * графика = сумма − скидка); дубль «студент × год» в файле. Строки с
 * ошибками пропускаются, остальные пишутся (import_tuition_plans).
 */
export function planTuitionImport(
  ctx: TuitionImportContext,
  rows: TuitionRawRow[],
): TuitionImportRow[] {
  const seen = new Map<string, number>();
  const lower = (s: string) => s.trim().toLowerCase();
  return rows.map((raw) => {
    const v = raw.values;
    const errors: string[] = [];
    const idRaw = (v["Студент (ID)"] ?? "").trim();
    const student = idRaw
      ? ctx.students.find((s) => lower(s.id) === lower(idRaw))
      : undefined;
    if (!idRaw) errors.push(tr("errors.payments.ne_ukazan_id_studenta"));
    else if (!student) errors.push(tr("errors.payments.studenta_net_v_sisteme", { idRaw }));
    else if (student.archived) errors.push(tr("errors.payments.student_v_arhive"));
    else if (student.funding !== "Платное")
      errors.push(tr("errors.payments.student_obuchaetsya_ne_na_platnoy"));

    const yearRaw = v["Учебный год"] ?? "";
    const year = parseAcademicYear(yearRaw);
    if (!yearRaw.trim()) errors.push(tr("errors.payments.ne_ukazan_uchebnyy_god"));
    else if (year === null)
      errors.push(tr("errors.payments.uchebnyy_god_naprimer_2026_ili", { yearRaw }));

    const total = parseMoney(v["Сумма"]);
    if (total === null) errors.push(tr("errors.payments.ne_ukazana_summa"));
    else if (Number.isNaN(total))
      errors.push(tr("errors.payments.summa_ne_chislo", { value: v["Сумма"] }));
    const discountRaw = parseMoney(v["Скидка"]);
    const discount = discountRaw === null ? 0 : discountRaw;
    if (Number.isNaN(discount))
      errors.push(tr("errors.payments.skidka_ne_chislo", { value: v["Скидка"] }));

    const schedule: ScheduleItem[] = [];
    const pairs = Object.keys(v)
      .map((k) => /^Дата (\d+)$/.exec(k)?.[1])
      .filter(Boolean)
      .map(Number);
    const sumKeys = Object.keys(v)
      .map((k) => /^Сумма (\d+)$/.exec(k)?.[1])
      .filter(Boolean)
      .map(Number);
    for (const n of [...new Set([...pairs, ...sumKeys])].sort(
      (a, b) => a - b,
    )) {
      const dateRaw = v[`Дата ${n}`] ?? "";
      const amountRaw = v[`Сумма ${n}`] ?? "";
      if (!dateRaw && !amountRaw) continue;
      const date = parsePaymentDate(dateRaw);
      const amount = parseMoney(amountRaw);
      if (date === null) errors.push(tr("errors.payments.platezh_ne_ukazana_data", { n }));
      else if (date === "")
        errors.push(tr("errors.payments.platezh_data_dd_mm_gggg", { n, dateRaw }));
      if (amount === null) errors.push(tr("errors.payments.platezh_ne_ukazana_summa", { n }));
      else if (Number.isNaN(amount))
        errors.push(tr("errors.payments.platezh_summa_ne_chislo", { n, amountRaw }));
      if (date && amount !== null && !Number.isNaN(amount))
        schedule.push({ dueDate: date, amount });
    }

    if (!errors.length && total !== null) {
      const planError = tuitionPlanErrors({
        total,
        discount,
        schedule: sortSchedule(schedule),
      });
      if (planError) errors.push(planError);
    }

    const key = student && year ? `${lower(student.id)}|${year}` : null;
    if (key) {
      const first = seen.get(key);
      if (first !== undefined)
        errors.push(tr("errors.payments.povtor_etot_student_i_god", { first }));
      else seen.set(key, raw.row);
    }

    const exists =
      !!student &&
      year !== null &&
      ctx.plans.some(
        (p) => p.studentId === student.id && p.academicYear === year,
      );
    return {
      ...raw,
      studentId: student?.id ?? null,
      studentName: student?.name ?? null,
      academicYear: year,
      total: total !== null && !Number.isNaN(total) ? total : null,
      discount: Number.isNaN(discount) ? 0 : discount,
      schedule: sortSchedule(schedule),
      action: errors.length ? null : exists ? "update" : "insert",
      errors,
    };
  });
}
