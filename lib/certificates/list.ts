/**
 * Журнал справок админа: строки таблицы ↔ приложение и фильтры — одни для
 * страницы (/api/admin/certificates) и выгрузки в Excel. Без запросов — годится
 * и браузеру, и серверу.
 */
import { containsFilter, SEARCH_MAX } from "@/lib/data/pagination";

export type CertificateStatus = "valid" | "revoked";

export type CertificateRecord = {
  id: string;
  number: string;
  issuedAt: string;
  status: CertificateStatus;
  studentId: string | null;
  studentName: string;
  group: string | null;
  storagePath: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
};

export type CertificateRow = {
  id: string;
  number: string;
  issued_at: string;
  status: CertificateStatus;
  student_id: string | null;
  student_name: string;
  group_id: string | null;
  storage_path: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
};

export const CERTIFICATE_COLUMNS =
  "id, number, issued_at, status, student_id, student_name, group_id, storage_path, revoked_at, revoke_reason";

export const mapCertificate = (r: CertificateRow): CertificateRecord => ({
  id: r.id,
  number: r.number,
  issuedAt: r.issued_at,
  status: r.status,
  studentId: r.student_id,
  studentName: r.student_name,
  group: r.group_id,
  storagePath: r.storage_path,
  revokedAt: r.revoked_at,
  revokeReason: r.revoke_reason,
});

export type CertificateFilter = {
  query: string;
  status: CertificateStatus | null;
  group: string | null;
  year: number | null;
};

const STATUSES: CertificateStatus[] = ["valid", "revoked"];

/** Фильтры журнала из адреса; неверные — null (маршрут отвечает 400). */
export function parseCertificateFilter(
  params: URLSearchParams,
): CertificateFilter | null {
  const query = (params.get("q") ?? "").trim();
  const status = params.get("status") as CertificateStatus | null;
  const yearRaw = params.get("year");
  const year = yearRaw === null ? null : Number(yearRaw);
  if (
    query.length > SEARCH_MAX ||
    (status !== null && !STATUSES.includes(status)) ||
    (year !== null && (!Number.isInteger(year) || year < 2000 || year > 2100))
  )
    return null;
  return { query, status, group: params.get("group") || null, year };
}

/** Часть цепочки PostgREST, которой достаточно журналу. */
type Query = {
  eq(column: string, value: string): Query;
  gte(column: string, value: string): Query;
  lt(column: string, value: string): Query;
  or(filters: string): Query;
  order(column: string, options: { ascending: boolean }): Query;
  range(
    from: number,
    to: number,
  ): PromiseLike<{ data: unknown; error: unknown; count?: number | null }>;
};

/**
 * Строки журнала from…to запроса select: фильтры (год выдачи — по Алматы,
 * UTC+5) и однозначный порядок, новые сверху.
 */
export function certificateRange(
  select: unknown,
  f: CertificateFilter,
  from: number,
  to: number,
) {
  let q = select as Query;
  if (f.status) q = q.eq("status", f.status);
  if (f.group) q = q.eq("group_id", f.group);
  if (f.year)
    q = q
      .gte("issued_at", `${f.year}-01-01T00:00:00+05:00`)
      .lt("issued_at", `${f.year + 1}-01-01T00:00:00+05:00`);
  if (f.query)
    q = q.or(containsFilter(["number", "student_name", "student_id"], f.query));
  return q
    .order("issued_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
}
