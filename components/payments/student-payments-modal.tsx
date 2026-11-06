"use client";

import {
  Ban,
  Check,
  ExternalLink,
  LoaderCircle,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Modal,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import {
  academicYear,
  academicYearLabel,
  almatyToday,
  currentPlan,
  dayText,
  moneyText,
  tuitionSummary,
  type PaymentRecord,
  type Student,
  type TuitionPlan,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import {
  isSchemaPending,
  openReceipt,
  paymentsApi,
} from "@/lib/data/payments-api";
import { PlanModal } from "./plan-modal";
import { ReviewDialogs, type ReviewAction } from "./review-modals";
import {
  PaymentProgress,
  PaymentStatusBadge,
  reviewedText,
  ScheduleStatusBadge,
  SummaryTiles,
} from "./ui";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Строка истории чеков: суммы, даты, кто проверил, причина, действия. */
export function PaymentRow({
  payment: p,
  reviewer,
  onAction,
}: {
  payment: PaymentRecord;
  reviewer?: string;
  onAction: (a: ReviewAction) => void;
}) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-blk-border/70 px-5 py-3.5 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span data-selectable className="font-medium tabular-nums">
            {moneyText(p.amount)}
          </span>
          <PaymentStatusBadge status={p.status} />
          {p.confirmedAmount !== null && p.confirmedAmount !== p.amount && (
            <span
              data-selectable
              className="text-sm text-emerald-300 tabular-nums"
            >
              {tr("admin.student_payments_modal.zaschitano", { moneyText: moneyText(p.confirmedAmount) })}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-sm text-blk-muted tabular-nums">
          {tr("admin.student_payments_modal.oplachen_zagruzhen", { dayText: dayText(p.paidOn), reviewedText: reviewedText(p.createdAt), value: p.reviewedAt &&
            tr("admin.student_payments_modal.proveren", { reviewedText: reviewedText(p.reviewedAt), value: reviewer ? ` (${reviewer})` : "" }), value2: p.annulledAt && tr("admin.student_payments_modal.annulirovan", { reviewedText: reviewedText(p.annulledAt) }) })}
        </div>
        {(p.rejectReason || p.annulReason) && (
          <div className="mt-1 text-sm text-[#ff8fae]">
            {tr("admin.student_payments_modal.prichina", { value: p.annulReason ?? p.rejectReason })}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1">
        <button
          type="button"
          onClick={() => void openReceipt(p).catch((e) => toastDataError(e))}
          aria-label={tr("admin.student_payments_modal.otkryt_chek_ot", { dayText: dayText(p.paidOn) })}
          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-(--blk-surface-2) hover:text-blk-accent"
        >
          <ExternalLink className="size-4" />
        </button>
        {p.status === "pending" && (
          <>
            <button
              type="button"
              onClick={() => onAction({ kind: "confirm", payment: p })}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-emerald-300 transition-colors hover:bg-emerald-300/10"
            >
              <Check className="size-4" />
              {tr("admin.review_modals.podtverdit")}
            </button>
            <button
              type="button"
              onClick={() => onAction({ kind: "reject", payment: p })}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
            >
              <X className="size-4" />
              {tr("admin.review_modals.otklonit")}
            </button>
          </>
        )}
        {p.status === "confirmed" && (
          <button
            type="button"
            onClick={() => onAction({ kind: "annul", payment: p })}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
          >
            <Ban className="size-4" />
            {tr("admin.certificates_view.annulirovat")}
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Карточка оплаты студента (админ): план года (сумма, график со статусами),
 * все его чеки с историей проверки и действиями, «Изменить план». Открывается
 * из «Оплаты» (планы, очередь, должники) и из карточки студента.
 */
export function StudentPaymentsModal({
  studentId,
  onClose,
  onChanged,
}: {
  studentId: string;
  onClose: () => void;
  /** Что-то записано — обновить списки вокруг */
  onChanged?: () => void;
}) {
  const db = useDatabase();
  const student: Student | undefined = db.students.find(
    (s) => s.id === studentId,
  );
  const [data, setData] = useState<{
    plans: TuitionPlan[];
    payments: PaymentRecord[];
    people: Record<string, string>;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([
        paymentsApi.listPlans(studentId),
        paymentsApi.listPayments(studentId),
      ])
        .then(async ([plans, payments]) => {
          const people = await paymentsApi
            .people(payments.map((p) => p.reviewedBy ?? ""))
            .catch(() => ({}));
          setData({ plans, payments, people });
        })
        .catch((e: unknown) =>
          setMessage(
            isSchemaPending(e)
              ? (e as Error).message
              : tr("admin.student_payments_modal.ne_udalos_zagruzit_oplatu_studenta"),
          ),
        ),
    [studentId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const changed = () => {
    void load();
    onChanged?.();
  };

  const name = student?.name ?? studentId;
  const plan = data
    ? (year !== null && data.plans.find((p) => p.academicYear === year)) ||
      currentPlan(data.plans, academicYear())
    : null;
  const planYear = plan?.academicYear ?? year ?? academicYear();
  const summary =
    data && plan
      ? tuitionSummary(
          plan,
          data.payments.filter((p) => p.planId === plan.id),
          almatyToday(),
        )
      : null;

  return (
    <>
      <Modal title={tr("admin.student_payments_modal.oplata", { name })} size="lg" onClose={onClose}>
        <div className="flex max-h-[76vh] flex-col gap-4 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-blk-muted">
              {studentId}
              {student &&
                tr("admin.student_payments_modal.osnova_obucheniya", { group: student.group, value: valueLabel(student.funding ?? tr("admin.analytics_view.ne_ukazana")) })}
            </p>
            <div className="flex flex-wrap gap-2">
              {data && data.plans.length > 1 && (
                <select
                  value={planYear}
                  onChange={(e) => setYear(Number(e.target.value))}
                  aria-label={valueLabel("Учебный год")}
                  className={selectClass}
                >
                  {data.plans.map((p) => (
                    <option key={p.id} value={p.academicYear}>
                      {academicYearLabel(p.academicYear)}
                    </option>
                  ))}
                </select>
              )}
              {data && student && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className={secondaryButtonClass}
                >
                  {plan ? (
                    <Pencil className="size-4 text-blk-accent" />
                  ) : (
                    <Plus className="size-4 text-blk-accent" />
                  )}
                  {valueLabel(plan ? tr("admin.student_payments_modal.izmenit_plan") : tr("admin.student_payments_modal.zadat_plan"))}
                </button>
              )}
            </div>
          </div>

          {message ? (
            <p
              data-selectable
              className="py-8 text-center text-sm text-blk-muted"
            >
              {message}
            </p>
          ) : !data ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-blk-muted">
              <LoaderCircle className="size-4 animate-spin" />
              {tr("admin.payment_details_section.zagruzhaem")}
            </p>
          ) : (
            <>
              {summary && plan ? (
                <section className="flex flex-col gap-3">
                  <h3 className="text-sm font-medium">
                    {tr("admin.student_payments_modal.plan", { academicYearLabel: academicYearLabel(plan.academicYear) })}
                    {plan.comment && (
                      <span className="font-normal text-blk-muted">
                        {" "}
                        · {plan.comment}
                      </span>
                    )}
                  </h3>
                  <SummaryTiles summary={summary} />
                  <PaymentProgress value={summary.progress} />
                  {summary.lines.length > 0 && (
                    <ol className="grid gap-2 sm:grid-cols-2">
                      {summary.lines.map((l, i) => (
                        <li
                          key={l.id ?? l.dueDate}
                          className="flex items-center justify-between gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5"
                        >
                          <span
                            data-selectable
                            className="min-w-0 text-sm tabular-nums"
                          >
                            <span className="text-blk-muted">{i + 1}.</span>{" "}
                            {dayText(l.dueDate)} · {moneyText(l.amount)}
                            {l.status !== "paid" && l.covered > 0 && (
                              <span className="block text-blk-muted">
                                {tr("admin.student_payments_modal.vneseno", { moneyText: moneyText(l.covered) })}
                              </span>
                            )}
                          </span>
                          <ScheduleStatusBadge status={l.status} />
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ) : (
                <p className="rounded-xl border border-dashed border-blk-border px-4 py-6 text-center text-sm text-blk-muted">
                  {tr("admin.student_payments_modal.plan_oplaty_ne_zadan")}
                </p>
              )}

              <section className="overflow-hidden rounded-2xl border border-blk-border">
                <h3 className="border-b border-blk-border px-5 py-3 text-sm font-medium">
                  {tr("admin.student_payments_modal.cheki_i_istoriya")}
                </h3>
                {data.payments.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-blk-muted">
                    {tr("admin.student_payments_modal.chekov_poka_net")}
                  </p>
                ) : (
                  <ul>
                    {data.payments.map((p) => (
                      <PaymentRow
                        key={p.id}
                        payment={p}
                        reviewer={
                          p.reviewedBy ? data.people[p.reviewedBy] : undefined
                        }
                        onAction={setAction}
                      />
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </Modal>
      <ReviewDialogs
        action={action}
        studentName={() => name}
        onClose={() => setAction(null)}
        onDone={() => {
          setAction(null);
          changed();
        }}
      />
      {editing && student && (
        <PlanModal
          student={student}
          year={planYear}
          plan={plan}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            changed();
          }}
        />
      )}
    </>
  );
}
