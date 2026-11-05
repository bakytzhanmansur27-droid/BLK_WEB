import { NextResponse } from "next/server";
import { containsFilter, fetchPage, parsePage } from "@/lib/data/pagination";
import {
  mapPayment,
  parseReceiptFilter,
  PAYMENT_COLUMNS,
  type PaymentRow,
  type ReceiptListRow,
} from "@/lib/data/payments-list";
import {
  isSchemaPendingError,
  plansWithSummary,
  SCHEMA_PENDING,
} from "@/lib/data/payments-server";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

type Row = PaymentRow & {
  students: { full_name: string; group_id: string };
};

/**
 * GET ?q&group&page&pageSize — очередь «На проверке» (админ): чеки в
 * ожидании, старые сверху. Поиск, группа и страницы — в запросе к базе, под
 * сессией админа (RLS — его учреждение).
 */
export async function GET(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, "admin");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const pageRequest = parsePage(params);
  const filter = parseReceiptFilter(params);
  if (!pageRequest || !filter) return fail(400, tr("common.route.nevernye_parametry_spiska"));

  try {
    const page = await fetchPage<Row>((from, to) => {
      let q = auth.supabase
        .from("payments")
        .select(`${PAYMENT_COLUMNS}, students!inner (full_name, group_id)`, {
          count: "exact",
        })
        .eq("status", "pending");
      if (filter.group) q = q.eq("students.group_id", filter.group);
      if (filter.query)
        q = q.or(containsFilter(["full_name", "id"], filter.query), {
          referencedTable: "students",
        });
      return q
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to);
    }, pageRequest);
    const plans = await plansWithSummary(
      auth.supabase,
      page.rows.map((r) => r.plan_id),
    );
    const rows: ReceiptListRow[] = page.rows.map((r) => ({
      payment: mapPayment(r),
      studentName: r.students.full_name,
      group: r.students.group_id,
      summary: plans.get(r.plan_id)?.summary ?? null,
    }));
    return NextResponse.json({ ...page, rows });
  } catch (e) {
    if (isSchemaPendingError(e)) return fail(503, SCHEMA_PENDING());
    logError("payments: receipts page", e);
    return fail(500, tr("common.route.ne_udalos_zagruzit_cheki"));
  }
}
