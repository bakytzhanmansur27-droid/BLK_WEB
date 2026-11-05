import { NextResponse } from "next/server";
import { fetchPage, parsePage } from "@/lib/data/pagination";
import { parsePlanFilter, type PlanListRow } from "@/lib/data/payments-list";
import {
  isSchemaPendingError,
  plansWithSummary,
  SCHEMA_PENDING,
} from "@/lib/data/payments-server";
import { FUNDING_FROM_DB } from "@/lib/data/supabase-map";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

type Row = {
  student_id: string;
  student_name: string;
  group_id: string;
  funding: keyof typeof FUNDING_FROM_DB | null;
  plan_id: string | null;
};

/**
 * GET ?year&q&group&show&page&pageSize — вкладка «Планы» (админ): студенты на
 * платной основе и все, у кого есть план на год. Фильтры, порядок и страницы —
 * в базе (tuition_plan_rows под сессией админа, RLS — его учреждение).
 */
export async function GET(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, "admin");
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const pageRequest = parsePage(params);
  const filter = parsePlanFilter(params);
  if (!pageRequest || !filter) return fail(400, tr("common.route.nevernye_parametry_spiska"));

  try {
    const page = await fetchPage<Row>(
      (from, to) =>
        auth.supabase
          .rpc(
            "tuition_plan_rows",
            {
              p_year: filter.year,
              p_query: filter.query,
              p_group: filter.group,
              p_show: filter.show,
            },
            { count: "exact" },
          )
          .order("group_id")
          .order("student_name")
          .order("student_id")
          .range(from, to),
      pageRequest,
    );
    const plans = await plansWithSummary(
      auth.supabase,
      page.rows.flatMap((r) => (r.plan_id ? [r.plan_id] : [])),
    );
    const rows: PlanListRow[] = page.rows.map((r) => {
      const found = r.plan_id ? plans.get(r.plan_id) : undefined;
      return {
        student: {
          id: r.student_id,
          name: r.student_name,
          group: r.group_id,
          funding: r.funding ? FUNDING_FROM_DB[r.funding] : null,
        },
        plan: found?.plan ?? null,
        summary: found?.summary ?? null,
      };
    });
    return NextResponse.json({ ...page, rows });
  } catch (e) {
    if (isSchemaPendingError(e)) return fail(503, SCHEMA_PENDING());
    logError("payments: plans page", e);
    return fail(500, tr("common.route.ne_udalos_zagruzit_plany"));
  }
}
