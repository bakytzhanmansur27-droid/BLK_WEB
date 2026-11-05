import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  almatyToday,
  tuitionSummary,
  type PaymentRecord,
  type TuitionPlan,
  type TuitionSummary,
} from "./payments";
import { mapPlan, PLAN_COLUMNS, type PlanRow } from "./payments-list";
import { tr } from "@/lib/i18n";

/** Функции или таблицы ещё нет в базе: код выкатили раньше миграции. */
export const isSchemaPendingError = (e: unknown) =>
  ["PGRST202", "PGRST205", "42883", "42P01"].includes(
    (e as { code?: string } | null)?.code ?? "",
  );

export const SCHEMA_PENDING = () => tr("errors.payments_server.funkciya_poyavitsya_posle_obnovleniya_ba");

type PlanWithPayments = PlanRow & {
  payments?: {
    status: PaymentRecord["status"];
    amount: number | string;
    confirmed_amount: number | string | null;
  }[];
};

/**
 * Планы страницы с расчётом (остаток, график) по всем чекам плана. Страница —
 * не больше 200 строк, поэтому и этот ответ в потолок PostgREST не упирается.
 */
export async function plansWithSummary(
  db: SupabaseClient,
  ids: string[],
): Promise<Map<string, { plan: TuitionPlan; summary: TuitionSummary }>> {
  if (!ids.length) return new Map();
  const { data, error } = await db
    .from("tuition_plans")
    .select(`${PLAN_COLUMNS}, payments (status, amount, confirmed_amount)`)
    .in("id", [...new Set(ids)]);
  if (error) throw error;
  const today = almatyToday();
  return new Map(
    ((data ?? []) as unknown as PlanWithPayments[]).map((row) => {
      const plan = mapPlan(row);
      const payments = (row.payments ?? []).map((p) => ({
        status: p.status,
        amount: Number(p.amount),
        confirmedAmount:
          p.confirmed_amount === null ? null : Number(p.confirmed_amount),
      }));
      return [
        plan.id,
        { plan, summary: tuitionSummary(plan, payments, today) },
      ];
    }),
  );
}
