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
  peopleLabel,
  PREVIEW_COLUMNS,
  validateGroups,
  type GroupImportReport,
  type RawRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { RowsPreview, SkippedList, Stat } from "./import-modal";
import { downloadGroupErrors } from "./templates";
import { tr } from "@/lib/i18n";

/**
 * Импорт групп из файла: предпросмотр (validateGroups — дубли, курс,
 * куратор) → все проверенные группы создаются вместе → отчёт.
 */
export function GroupImportModal({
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
  const [report, setReport] = useState<GroupImportReport | null>(null);

  // Проверка по текущим данным; сервер повторит её перед записью
  const checked = report ? [] : validateGroups(db, rows);
  const ready = checked.filter((r) => r.input).length;

  async function runImport() {
    setImporting(true);
    try {
      const result = await api.importGroups(rows);
      setReport(result);
      toast.success(tr("admin.group_import_modal.import_grupp_zavershen"), {
        description: tr("admin.group_import_modal.sozdano", { peopleLabel: peopleLabel("groups", result.added.length), value: result.skipped.length ? tr("admin.import_modal.propuscheno", { count: result.skipped.length }) : "" }),
      });
    } catch (e) {
      toastDataError(e, tr("admin.group_import_modal.gruppy_ne_sozdany"));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      title={report ? tr("admin.group_import_modal.itogi_importa_grupp") : tr("admin.group_import_modal.import_grupp")}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      {report ? (
        <>
          <div className="grid gap-3 px-6 pt-5 sm:grid-cols-2">
            <Stat
              label={tr("admin.group_import_modal.sozdano_grupp")}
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
                {tr("admin.group_import_modal.sozdany")}{" "}
                <span className="text-blk-muted">
                  {report.added.map((a) => a.id).join(", ")}
                </span>
              </p>
            )}
            {report.skipped.length > 0 && (
              <SkippedList
                items={report.skipped.map((s) => ({
                  row: s.row,
                  title: s.id || tr("admin.group_import_modal.bez_nazvaniya"),
                  reasons: s.reasons,
                }))}
              />
            )}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
            {report.skipped.length > 0 && (
              <button
                type="button"
                onClick={() => downloadGroupErrors(report)}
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
            columns={PREVIEW_COLUMNS.groups}
          />
          <p className="mx-6 mt-3 text-xs text-blk-muted">
            {tr("admin.group_import_modal.gruppy_sozdayutsya_vse_vmeste_esli")}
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
              {importing
                ? tr("admin.group_import_modal.sozdaem_gruppy")
                : tr("admin.group_import_modal.sozdat", { peopleLabel: peopleLabel("groups", ready) })}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
