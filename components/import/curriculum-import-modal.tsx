"use client";

import { GlassTable } from "@/components/glass/table";
import {
  CircleCheck,
  CircleX,
  Download,
  FileSpreadsheet,
  FolderPlus,
  LoaderCircle,
} from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  planCurriculum,
  shortName,
  type CurriculumImportReport,
  type CurriculumImportRow,
  type RawRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { SkippedList, Stat } from "./import-modal";
import { downloadCurriculumErrors } from "./templates";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Filter = "all" | "errors";

/** Статус строки предпросмотра: текст и цвет. */
function rowStatus(r: CurriculumImportRow) {
  if (r.errors.length) return { text: tr("admin.curriculum_import_modal.oshibka"), tone: "text-[#ff8a94]" };
  if (r.action === "update")
    return { text: tr("admin.curriculum_import_modal.obnovitsya"), tone: "text-amber-300" };
  if (r.action === "same")
    return { text: tr("admin.curriculum_import_modal.bez_izmeneniy"), tone: "text-blk-muted" };
  return { text: tr("admin.curriculum_import_modal.dobavitsya"), tone: "text-emerald-300" };
}

/**
 * Импорт учебного плана из файла: предпросмотр (planCurriculum — что
 * добавится, обновится, какие дисциплины будут созданы, ошибки по строкам)
 * → запись api.importCurriculum (строки с ошибками пропускаются, остальные
 * записываются) → отчёт.
 */
export function CurriculumImportModal({
  fileName,
  rows,
  onClose,
}: {
  fileName: string;
  rows: RawRow[];
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const [filter, setFilter] = useState<Filter>("all");
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<CurriculumImportReport | null>(null);

  // Проверка по текущим данным; при записи она повторяется по свежему снимку
  const plan = planCurriculum(db, rows);
  const changes =
    plan.insert.length + plan.update.length + plan.newSubjects.length;
  const visible =
    filter === "errors" ? plan.rows.filter((r) => r.errors.length) : plan.rows;
  const teacherName = (id: string | null) => {
    const t = id ? db.teachers.find((x) => x.id === id) : null;
    return t ? shortName(t.name) : null;
  };

  async function runImport() {
    setImporting(true);
    try {
      const result = await api.importCurriculum(rows);
      setReport(result);
      const parts = [
        result.inserted && tr("admin.curriculum_import_modal.dobavleno", { inserted: result.inserted }),
        result.updated && tr("admin.curriculum_import_modal.obnovleno", { updated: result.updated }),
        result.subjects.length && tr("admin.curriculum_import_modal.novyh_disciplin", { count: result.subjects.length }),
        result.skipped.length && tr("admin.curriculum_import_modal.propuscheno", { count: result.skipped.length }),
      ].filter(Boolean);
      toast.success(tr("admin.curriculum_import_modal.import_uchebnogo_plana_zavershen"), {
        description: parts.join(", ") || tr("admin.curriculum_import_modal.bez_izmeneniy"),
      });
    } catch (e) {
      toastDataError(e, tr("admin.curriculum_import_modal.uchebnyy_plan_ne_zagruzhen"));
    } finally {
      setImporting(false);
    }
  }

  if (report)
    return (
      <Modal
        title={tr("admin.curriculum_import_modal.itogi_importa_uchebnogo_plana")}
        size="lg"
        closeOnBackdrop={false}
        onClose={onClose}
      >
        <div className="grid grid-cols-2 gap-3 px-6 pt-5 sm:grid-cols-4">
          <Stat
            label={tr("admin.import_modal.dobavleno_2")}
            value={report.inserted}
            tone="text-emerald-300"
          />
          <Stat
            label={tr("admin.curriculum_import_modal.obnovleno_2")}
            value={report.updated}
            tone={report.updated ? "text-amber-300" : "text-blk-muted"}
          />
          <Stat
            label={tr("admin.curriculum_import_modal.novyh_disciplin_2")}
            value={report.subjects.length}
            tone={report.subjects.length ? "text-blk-accent" : "text-blk-muted"}
          />
          <Stat
            label={tr("admin.templates.propuscheno")}
            value={report.skipped.length}
            tone={report.skipped.length ? "text-[#ff8a94]" : "text-blk-muted"}
          />
        </div>
        <div className="mx-6 mt-4 flex max-h-[44vh] flex-col gap-4 overflow-auto">
          {report.subjects.length > 0 && (
            <p className="rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm">
              {tr("admin.curriculum_import_modal.sozdany_discipliny")}{" "}
              <span className="text-blk-muted">
                {report.subjects.join(", ")}
              </span>
            </p>
          )}
          {report.skipped.length > 0 && <SkippedList items={report.skipped} />}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
          {report.skipped.length > 0 && (
            <button
              type="button"
              onClick={() => downloadCurriculumErrors(report)}
              className={secondaryButtonClass}
            >
              <Download className="size-4 text-blk-accent" />
              {tr("admin.import_modal.skachat_oshibki_xlsx")}
            </button>
          )}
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

  return (
    <Modal
      title={tr("admin.curriculum_import_modal.import_uchebnogo_plana")}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <FileSpreadsheet className="size-4 shrink-0 text-blk-accent" />
          <span className="truncate">{fileName}</span>
          <span className="text-blk-muted">{tr("admin.import_modal.strok_2", { count: plan.rows.length })}</span>
        </div>
        <div className="flex gap-1.5 text-xs">
          {(
            [
              ["all", `Все ${plan.rows.length}`],
              ["errors", `С ошибками ${plan.skipped}`],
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
          {tr("admin.curriculum_import_modal.dobavitsya_2", { count: plan.insert.length })}
        </span>
        <span
          className={plan.update.length ? "text-amber-300" : "text-blk-muted"}
        >
          {tr("admin.curriculum_import_modal.obnovitsya_2", { count: plan.update.length })}
        </span>
        <span className="text-blk-muted">{tr("admin.curriculum_import_modal.bez_izmeneniy_2", { same: plan.same })}</span>
        <span
          className={`flex items-center gap-1.5 ${plan.skipped ? "text-[#ff8a94]" : "text-blk-muted"}`}
        >
          <CircleX className="size-4" />{tr("admin.curriculum_import_modal.s_oshibkami_budut_propuscheny", { skipped: plan.skipped })}
        </span>
      </div>

      {plan.newSubjects.length > 0 && (
        <section className="mx-6 mt-3 rounded-xl border border-blk-accent/30 bg-blk-accent/[0.05] px-3.5 py-3 text-sm">
          <span className="flex items-center gap-1.5 font-medium">
            <FolderPlus className="size-4 text-blk-accent" />
            {tr("admin.curriculum_import_modal.budut_sozdany_discipliny", { count: plan.newSubjects.length })}
          </span>
          <p className="mt-1.5 text-xs">
            {plan.newSubjects.map((s) => s.name).join(", ")}
          </p>
          <p className="mt-1 text-xs text-blk-muted">
            {tr("admin.curriculum_import_modal.ih_net_v_spravochnike_poyavyatsya")}
          </p>
        </section>
      )}

      <div className="mx-6 mt-3 max-h-[42vh] overflow-auto rounded-xl border border-blk-border">
        <GlassTable scroll={false} className="w-full min-w-[720px] text-left text-xs">
          <thead className="sticky top-0 z-10 bg-blk-card">
            <tr className="border-b border-blk-border text-blk-muted">
              {[
                tr("admin.import_modal.stroka"),
                valueLabel("Статус"),
                valueLabel("Группа"),
                tr("admin.curriculum_import_modal.sem"),
                valueLabel("Дисциплина"),
                tr("admin.curriculum_import_modal.kredity_chasy"),
                tr("admin.curriculum_view.kontrol"),
                valueLabel("Преподаватель"),
              ].map((h) => (
                <th key={h} className="py-2.5 pr-3 font-medium first:pl-3.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const status = rowStatus(r);
              const bad = r.errors.length > 0;
              const notes = bad ? r.errors : r.changes;
              const c = r.input;
              const cell = (value: string | number | null | undefined) =>
                value === null || value === undefined || value === "" ? (
                  <span className="text-blk-muted">—</span>
                ) : (
                  value
                );
              return (
                <Fragment key={r.row}>
                  <tr
                    className={`align-top ${bad ? "bg-[#ff5c6c]/[0.06]" : notes.length ? "bg-amber-300/[0.04]" : "border-b border-blk-border/70 last:border-0"}`}
                  >
                    <td className="py-2 pr-3 pl-3.5 text-blk-muted tabular-nums">
                      {r.row}
                    </td>
                    <td
                      className={`py-2 pr-3 whitespace-nowrap ${status.tone}`}
                    >
                      {status.text}
                    </td>
                    <td className="py-2 pr-3">
                      {cell(c?.group ?? r.values["Группа"])}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {cell(c?.semester ?? r.values["Семестр"])}
                    </td>
                    <td className="max-w-[220px] py-2 pr-3 text-[#e4e4e9]">
                      <span
                        className="block truncate"
                        title={r.values["Дисциплина"]}
                      >
                        {cell(r.values["Дисциплина"])}
                      </span>
                      {r.newSubject && !bad && (
                        <span className="mt-1 inline-flex rounded-full border border-blk-accent/40 bg-blk-accent/10 px-2 py-0.5 text-[11px] text-blk-accent">
                          {tr("admin.curriculum_import_modal.budet_sozdana")}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                      {c ? (
                        <>
                          {c.credits}
                          <span className="text-blk-muted"> / {c.hours}</span>
                        </>
                      ) : (
                        cell(
                          [r.values["Кредиты"], r.values["Часы"]]
                            .filter(Boolean)
                            .join(" / "),
                        )
                      )}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {cell(c ? c.control : r.values["Форма контроля"])}
                    </td>
                    <td className="max-w-[160px] truncate py-2 pr-3.5 text-[#e4e4e9]">
                      {cell(
                        c
                          ? teacherName(c.teacherId)
                          : r.values["Преподаватель"],
                      )}
                    </td>
                  </tr>
                  {notes.length > 0 && (
                    // Причины и изменения — на всю ширину под строкой
                    <tr
                      className={`border-b border-blk-border/70 last:border-0 ${bad ? "bg-[#ff5c6c]/[0.06]" : "bg-amber-300/[0.04]"}`}
                    >
                      <td />
                      <td
                        colSpan={7}
                        className={`pt-0 pr-3.5 pb-2.5 ${bad ? "text-[#ff8a94]" : "text-amber-300"}`}
                      >
                        {notes.join(" · ")}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} className="py-10 text-center text-blk-muted">
                  {tr("admin.curriculum_import_modal.oshibok_net")}
                </td>
              </tr>
            )}
          </tbody>
        </GlassTable>
      </div>

      <p className="mx-6 mt-3 text-xs text-blk-muted">
        {tr("admin.curriculum_import_modal.stroki_s_oshibkami_propuskayutsya_ostaln")}
      </p>

      <div className="mt-4 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          disabled={importing}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          onClick={runImport}
          disabled={importing || changes === 0}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {importing && <LoaderCircle className="size-4 animate-spin" />}
          {importing
            ? tr("admin.curriculum_import_modal.sohranyaem")
            : changes === 0
              ? tr("admin.curriculum_import_modal.nechego_menyat")
              : tr("admin.curriculum_import_modal.sohranit", { value: plan.insert.length + plan.update.length })}
        </button>
      </div>
    </Modal>
  );
}
