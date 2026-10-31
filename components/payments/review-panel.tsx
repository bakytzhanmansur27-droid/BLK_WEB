"use client";

import { Check, ExternalLink, Inbox, X } from "lucide-react";
import { useState } from "react";
import { toastDataError } from "@/components/ui/data-error-toast";
import { selectClass } from "@/components/ui/modal";
import {
  almatyToday,
  compareGroupCodes,
  dayText,
  moneyText,
  tuitionSummary,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { openReceipt } from "@/lib/data/payments-api";
import { ReviewDialogs, type ReviewAction } from "./review-modals";
import type { PaymentsAdminData } from "./use-payments-admin";
import { fileSizeText, reviewedText } from "./ui";

/**
 * «На проверке»: чеки в ожидании, старые сверху — открыть файл,
 * «Подтвердить» (сумму можно исправить), «Отклонить» (с причиной).
 */
export function ReviewPanel({
  data,
  onChanged,
  onOpenStudent,
}: {
  data: PaymentsAdminData;
  onChanged: () => void;
  onOpenStudent: (studentId: string) => void;
}) {
  const db = useDatabase();
  const [group, setGroup] = useState("all");
  const [action, setAction] = useState<ReviewAction | null>(null);
  const student = (id: string) => db.students.find((s) => s.id === id);
  const today = almatyToday();

  const pending = data.payments
    .filter((p) => p.status === "pending")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const groups = [
    ...new Set(pending.map((p) => student(p.studentId)?.group ?? "")),
  ]
    .filter(Boolean)
    .sort(compareGroupCodes);
  const visible = pending.filter(
    (p) => group === "all" || student(p.studentId)?.group === group,
  );

  return (
    <div className="flex flex-col gap-4">
      {groups.length > 1 && (
        <div className="flex justify-end">
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            aria-label="Группа"
            className={`${selectClass} min-w-[140px]`}
          >
            <option value="all">Все группы</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </div>
      )}
      {visible.length === 0 ? (
        <section className="flex flex-col items-center gap-2 rounded-2xl border border-blk-border bg-blk-card px-5 py-14 text-center text-sm text-blk-muted">
          <Inbox className="size-6 text-blk-accent" />
          Чеков на проверке нет
        </section>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((p) => {
            const s = student(p.studentId);
            const plan = data.plans.find((x) => x.id === p.planId);
            const summary = plan
              ? tuitionSummary(
                  plan,
                  data.payments.filter((x) => x.planId === plan.id),
                  today,
                )
              : null;
            return (
              <li
                key={p.id}
                data-payment-id={p.id}
                className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-blk-border bg-blk-card px-5 py-4"
              >
                <div className="min-w-0 flex-1 basis-[220px]">
                  <button
                    type="button"
                    onClick={() => onOpenStudent(p.studentId)}
                    className="text-left font-medium hover:text-blk-accent"
                  >
                    {s?.name ?? p.studentId}
                  </button>
                  <div className="text-sm text-blk-muted">
                    {p.studentId}
                    {s && ` · ${s.group}`} · загружен{" "}
                    {reviewedText(p.createdAt)}
                  </div>
                </div>
                <div className="min-w-[150px]">
                  <div className="text-lg font-semibold tabular-nums">
                    {moneyText(p.amount)}
                  </div>
                  <div className="text-sm text-blk-muted tabular-nums">
                    оплачен {dayText(p.paidOn)}
                  </div>
                </div>
                {summary && (
                  <div className="min-w-[150px] text-sm">
                    <div className="text-blk-muted">Остаток по плану</div>
                    <div
                      className={`tabular-nums ${summary.overdueAmount ? "text-[#ff8fae]" : ""}`}
                    >
                      {moneyText(summary.remaining)}
                    </div>
                  </div>
                )}
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() =>
                      void openReceipt(p).catch((e) => toastDataError(e))
                    }
                    className="flex items-center gap-1.5 rounded-xl border border-blk-border px-3 py-2 text-sm text-[#e4e4e9] transition-colors hover:border-blk-accent/40"
                    title={`${p.fileName} · ${fileSizeText(p.sizeBytes)}`}
                  >
                    <ExternalLink className="size-4 text-blk-accent" />
                    Чек
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction({ kind: "confirm", payment: p })}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-300/10 px-3 py-2 text-sm font-medium text-emerald-300 transition-colors hover:bg-emerald-300/20"
                  >
                    <Check className="size-4" />
                    Подтвердить
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction({ kind: "reject", payment: p })}
                    className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                  >
                    <X className="size-4" />
                    Отклонить
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ReviewDialogs
        action={action}
        studentName={(id) => student(id)?.name ?? id}
        onClose={() => setAction(null)}
        onDone={() => {
          setAction(null);
          onChanged();
        }}
      />
    </div>
  );
}
