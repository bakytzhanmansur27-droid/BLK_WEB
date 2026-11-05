"use client";

import {
  Download,
  FileUp,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { downloadTuitionTemplate } from "@/components/import/templates";
import { toastDataError } from "@/components/ui/data-error-toast";
import { secondaryButtonClass, selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { useDebounced } from "@/components/ui/use-debounced";
import { useServerPage } from "@/components/ui/use-server-page";
import {
  compareGroupCodes,
  dayText,
  moneyText,
  parseTuitionTable,
  type TuitionPlan,
  type TuitionRawRow,
} from "@/lib/data";
import { pageSpan } from "@/lib/data/pagination";
import { paymentsApi } from "@/lib/data/payments-api";
import type { PlanListRow, PlanShow } from "@/lib/data/payments-list";
import { useDatabase } from "@/lib/data/provider";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx";
import { ApplyGroupModal } from "./apply-group-modal";
import { PlanModal } from "./plan-modal";
import { TuitionImportModal } from "./tuition-import-modal";
import { PaymentProgress } from "./ui";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type PlanKeys = Pick<TuitionPlan, "studentId" | "academicYear">[];

/**
 * «Планы»: студенты на платной основе (и все, у кого есть план на год) —
 * сумма, оплачено, остаток, ближайший платёж; «Задать» / «Изменить»,
 * «Применить к группе», шаблон и импорт из Excel. Список, поиск и фильтры — на
 * сервере (страницами); version — перечитать после записи.
 */
export function PlansPanel({
  year,
  version,
  withoutPlan,
  onChanged,
  onOpenStudent,
}: {
  year: number;
  version: number;
  /** Студентов на платной основе без плана на год (итоги базы) */
  withoutPlan: number;
  onChanged: () => void;
  /** Карточка оплаты студента (история чеков) */
  onOpenStudent?: (studentId: string) => void;
}) {
  const db = useDatabase();
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [show, setShow] = useState<PlanShow>("all");
  const [editing, setEditing] = useState<PlanListRow | null>(null);
  const [applying, setApplying] = useState<PlanKeys | null>(null);
  const [importing, setImporting] = useState<{
    fileName: string;
    rows: TuitionRawRow[];
    plans: PlanKeys;
  } | null>(null);
  const [keysPending, setKeysPending] = useState(false);

  const q = useDebounced(query).trim();
  const load = useCallback(
    (page: number) =>
      paymentsApi.planPage(
        { year, query: q, group: group === "all" ? null : group, show },
        page,
      ),
    [year, q, group, show],
  );
  const { data, error, loading, setPage } = useServerPage(load, version);
  const groups = db.groups.map((g) => g.id).sort(compareGroupCodes);
  const pageRows = data?.rows ?? [];
  const hasFilters = q !== "" || group !== "all" || show !== "all";

  /** Кто уже с планом: все пары «студент × год» — перед окном, не со списком. */
  async function withPlanKeys(open: (plans: PlanKeys) => void) {
    setKeysPending(true);
    try {
      open(await paymentsApi.planKeys());
    } catch (e) {
      toastDataError(e);
    } finally {
      setKeysPending(false);
    }
  }

  async function onFile(file: File) {
    try {
      const parsed = parseTuitionTable(await readSpreadsheet(file));
      if (!parsed.ok) return toast.error(parsed.error);
      await withPlanKeys((plans) =>
        setImporting({ fileName: file.name, rows: parsed.rows, plans }),
      );
    } catch (e) {
      toast.error(
        e instanceof SpreadsheetError ? e.message : tr("admin.dashboard_main.ne_udalos_prochitat_fayl"),
      );
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("admin.debtors_panel.fio_ili_id_studenta")}
            aria-label={tr("admin.plans_panel.poisk_studenta")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          aria-label={valueLabel("Группа")}
          className={`${selectClass} min-w-[130px]`}
        >
          <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select
          value={show}
          onChange={(e) => setShow(e.target.value as PlanShow)}
          aria-label={tr("admin.plans_panel.pokazat")}
          className={`${selectClass} min-w-[150px]`}
        >
          <option value="all">{tr("admin.notifications_view.vse")}</option>
          <option value="noplan">{tr("admin.plans_panel.bez_plana")}</option>
          <option value="debt">{tr("admin.plans_panel.s_ostatkom")}</option>
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setGroup("all");
              setShow("all");
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
        <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          <button
            type="button"
            onClick={() => void withPlanKeys(setApplying)}
            disabled={keysPending}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <Users className="size-4 text-blk-accent" />
            {tr("admin.plans_panel.primenit_k_gruppe")}
          </button>
          <button
            type="button"
            onClick={() => downloadTuitionTemplate(db, year)}
            className={secondaryButtonClass}
          >
            <Download className="size-4 text-blk-accent" />
            {tr("admin.groups_view.shablon")}
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={keysPending}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <FileUp className="size-4 text-blk-accent" />
            {tr("admin.curriculum_view.import_iz_excel")}
          </button>
        </div>
      </section>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.csv"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onFile(file);
        }}
      />

      {withoutPlan > 0 && (
        <p className="rounded-2xl border border-amber-300/25 bg-amber-300/5 px-4 py-3 text-sm text-amber-300">
          {tr("admin.plans_panel.bez_plana_na_etot_god", { withoutPlan })}{" "}
          {valueLabel(withoutPlan === 1 ? tr("common.role_gate.student") : tr("common.admin_import.studentov"))}{" "}{tr("admin.plans_panel.na_platnoy_osnove_oni_vidyat")}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div
          className={`overflow-x-auto transition-opacity ${loading && data ? "opacity-60" : ""}`}
          aria-busy={loading}
        >
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.verify_view.student")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.17z28sn")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.plans_panel.k_oplate")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.admin_ui.oplacheno_2")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.admin_ui.ostatok")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.plans_panel.blizhayshiy_platezh")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.plans_panel.plan")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => {
                const { student: s, plan, summary } = row;
                return (
                  <tr
                    key={s.id}
                    className="border-b border-blk-border/70 align-top transition-colors last:border-0 hover:bg-[#17171b]"
                  >
                    <td className="py-3 pr-4 pl-5">
                      {onOpenStudent ? (
                        <button
                          type="button"
                          onClick={() => onOpenStudent(s.id)}
                          className="text-left font-medium hover:text-blk-accent"
                        >
                          {s.name}
                        </button>
                      ) : (
                        <div className="font-medium">{s.name}</div>
                      )}
                      <div data-selectable className="text-xs text-blk-muted">
                        {s.id}
                        {s.funding !== "Платное" &&
                          ` · ${valueLabel(s.funding ?? tr("admin.plans_panel.osnova_ne_ukazana"))}`}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-[#e4e4e9]">{s.group}</td>
                    {summary && plan ? (
                      <>
                        <td data-selectable className="py-3 pr-4 tabular-nums">
                          {moneyText(summary.due)}
                          {summary.discount > 0 && (
                            <div className="text-xs text-blk-muted">
                              {tr("common.admin_ui.skidka", { moneyText: moneyText(summary.discount) })}
                            </div>
                          )}
                        </td>
                        <td
                          data-selectable
                          className="py-3 pr-4 text-emerald-300 tabular-nums"
                        >
                          {moneyText(summary.paid)}
                        </td>
                        <td className="py-3 pr-4">
                          <div
                            data-selectable
                            className={`tabular-nums ${summary.overdueAmount ? "text-[#ff8fae]" : summary.remaining ? "" : "text-emerald-300"}`}
                          >
                            {moneyText(summary.remaining)}
                          </div>
                          <PaymentProgress
                            value={summary.progress}
                            className="mt-1.5 w-28"
                          />
                        </td>
                        <td className="py-3 pr-4 tabular-nums">
                          {summary.next ? (
                            <span
                              data-selectable
                              className={
                                summary.next.status === "overdue"
                                  ? "text-[#ff8fae]"
                                  : ""
                              }
                            >
                              {dayText(summary.next.dueDate)} ·{" "}
                              {moneyText(summary.next.left)}
                            </span>
                          ) : (
                            <span className="text-blk-muted">
                              {valueLabel(plan.schedule.length
                                ? tr("admin.plans_panel.vse_oplacheno")
                                : tr("admin.debtors_panel.bez_grafika"))}
                            </span>
                          )}
                        </td>
                      </>
                    ) : (
                      <td colSpan={4} className="py-3 pr-4 text-blk-muted">
                        {tr("admin.plans_panel.plan_na_etot_god_ne")}
                      </td>
                    )}
                    <td className="py-3 pr-5 text-right">
                      <button
                        type="button"
                        onClick={() => setEditing(row)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                          plan
                            ? "text-blk-muted hover:bg-[#1f1f24] hover:text-blk-accent"
                            : "text-blk-accent hover:bg-blk-accent/10"
                        }`}
                        aria-label={tr("admin.plans_panel.plan_2", { value: valueLabel(plan ? tr("admin.plans_panel.izmenit") : tr("admin.plans_panel.zadat")), name: s.name })}
                      >
                        {plan ? (
                          <Pencil className="size-4" />
                        ) : (
                          <Plus className="size-4" />
                        )}
                        {valueLabel(plan ? tr("admin.plans_panel.izmenit") : tr("admin.plans_panel.zadat"))}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {error ? (
                      error
                    ) : !data ? (
                      <span className="inline-flex items-center gap-2">
                        <LoaderCircle className="size-4 animate-spin" />
                        {tr("admin.plans_panel.zagruzhaem_plany")}
                      </span>
                    ) : hasFilters ? (
                      tr("admin.debtors_panel.nikogo_ne_naydeno")
                    ) : (
                      tr("admin.plans_panel.studentov_na_platnoy_osnove_net")
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {data && (
          <Pagination
            {...pageSpan(data)}
            page={data.page}
            total={data.total}
            loading={loading}
            onPageChange={setPage}
          />
        )}
      </section>

      {editing && (
        <PlanModal
          student={editing.student}
          year={year}
          plan={editing.plan}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
      {applying && (
        <ApplyGroupModal
          year={year}
          group={group === "all" ? null : group}
          plans={applying}
          onClose={() => setApplying(null)}
          onSaved={() => {
            setApplying(null);
            onChanged();
          }}
        />
      )}
      {importing && (
        <TuitionImportModal
          fileName={importing.fileName}
          rows={importing.rows}
          plans={importing.plans}
          onClose={() => setImporting(null)}
          onDone={onChanged}
        />
      )}
    </div>
  );
}
