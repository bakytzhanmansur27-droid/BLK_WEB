"use client";

import { StatusBadge, type StatusTone } from "@/components/glass/status-badge";
import { type InputHTMLAttributes } from "react";
import { fieldClass } from "@/components/ui/modal";
import {
  moneyText,
  PAYMENT_STATUS_LABEL,
  SCHEDULE_STATUS_LABEL,
  type PaymentStatus,
  type ScheduleLineStatus,
  type TuitionSummary,
  formatDateTime,
} from "@/lib/data";
import { tr, intlLocale } from "@/lib/i18n";

const PAYMENT_TONE: Record<PaymentStatus, StatusTone> = {
  pending: "warning",
  confirmed: "success",
  rejected: "danger",
  annulled: "neutral",
};

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <StatusBadge tone={PAYMENT_TONE[status]}>
      {PAYMENT_STATUS_LABEL[status]}
    </StatusBadge>
  );
}

const SCHEDULE_TONE: Record<ScheduleLineStatus, StatusTone> = {
  paid: "success",
  pending: "neutral",
  overdue: "danger",
};

export function ScheduleStatusBadge({
  status,
}: {
  status: ScheduleLineStatus;
}) {
  return (
    <StatusBadge tone={SCHEDULE_TONE[status]}>
      {SCHEDULE_STATUS_LABEL[status]}
    </StatusBadge>
  );
}

/** Полоса оплаты 0…1. */
export function PaymentProgress({
  value,
  className = "",
}: {
  value: number;
  className?: string;
}) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={tr("common.admin_ui.oplacheno", { pct })}
      className={`h-2 overflow-hidden rounded-full bg-(--blk-track) ${className}`}
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-(--blk-accent-deep) to-blk-accent motion-safe:transition-[width] motion-safe:duration-500"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** «Всего / Оплачено / Остаток» — студенту и в карточке админа. */
export function SummaryTiles({
  summary,
  compact = false,
}: {
  summary: TuitionSummary;
  compact?: boolean;
}) {
  const tiles = [
    {
      label: tr("common.admin_ui.vsego"),
      value: moneyText(summary.due),
      note: summary.discount
        ? tr("common.admin_ui.skidka", { moneyText: moneyText(summary.discount) })
        : undefined,
      tone: "text-blk-text",
    },
    {
      label: tr("common.admin_ui.oplacheno_2"),
      value: moneyText(summary.paid),
      note: summary.pending
        ? tr("common.admin_ui.na_proverke", { moneyText: moneyText(summary.pending) })
        : undefined,
      tone: "text-emerald-300",
    },
    {
      label: tr("common.admin_ui.ostatok"),
      value: moneyText(summary.remaining),
      note: summary.overpaid
        ? tr("common.admin_ui.pereplata", { moneyText: moneyText(summary.overpaid) })
        : summary.overdueAmount
          ? tr("common.admin_ui.prosrocheno", { moneyText: moneyText(summary.overdueAmount) })
          : undefined,
      tone: summary.overdueAmount
        ? "text-[#ff8a94]"
        : summary.remaining
          ? "text-blk-accent"
          : "text-emerald-300",
    },
  ];
  return (
    <div className={`grid gap-2 ${compact ? "grid-cols-1" : "sm:grid-cols-3"}`}>
      {tiles.map((t) => (
        <div
          key={t.label}
          className={`rounded-2xl border border-blk-border bg-(--blk-surface) ${compact ? "flex items-baseline justify-between gap-3 px-4 py-3" : "px-4 py-3.5"}`}
        >
          <div className="text-sm text-blk-muted">{t.label}</div>
          <div className={compact ? "text-right" : ""}>
            <div
              data-selectable
              className={`font-semibold tabular-nums ${compact ? "text-lg" : "mt-1 text-xl"} ${t.tone}`}
            >
              {t.value}
            </div>
            {t.note && (
              <div
                data-selectable
                className="text-sm text-blk-muted tabular-nums"
              >
                {t.note}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Поле суммы в тенге: цифры, пробелы, запятая. */
export function MoneyInput(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode">,
) {
  return (
    <div className="relative">
      <input
        {...props}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={`${fieldClass} pr-8 tabular-nums ${props.className ?? ""}`}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-blk-muted">
        ₸
      </span>
    </div>
  );
}

/** «14,2 МБ» / «182 КБ» */
export function fileSizeText(bytes: number) {
  return bytes >= 1024 * 1024
    ? tr("common.admin_ui.mb", { toLocaleString: (bytes / 1024 / 1024).toLocaleString(intlLocale(), { maximumFractionDigits: 1 }) })
    : tr("common.admin_ui.kb", { max: Math.max(1, Math.round(bytes / 1024)) });
}

/** Дата и время по Алматы: «30.10.2026, 14:22» */
export const reviewedText = formatDateTime;
