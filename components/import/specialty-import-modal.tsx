"use client";

import { Download, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  PREVIEW_COLUMNS,
  validateSpecialties,
  type RawRow,
  type SpecialtyImportReport,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { RowsPreview, SkippedList, Stat } from "./import-modal";
import { downloadSpecialtyErrors } from "./templates";
import { tr } from "@/lib/i18n";

/**
 * Импорт специальностей из файла: предпросмотр (validateSpecialties — код,
 * название, уровень, срок, кафедра) → все проверенные строки записываются
 * вместе → отчёт.
 */
export function SpecialtyImportModal({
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
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<SpecialtyImportReport | null>(null);

  // Проверка по текущим данным; при записи она повторяется по свежему снимку
  const checked = report ? [] : validateSpecialties(db, rows);
  const ready = checked.filter((r) => r.input).length;

  async function runImport() {
    setImporting(true);
    try {
      const result = await api.importSpecialties(rows);
      setReport(result);
      toast.success(tr("admin.specialty_import_modal.import_specialnostey_zavershen"), {
        description: tr("admin.specialty_import_modal.dobavleno", { count: result.added.length, value: result.skipped.length ? tr("admin.import_modal.propuscheno", { count: result.skipped.length }) : "" }),
      });
    } catch (e) {
      toastDataError(e, tr("admin.specialty_import_modal.specialnosti_ne_dobavleny"));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      title={report ? tr("admin.specialty_import_modal.itogi_importa_specialnostey") : tr("admin.specialty_import_modal.import_specialnostey")}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      {report ? (
        <>
          <div className="grid gap-3 px-6 pt-5 sm:grid-cols-2">
            <Stat
              label={tr("admin.import_modal.dobavleno_2")}
              value={report.added.length}
              tone="text-emerald-300"
            />
            <Stat
              label={tr("admin.templates.propuscheno")}
              value={report.skipped.length}
              tone={report.skipped.length ? "text-[#ff8fae]" : "text-blk-muted"}
            />
          </div>
          <div className="mx-6 mt-4 flex max-h-[44vh] flex-col gap-4 overflow-auto">
            {report.added.length > 0 && (
              <p className="rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm">
                {tr("admin.specialty_import_modal.dobavleny")}{" "}
                <span className="text-blk-muted">
                  {report.added.map((a) => a.name).join(", ")}
                </span>
              </p>
            )}
            {report.skipped.length > 0 && (
              <SkippedList
                items={report.skipped.map((s) => ({
                  row: s.row,
                  title: s.name || tr("admin.group_import_modal.bez_nazvaniya"),
                  reasons: s.reasons,
                }))}
              />
            )}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
            {report.skipped.length > 0 && (
              <button
                type="button"
                onClick={() => downloadSpecialtyErrors(report)}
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
        </>
      ) : (
        <>
          <RowsPreview
            fileName={fileName}
            checked={checked}
            columns={PREVIEW_COLUMNS.specialties}
          />
          <p className="mx-6 mt-3 text-xs text-blk-muted">
            {tr("admin.specialty_import_modal.specialnosti_dobavlyayutsya_vse_vmeste_e")}
          </p>
          <div className="mt-5 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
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
              disabled={importing || ready === 0}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {importing && <LoaderCircle className="size-4 animate-spin" />}
              {importing ? tr("admin.specialty_import_modal.dobavlyaem") : tr("admin.specialty_import_modal.dobavit", { ready })}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
