import { NextResponse } from "next/server";
import {
  CERTIFICATE_COLUMNS,
  certificateRange,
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
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/**
 * GET ?q&status&group&year&page&pageSize — журнал справок (админ), новые
 * сверху. Поиск, фильтры и страницы — в запросе к базе, под сессией админа
 * (RLS — его учреждение).
 */
export async function GET(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, "admin");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const pageRequest = parsePage(params);
  const filter = parseCertificateFilter(params);
  if (!pageRequest || !filter) return fail(400, tr("common.route.nevernye_parametry_spiska"));

  try {
    const page = await fetchPage<CertificateRow>(
      (from, to) =>
        certificateRange(
          auth.supabase
            .from("certificates")
            .select(CERTIFICATE_COLUMNS, { count: "exact" }),
          filter,
          from,
          to,
        ),
      pageRequest,
    );
    return NextResponse.json({ ...page, rows: page.rows.map(mapCertificate) });
  } catch (e) {
    if (isSchemaPendingError(e)) return fail(503, SCHEMA_PENDING());
    logError("certificates: page", e);
    return fail(500, tr("common.route.ne_udalos_zagruzit_spravki"));
  }
}
