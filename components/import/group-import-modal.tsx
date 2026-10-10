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
      toast.success("Импорт групп завершён", {
        description: `Создано: ${peopleLabel("groups", result.added.length)}${
          result.skipped.length ? `, пропущено ${result.skipped.length}` : ""
        }`,
      });
    } catch (e) {
      toastDataError(e, "Группы не созданы");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      title={report ? "Итоги импорта групп" : "Импорт групп"}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      {report ? (
        <>
          <div className="grid gap-3 px-6 pt-5 sm:grid-cols-2">
            <Stat
              label="Создано групп"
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
                Созданы:{" "}
                <span className="text-blk-muted">
                  {report.added.map((a) => a.id).join(", ")}
                </span>
              </p>
            )}
            {report.skipped.length > 0 && (
              <SkippedList
                items={report.skipped.map((s) => ({
                  row: s.row,
                  title: s.id || "без названия",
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
            columns={PREVIEW_COLUMNS.groups}
          />
          <p className="mx-6 mt-3 text-xs text-blk-muted">
            Группы создаются все вместе: если база не примет хоть одну, не
            появится ни одной. Студентов добавьте импортом студентов на главной.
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
              {importing
                ? "Создаём группы…"
                : `Создать ${peopleLabel("groups", ready)}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
