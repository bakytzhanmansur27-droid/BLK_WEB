"use client";

import { FileSpreadsheet, LoaderCircle, Search, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { downloadXlsx } from "@/components/ui/bulk-bar";
import { toastDataError } from "@/components/ui/data-error-toast";
import { secondaryButtonClass, selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import {
  academicYearLabel,
  almatyToday,
  compareGroupCodes,
  dayText,
  debtorRows,
  moneyText,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { usePaymentsAdmin } from "./use-payments-admin";
import { MoneyInput, PaymentProgress } from "./ui";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 15;

/**
 * «Должники»: планы учебного года с остатком — сначала с самой давней
 * просрочкой. Фильтры: группа, только с просрочкой, остаток от суммы,
 * поиск; «Скачать Excel» (в журнал — log_export('payments')).
 */
export function DebtorsPanel({
  year,
  version,
  onOpenStudent,
}: {
  year: number;
  version: number;
  onOpenStudent: (studentId: string) => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const { data, message } = usePaymentsAdmin(version);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [minLeft, setMinLeft] = useState("");
  const [page, setPage] = useState(1);
  const today = almatyToday();

  const rows = useMemo(
    () =>
      debtorRows(
        data?.plans ?? [],
        data?.payments ?? [],
        db.students.map((s) => ({ id: s.id, name: s.name, group: s.group })),
        year,
        today,
      ),
    [data, db.students, year, today],
  );
  const groups = [...new Set(rows.map((r) => r.group))]
    .filter(Boolean)
    .sort(compareGroupCodes);
  const min = Number(minLeft.replace(/[^\d]/g, "")) || 0;
  // Фильтр — по отложенному значению: ввод не ждёт пересчёта таблицы
  const q = useDeferredValue(query).trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (group === "all" || r.group === group) &&
      (!overdueOnly || r.overdueDays > 0) &&
      r.summary.remaining >= min &&
      (!q ||
        r.name.toLowerCase().includes(q) ||
        r.studentId.toLowerCase().includes(q)),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(start, start + PAGE_SIZE);
  const totals = filtered.reduce(
    (acc, r) => ({
      left: acc.left + r.summary.remaining,
      overdue: acc.overdue + r.summary.overdueAmount,
    }),
    { left: 0, overdue: 0 },
  );
  const hasFilters = q !== "" || group !== "all" || overdueOnly || min > 0;
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  async function exportExcel() {
    downloadXlsx(
      tr("admin.debtors_panel.dolzhniki", { academicYearLabel: academicYearLabel(year), today }),
      tr("admin.debtors_panel.dolzhniki_2"),
      [
        "ID",
        tr("common.verify_view.student"),
        "Группа",
        tr("admin.debtors_panel.k_oplate"),
        tr("admin.debtors_panel.oplacheno"),
        tr("admin.debtors_panel.ostatok"),
        tr("admin.debtors_panel.prosrocheno"),
        tr("admin.debtors_panel.dney_prosrochki"),
        tr("admin.debtors_panel.sleduyuschiy_platezh"),
        tr("admin.debtors_panel.summa_platezha"),
      ],
      filtered.map((r) => [
        r.studentId,
        r.name,
        r.group,
        r.summary.due,
        r.summary.paid,
        r.summary.remaining,
        r.summary.overdueAmount,
        r.overdueDays || "",
        r.summary.next ? dayText(r.summary.next.dueDate) : "",
        r.summary.next?.left ?? "",
      ]),
    );
    try {
      await api.logExport(
        "payments",
        filtered.map((r) => r.studentId),
      );
    } catch (e) {
      toastDataError(e);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => reset(setQuery)(e.target.value)}
            placeholder={tr("admin.debtors_panel.fio_ili_id_studenta")}
            aria-label={tr("admin.debtors_panel.poisk_dolzhnika")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={group}
          onChange={(e) => reset(setGroup)(e.target.value)}
          aria-label={valueLabel("Группа")}
          className={`${selectClass} min-w-[130px]`}
        >
          <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <div className="w-[170px]">
          <MoneyInput
            value={minLeft}
            onChange={(e) => reset(setMinLeft)(e.target.value)}
            placeholder={tr("admin.debtors_panel.ostatok_ot")}
            aria-label={tr("admin.debtors_panel.ostatok_ot_2")}
          />
        </div>
        <label className="flex items-center gap-2 rounded-xl px-2 py-2 text-sm">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => reset(setOverdueOnly)(e.target.checked)}
            className="size-4 accent-[var(--color-blk-accent)]"
          />
          {tr("admin.debtors_panel.tolko_s_prosrochkoy")}
        </label>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setGroup("all");
              setOverdueOnly(false);
              setMinLeft("");
              setPage(1);
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
        <button
          type="button"
          onClick={() => void exportExcel()}
          disabled={!filtered.length}
          className={`${secondaryButtonClass} disabled:opacity-50 sm:ml-auto`}
        >
          <FileSpreadsheet className="size-4 text-blk-accent" />
          {tr("common.value.txtck0")}
        </button>
      </section>

      <p className="px-1 text-sm text-blk-muted">
        {tr("admin.debtors_panel.dolzhnikov_ostatok", { count: filtered.length })}{" "}
        <span data-selectable className="text-blk-text tabular-nums">
          {moneyText(totals.left)}
        </span>
        {totals.overdue > 0 && (
          <>
            {" "}{tr("admin.debtors_panel.prosrocheno_2")}{" "}
            <span data-selectable className="text-[#ff8fae] tabular-nums">
              {moneyText(totals.overdue)}
            </span>
          </>
        )}
      </p>

      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.verify_view.student")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.17z28sn")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.admin_ui.ostatok")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.blink_screen.prosrocheno")}</th>
                <th className="py-3.5 pr-5 font-medium">{tr("admin.debtors_panel.sleduyuschiy_platezh")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => (
                <tr
                  key={r.studentId}
                  onClick={() => onOpenStudent(r.studentId)}
                  className="cursor-pointer border-b border-blk-border/70 align-top transition-colors last:border-0 hover:bg-[#17171b]"
                >
                  <td className="py-3 pr-4 pl-5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenStudent(r.studentId);
                      }}
                      className="text-left font-medium hover:text-blk-accent"
                    >
                      {r.name}
                    </button>
                    <div data-selectable className="text-xs text-blk-muted">
                      {r.studentId}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">{r.group}</td>
                  <td className="py-3 pr-4">
                    <div data-selectable className="tabular-nums">
                      {moneyText(r.summary.remaining)}
                    </div>
                    <PaymentProgress
                      value={r.summary.progress}
                      className="mt-1.5 w-28"
                    />
                  </td>
                  <td className="py-3 pr-4 tabular-nums">
                    {r.overdueDays > 0 ? (
                      <span data-selectable className="text-[#ff8fae]">
                        {moneyText(r.summary.overdueAmount)}
                        <span className="block text-xs">
                          {tr("admin.debtors_panel.dn", { overdueDays: r.overdueDays })}
                        </span>
                      </span>
                    ) : (
                      <span className="text-blk-muted">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-5 tabular-nums">
                    {r.summary.next ? (
                      <>
                        {dayText(r.summary.next.dueDate)}
                        <span
                          data-selectable
                          className="block text-xs text-blk-muted"
                        >
                          {moneyText(r.summary.next.left)}
                        </span>
                      </>
                    ) : (
                      <span className="text-blk-muted">{tr("admin.debtors_panel.bez_grafika")}</span>
                    )}
                  </td>
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {message ? (
                      message
                    ) : !data ? (
                      <span className="inline-flex items-center gap-2">
                        <LoaderCircle className="size-4 animate-spin" />
                        {tr("admin.debtors_panel.schitaem_ostatki")}
                      </span>
                    ) : rows.length ? (
                      tr("admin.debtors_panel.nikogo_ne_naydeno")
                    ) : (
                      tr("admin.debtors_panel.dolzhnikov_net")
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={currentPage}
          totalPages={totalPages}
          rangeStart={start + 1}
          rangeEnd={start + pageRows.length}
          total={filtered.length}
          onPageChange={setPage}
        />
      </section>
    </div>
  );
}
