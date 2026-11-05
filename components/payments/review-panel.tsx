"use client";

import {
  Check,
  ExternalLink,
  Inbox,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toastDataError } from "@/components/ui/data-error-toast";
import { selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { useDebounced } from "@/components/ui/use-debounced";
import { useServerPage } from "@/components/ui/use-server-page";
import { compareGroupCodes, dayText, moneyText } from "@/lib/data";
import { pageSpan } from "@/lib/data/pagination";
import { openReceipt, paymentsApi } from "@/lib/data/payments-api";
import { useDatabase } from "@/lib/data/provider";
import { ReviewDialogs, type ReviewAction } from "./review-modals";
import { fileSizeText, reviewedText } from "./ui";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * «На проверке»: чеки в ожидании, старые сверху — открыть файл,
 * «Подтвердить» (сумму можно исправить), «Отклонить» (с причиной). Список,
 * поиск и группа — на сервере (страницами); version — перечитать после записи.
 */
export function ReviewPanel({
  version,
  onChanged,
  onOpenStudent,
}: {
  version: number;
  onChanged: () => void;
  onOpenStudent: (studentId: string) => void;
}) {
  const db = useDatabase();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [action, setAction] = useState<ReviewAction | null>(null);

  const q = useDebounced(query).trim();
  const load = useCallback(
    (page: number) =>
      paymentsApi.receiptPage(
        { query: q, group: group === "all" ? null : group },
        page,
      ),
    [q, group],
  );
  const { data, error, loading, setPage } = useServerPage(load, version);
  const groups = db.groups.map((g) => g.id).sort(compareGroupCodes);
  const rows = data?.rows ?? [];
  const names = new Map(rows.map((r) => [r.payment.id, r.studentName]));

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("admin.debtors_panel.fio_ili_id_studenta")}
            aria-label={tr("admin.review_panel.poisk_cheka_po_studentu")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          aria-label={valueLabel("Группа")}
          className={`${selectClass} min-w-[140px]`}
        >
          <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </section>
      {rows.length === 0 ? (
        <section className="flex flex-col items-center gap-2 rounded-2xl border border-blk-border bg-blk-card px-5 py-14 text-center text-sm text-blk-muted">
          {error ? (
            error
          ) : !data ? (
            <span className="inline-flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin" />
              {tr("admin.review_panel.zagruzhaem_cheki")}
            </span>
          ) : (
            <>
              <Inbox className="size-6 text-blk-accent" />
              {q || group !== "all"
                ? tr("admin.review_panel.cheki_ne_naydeny")
                : tr("admin.review_panel.chekov_na_proverke_net")}
            </>
          )}
        </section>
      ) : (
        <ul
          aria-busy={loading}
          className={`flex flex-col gap-3 transition-opacity ${loading ? "opacity-60" : ""}`}
        >
          {rows.map(
            ({ payment: p, studentName, group: studentGroup, summary }) => {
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
                      {studentName}
                    </button>
                    <div data-selectable className="text-sm text-blk-muted">
                      {tr("admin.review_panel.zagruzhen", { studentId: p.studentId, studentGroup, reviewedText: reviewedText(p.createdAt) })}
                    </div>
                  </div>
                  <div className="min-w-[150px]">
                    <div
                      data-selectable
                      className="text-lg font-semibold tabular-nums"
                    >
                      {moneyText(p.amount)}
                    </div>
                    <div className="text-sm text-blk-muted tabular-nums">
                      {tr("admin.review_panel.oplachen", { dayText: dayText(p.paidOn) })}
                    </div>
                  </div>
                  {summary && (
                    <div className="min-w-[150px] text-sm">
                      <div className="text-blk-muted">{tr("admin.review_panel.ostatok_po_planu")}</div>
                      <div
                        data-selectable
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
                      {tr("admin.review_panel.chek")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAction({ kind: "confirm", payment: p })}
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-300/10 px-3 py-2 text-sm font-medium text-emerald-300 transition-colors hover:bg-emerald-300/20"
                    >
                      <Check className="size-4" />
                      {tr("admin.review_modals.podtverdit")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAction({ kind: "reject", payment: p })}
                      className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                    >
                      <X className="size-4" />
                      {tr("admin.review_modals.otklonit")}
                    </button>
                  </div>
                </li>
              );
            },
          )}
        </ul>
      )}
      {data && data.total > 0 && (
        <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
          <Pagination
            {...pageSpan(data)}
            page={data.page}
            total={data.total}
            loading={loading}
            onPageChange={setPage}
          />
        </section>
      )}
      <ReviewDialogs
        action={action}
        studentName={(id) =>
          action ? (names.get(action.payment.id) ?? id) : id
        }
        onClose={() => setAction(null)}
        onDone={() => {
          setAction(null);
          onChanged();
        }}
      />
    </div>
  );
}
