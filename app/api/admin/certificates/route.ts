import { NextResponse } from "next/server";
import {
  CERTIFICATE_COLUMNS,
  filterCertificates,
  mapCertificate,
  parseCertificateFilter,
  type CertificateRow,
} from "@/lib/certificates/list";
import { fetchPage, parsePage } from "@/lib/data/pagination";
import {
  isSchemaPendingError,
  SCHEMA_PENDING,
} from "@/lib/data/payments-server";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/**
 * GET ?q&status&group&year&page&pageSize — журнал справок (админ), новые
 * сверху. Поиск, фильтры и страницы — в запросе к базе, под сессией админа
 * (RLS — его учреждение).
 */
export async function GET(request: Request) {
  const auth = await requireRole(request, "admin");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const pageRequest = parsePage(params);
  const filter = parseCertificateFilter(params);
  if (!pageRequest || !filter) return fail(400, "Неверные параметры списка");

  try {
    const page = await fetchPage<CertificateRow>(
      (from, to) =>
        filterCertificates(
          auth.supabase
            .from("certificates")
            .select(CERTIFICATE_COLUMNS, { count: "exact" }),
          filter,
        )
          .order("issued_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      pageRequest,
    );
    return NextResponse.json({ ...page, rows: page.rows.map(mapCertificate) });
  } catch (e) {
    if (isSchemaPendingError(e)) return fail(503, SCHEMA_PENDING);
    logError("certificates: page", e);
    return fail(500, "Не удалось загрузить справки");
  }
}
