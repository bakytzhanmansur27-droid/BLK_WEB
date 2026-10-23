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
      toast.success("Импорт специальностей завершён", {
        description: `Добавлено: ${result.added.length}${
          result.skipped.length ? `, пропущено ${result.skipped.length}` : ""
        }`,
      });
    } catch (e) {
      toastDataError(e, "Специальности не добавлены");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      title={report ? "Итоги импорта специальностей" : "Импорт специальностей"}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      {report ? (
        <>
          <div className="grid gap-3 px-6 pt-5 sm:grid-cols-2">
            <Stat
              label="Добавлено"
              value={report.added.length}
              tone="text-emerald-300"
            />
            <Stat
              label="Пропущено"
              value={report.skipped.length}
              tone={report.skipped.length ? "text-[#ff8fae]" : "text-blk-muted"}
            />
          </div>
          <div className="mx-6 mt-4 flex max-h-[44vh] flex-col gap-4 overflow-auto">
            {report.added.length > 0 && (
              <p className="rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm">
                Добавлены:{" "}
                <span className="text-blk-muted">
                  {report.added.map((a) => a.name).join(", ")}
                </span>
              </p>
            )}
            {report.skipped.length > 0 && (
              <SkippedList
                items={report.skipped.map((s) => ({
                  row: s.row,
                  title: s.name || "без названия",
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
                Скачать ошибки .xlsx
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={primaryButtonClass}
            >
              Готово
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
            Специальности добавляются все вместе: если база не примет хоть одну,
            не появится ни одной. Группы привяжите в разделе «Группы».
          </p>
          <div className="mt-5 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className={`${secondaryButtonClass} disabled:opacity-50`}
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={runImport}
              disabled={importing || ready === 0}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {importing && <LoaderCircle className="size-4 animate-spin" />}
              {importing ? "Добавляем…" : `Добавить: ${ready}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
