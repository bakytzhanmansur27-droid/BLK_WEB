/**
 * Списки оплаты админа постранично: строки таблиц ↔ приложение, фильтры
 * маршрутов /api/admin/payments/*, те же правила для демо. Без запросов —
 * годится и браузеру, и серверу.
 */
import { SEARCH_MAX } from "./pagination";
import type {
  PaymentRecord,
  PaymentStatus,
  ReceiptType,
  TuitionPlan,
  TuitionSummary,
} from "./payments";
import type { Funding } from "./types";

export type PlanRow = {
  id: string;
  student_id: string;
  academic_year: number;
  total: number | string;
  discount: number | string;
  comment: string;
  updated_at: string | null;
  payment_schedule?: {
    id: string;
    due_date: string;
    amount: number | string;
  }[];
};

export type PaymentRow = {
  id: string;
  student_id: string;
  plan_id: string;
  amount: number | string;
  paid_on: string;
  file_name: string;
  size_bytes: number;
  mime_type: ReceiptType;
  storage_path: string;
  status: PaymentStatus;
  confirmed_amount: number | string | null;
  reject_reason: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  annul_reason: string | null;
  annulled_at: string | null;
  created_at: string;
};

export const PLAN_COLUMNS =
  "id, student_id, academic_year, total, discount, comment, updated_at, payment_schedule (id, due_date, amount)";
export const PAYMENT_COLUMNS =
  "id, student_id, plan_id, amount, paid_on, file_name, size_bytes, mime_type, storage_path, status, confirmed_amount, reject_reason, reviewed_at, reviewed_by, annul_reason, annulled_at, created_at";

// numeric приходит из PostgREST числом или строкой
const num = (x: number | string) => Number(x);

export const mapPlan = (r: PlanRow): TuitionPlan => ({
  id: r.id,
  studentId: r.student_id,
  academicYear: r.academic_year,
  total: num(r.total),
  discount: num(r.discount),
  comment: r.comment ?? "",
  updatedAt: r.updated_at,
  schedule: (r.payment_schedule ?? [])
    .map((s) => ({ id: s.id, dueDate: s.due_date, amount: num(s.amount) }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
});

export const mapPayment = (r: PaymentRow): PaymentRecord => ({
  id: r.id,
  studentId: r.student_id,
  planId: r.plan_id,
  amount: num(r.amount),
  paidOn: r.paid_on,
  fileName: r.file_name,
  sizeBytes: r.size_bytes,
  mimeType: r.mime_type,
  storagePath: r.storage_path,
  status: r.status,
  confirmedAmount: r.confirmed_amount === null ? null : num(r.confirmed_amount),
  rejectReason: r.reject_reason,
  reviewedAt: r.reviewed_at,
  reviewedBy: r.reviewed_by,
  annulReason: r.annul_reason,
  annulledAt: r.annulled_at,
  createdAt: r.created_at,
});

/** Итоги учебного года: считает база (tuition_year_totals). */
export type TuitionTotals = {
  plans: number;
  due: number;
  paid: number;
  /** Студенты на платной основе без плана на этот год */
  withoutPlan: number;
  /** Учебные годы, на которые есть планы */
  years: number[];
};

export type PlanShow = "all" | "noplan" | "debt";

export type PlanListFilter = {
  year: number;
  query: string;
  group: string | null;
  show: PlanShow;
};

/** Строка вкладки «Планы»: студент и его план на год (плана может не быть). */
export type PlanListRow = {
  student: { id: string; name: string; group: string; funding: Funding | null };
  plan: TuitionPlan | null;
  summary: TuitionSummary | null;
};

export type ReceiptListFilter = { query: string; group: string | null };

/** Строка очереди «На проверке»: чек, студент, остаток по плану. */
export type ReceiptListRow = {
  payment: PaymentRecord;
  studentName: string;
  group: string;
  summary: TuitionSummary | null;
};

const SHOWS: PlanShow[] = ["all", "noplan", "debt"];

const queryOf = (params: URLSearchParams) => {
  const query = (params.get("q") ?? "").trim();
  return query.length > SEARCH_MAX ? null : query;
};

/** Фильтры «Планов» из адреса; неверные — null (маршрут отвечает 400). */
export function parsePlanFilter(
  params: URLSearchParams,
): PlanListFilter | null {
  const year = Number(params.get("year"));
  const show = (params.get("show") ?? "all") as PlanShow;
  const query = queryOf(params);
  if (
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100 ||
    !SHOWS.includes(show) ||
    query === null
  )
    return null;
  return { year, query, group: params.get("group") || null, show };
}

/** Фильтры очереди чеков из адреса; неверные — null. */
export function parseReceiptFilter(
  params: URLSearchParams,
): ReceiptListFilter | null {
  const query = queryOf(params);
  return query === null ? null : { query, group: params.get("group") || null };
}

/** Адрес запроса списка: пустые значения не передаются. */
export function listUrl(path: string, values: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== null && value !== undefined && value !== "")
      params.set(key === "query" ? "q" : key, String(value));
  return `${path}?${params}`;
}

/** Поиск: подстрока ФИО или ID без учёта регистра (как в базе). */
export const matchesStudent = (q: string, name: string, id: string) => {
  const text = q.trim().toLowerCase();
  return (
    !text ||
    name.toLowerCase().includes(text) ||
    id.toLowerCase().includes(text)
  );
};
