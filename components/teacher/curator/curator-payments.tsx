"use client";

import { Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState, Glass, GlassSkeleton } from "@/components/glass/glass";
import { GlassTable } from "@/components/glass/table";
import { curatorTable } from "./table-class";
import { StatusBadge } from "@/components/glass/status-badge";
import { useNow } from "@/components/ui/use-now";
import {
  academicYear,
  almatyDate,
  formatShortDate,
  moneyText,
  type PaymentRecord,
  type Student,
  type TuitionPlan,
} from "@/lib/data";
import { paymentsApi, isSchemaPending } from "@/lib/data/payments-api";
import { groupPayments } from "@/lib/curator/data";
import { tr } from "@/lib/i18n";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; plans: TuitionPlan[]; payments: PaymentRecord[] };

/**
 * Оплата группы за учебный год — только чтение: план, оплачено, остаток,
 * просрочка, следующий платёж. Чеки подтверждает администрация.
 */
export function PaymentsPanel({ roster }: { roster: Student[] }) {
  const now = useNow();
  const [state, setState] = useState<State>({ status: "loading" });
  const ids = new Set(roster.map((s) => s.id));
  const idsKey = [...ids].join(",");

  useEffect(() => {
    let alive = true;
    const own = new Set(idsKey ? idsKey.split(",") : []);
    Promise.all([paymentsApi.listPlans(), paymentsApi.listPayments()])
      .then(([plans, payments]) => {
        if (!alive) return;
        // RLS отдаёт куратору только его группу; в демо — фильтр здесь
        setState({
          status: "ready",
          plans: plans.filter((p) => own.has(p.studentId)),
          payments: payments.filter((p) => own.has(p.studentId)),
        });
      })
      .catch((e: unknown) => {
        if (alive)
          setState({
            status: "error",
            message: isSchemaPending(e) ? (e as Error).message : tr("teacher.curator.payments_error"),
          });
      });
    return () => {
      alive = false;
    };
  }, [idsKey]);

  if (state.status === "loading" || !now)
    return (
      <div aria-busy className="flex flex-col gap-3">
        <GlassSkeleton className="h-16 rounded-2xl" />
        <GlassSkeleton className="h-40 rounded-2xl" />
      </div>
    );
  if (state.status === "error") return <EmptyState text={state.message} />;

  const today = almatyDate(now.toISOString());
  const year = academicYear();
  const rows = groupPayments(roster, state.plans, state.payments, year, today);
  const debtors = rows.filter((r) => (r.summary?.remaining ?? 0) > 0);
  const overdue = rows.filter((r) => (r.summary?.overdueAmount ?? 0) > 0);
  const totalLeft = debtors.reduce((a, r) => a + (r.summary?.remaining ?? 0), 0);

  if (!rows.length)
    return <EmptyState icon={<Wallet className="size-6 text-blk-muted" />} text={tr("teacher.curator.no_paid")} />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-blk-muted">
        {tr("teacher.curator.payments_year", { from: year, to: year + 1 })} ·{" "}
        {tr("teacher.curator.payments_summary", {
          debtors: debtors.length,
          overdue: overdue.length,
          left: moneyText(totalLeft),
        })}
      </p>
      <Glass className="overflow-hidden rounded-[var(--g-radius-card)]">
        <GlassTable className={curatorTable("min-w-[820px]")}>
          <thead>
            <tr>
              <th className="pl-5">{tr("teacher.curator.col_student")}</th>
              <th className="text-right">{tr("teacher.curator.col_due")}</th>
              <th className="text-right">{tr("teacher.curator.col_paid")}</th>
              <th className="text-right">{tr("teacher.curator.col_left")}</th>
              <th className="text-right">{tr("teacher.curator.col_overdue")}</th>
              <th className="pr-5">{tr("teacher.curator.col_next")}</th>
            </tr>
          </thead>
          <tbody data-selectable>
            {rows.map(({ student, summary }) => (
              <tr key={student.id}>
                <td className="pl-5">
                  <div className="font-medium text-blk-text">{student.name}</div>
                  <div className="font-mono text-xs text-blk-muted">{student.id}</div>
                </td>
                {summary ? (
                  <>
                    <td className="text-right whitespace-nowrap tabular-nums">{moneyText(summary.due)}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">{moneyText(summary.paid)}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">
                      {summary.remaining > 0 ? moneyText(summary.remaining) : (
                        <StatusBadge tone="success">{tr("teacher.curator.paid_full")}</StatusBadge>
                      )}
                    </td>
                    <td
                      className={`text-right whitespace-nowrap tabular-nums ${
                        summary.overdueAmount > 0 ? "text-[#ff8a94]" : "text-blk-muted"
                      }`}
                    >
                      {summary.overdueAmount > 0 ? moneyText(summary.overdueAmount) : "—"}
                    </td>
                    <td className="pr-5 whitespace-nowrap">
                      {summary.next
                        ? `${formatShortDate(summary.next.dueDate)} · ${moneyText(summary.next.left)}`
                        : "—"}
                    </td>
                  </>
                ) : (
                  <td colSpan={5} className="pr-5 text-blk-muted">
                    {tr("teacher.curator.no_plan")}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </GlassTable>
      </Glass>
    </div>
  );
}
