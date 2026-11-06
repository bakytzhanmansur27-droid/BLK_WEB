"use client";

import { GlassTable } from "@/components/glass/table";
import { CircleCheck, CircleX, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SkippedList, Stat } from "@/components/import/import-modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  academicYearLabel,
  dayText,
  moneyText,
  planTuitionImport,
  type TuitionPlan,
  type TuitionRawRow,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { paymentsApi, type ImportResult } from "@/lib/data/payments-api";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Filter = "all" | "errors";

/**
 * Импорт плана оплаты: предпросмотр (planTuitionImport — добавится,
 * заменится, ошибки по строкам) → запись import_tuition_plans (строки с
 * ошибками пропускаются, строку, которую не приняла база, — тоже) → отчёт.
 */
export function TuitionImportModal({
  fileName,
  rows,
  plans,
  onClose,
  onDone,
}: {
  fileName: string;
  rows: TuitionRawRow[];
  plans: Pick<TuitionPlan, "studentId" | "academicYear">[];
  onClose: () => void;
  onDone: () => void;
}) {
  const db = useDatabase();
  const [filter, setFilter] = useState<Filter>("all");
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ImportResult | null>(null);

  const checked = planTuitionImport(
    {
      students: db.students.map((s) => ({
        id: s.id,
        name: s.name,
        funding: s.funding,
        archived: !!s.archivedAt,
      })),
      plans,
    },
    rows,
  );
  const good = checked.filter((r) => !r.errors.length);
  const bad = checked.length - good.length;
  const inserts = good.filter((r) => r.action === "insert").length;
  const updates = good.length - inserts;
  const visible =
    filter === "errors" ? checked.filter((r) => r.errors.length) : checked;

  async function runImport() {
    setImporting(true);
    try {
      const result = await paymentsApi.importPlans(checked);
      setReport(result);
      toast.success(tr("admin.tuition_import_modal.import_plana_oplaty_zavershen"), {
        description:
          [
            result.added && tr("admin.tuition_import_modal.dobavleno", { added: result.added }),
            result.updated && tr("admin.tuition_import_modal.zameneno", { updated: result.updated }),
            (result.failed.length || bad) &&
              tr("admin.tuition_import_modal.propuscheno", { value: result.failed.length + bad }),
          ]
            .filter(Boolean)
            .join(", ") || tr("admin.curriculum_import_modal.bez_izmeneniy"),
      });
      onDone();
    } catch (e) {
      toastDataError(e, tr("admin.tuition_import_modal.plan_oplaty_ne_zagruzhen"));
    } finally {
      setImporting(false);
    }
  }

  if (report) {
    const skipped = [
      ...checked
        .filter((r) => r.errors.length)
        .map((r) => ({
          row: r.row,
          title: r.studentName ?? r.values["Студент (ID)"] ?? "",
          reasons: r.errors,
        })),
      ...report.failed.map((f) => ({
        row: f.row,
        title: checked.find((r) => r.row === f.row)?.studentName ?? "",
        reasons: [f.message],
      })),
    ].sort((a, b) => a.row - b.row);
    return (
      <Modal title={tr("admin.tuition_import_modal.itogi_importa_plana_oplaty")} size="lg" onClose={onClose}>
        <div className="grid grid-cols-3 gap-3 px-6 pt-5">
          <Stat
            label={tr("admin.import_modal.dobavleno_2")}
            value={report.added}
            tone="text-emerald-300"
          />
          <Stat
            label={tr("admin.tuition_import_modal.zameneno_2")}
            value={report.updated}
            tone={report.updated ? "text-amber-300" : "text-blk-muted"}
          />
          <Stat
            label={tr("admin.templates.propuscheno")}
            value={skipped.length}
            tone={skipped.length ? "text-[#ff8fae]" : "text-blk-muted"}
          />
        </div>
        {skipped.length > 0 && (
          <div className="mx-6 mt-4 max-h-[44vh] overflow-auto">
            <SkippedList items={skipped} />
          </div>
        )}
        <div className="mt-5 flex justify-end border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className={primaryButtonClass}
          >
            {tr("common.value.1e0jmys")}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={tr("admin.tuition_import_modal.import_plana_oplaty")}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <FileSpreadsheet className="size-4 shrink-0 text-blk-accent" />
          <span className="truncate">{fileName}</span>
          <span className="text-blk-muted">{tr("admin.import_modal.strok_2", { count: checked.length })}</span>
        </div>
        <div className="flex gap-1.5 text-xs">
          {(
            [
              ["all", `Все ${checked.length}`],
              ["errors", `С ошибками ${bad}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-full border px-3 py-1.5 transition-colors ${
                filter === id
                  ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                  : "border-blk-border text-[#c9c9cf] hover:text-blk-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-6 mt-3 flex flex-wrap gap-x-5 gap-y-1 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm">
        <span className="flex items-center gap-1.5 text-emerald-300">
          <CircleCheck className="size-4" />
          {tr("admin.tuition_import_modal.dobavitsya", { inserts })}
        </span>
        <span className={updates ? "text-amber-300" : "text-blk-muted"}>
          {tr("admin.tuition_import_modal.zamenitsya", { updates })}
        </span>
        <span
          className={`flex items-center gap-1.5 ${bad ? "text-[#ff8fae]" : "text-blk-muted"}`}
        >
          <CircleX className="size-4" />{tr("admin.tuition_import_modal.s_oshibkami_budut_propuscheny", { bad })}
        </span>
      </div>

      <div className="mx-6 mt-3 max-h-[42vh] overflow-auto rounded-xl border border-blk-border">
        <GlassTable scroll={false} className="w-full min-w-[680px] text-left text-xs">
          <thead className="sticky top-0 z-10 bg-blk-card">
            <tr className="border-b border-blk-border text-blk-muted">
              {[
                tr("admin.import_modal.stroka"),
                valueLabel("Статус"),
                tr("common.verify_view.student"),
                tr("admin.certificates_view.god"),
                valueLabel("Сумма"),
                valueLabel("Скидка"),
                tr("admin.tuition_import_modal.grafik"),
              ].map((h) => (
                <th key={h} className="py-2.5 pr-3 font-medium first:pl-3.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const isBad = r.errors.length > 0;
              return (
                <tr
                  key={r.row}
                  className="border-b border-blk-border/60 align-top last:border-0"
                >
                  <td className="py-2.5 pr-3 pl-3.5 text-blk-muted tabular-nums">
                    {r.row}
                  </td>
                  <td className="py-2.5 pr-3">
                    {isBad ? (
                      <span className="text-[#ff8fae]">{tr("admin.curriculum_import_modal.oshibka")}</span>
                    ) : r.action === "update" ? (
                      <span className="text-amber-300">{tr("admin.tuition_import_modal.zamenitsya_2")}</span>
                    ) : (
                      <span className="text-emerald-300">{tr("admin.curriculum_import_modal.dobavitsya")}</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div>
                      {r.studentName ?? r.values["Студент (ID)"] ?? "—"}
                    </div>
                    {isBad && (
                      <div className="mt-0.5 text-[#ff8fae]">
                        {r.errors.join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    {r.academicYear ? academicYearLabel(r.academicYear) : "—"}
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">
                    {r.total !== null ? moneyText(r.total) : "—"}
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">
                    {r.discount ? moneyText(r.discount) : "—"}
                  </td>
                  <td className="py-2.5 pr-3 text-blk-muted tabular-nums">
                    {r.schedule.length
                      ? r.schedule
                          .map(
                            (s) =>
                              `${dayText(s.dueDate)} — ${moneyText(s.amount)}`,
                          )
                          .join("; ")
                      : tr("admin.debtors_panel.bez_grafika")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </GlassTable>
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          disabled={importing}
          className={secondaryButtonClass}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          onClick={() => void runImport()}
          disabled={importing || good.length === 0}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {importing ? tr("admin.tuition_import_modal.import") : tr("admin.tuition_import_modal.importirovat", { count: good.length })}
        </button>
      </div>
    </Modal>
  );
}
