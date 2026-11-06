"use client";

import { Archive, ArchiveRestore, FileSpreadsheet } from "lucide-react";
import type { ReactNode } from "react";
import { buildWorkbook, XLSX_MIME, type Cell, type Sheet } from "@/lib/xlsx";
import { tr } from "@/lib/i18n";

/** Скачать книгу .xlsx: «students-2026-10-01.xlsx». */
export function downloadWorkbook(fileBase: string, sheets: Sheet[]) {
  const bytes = buildWorkbook(sheets);
  const url = URL.createObjectURL(
    new Blob([bytes.buffer as ArrayBuffer], { type: XLSX_MIME }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileBase}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Скачать таблицу (один лист) как .xlsx. */
export function downloadXlsx(
  fileBase: string,
  sheetName: string,
  header: string[],
  rows: Cell[][],
) {
  downloadWorkbook(fileBase, [{ name: sheetName, header, rows }]);
}

export const bulkButtonClass =
  "flex items-center gap-1.5 rounded-lg border border-blk-border px-3 py-1.5 text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text disabled:pointer-events-none disabled:opacity-50";

/** Компактный select для панели действий: выбор сразу применяет действие. */
export const bulkSelectClass =
  "rounded-lg border border-blk-border bg-(--blk-surface) px-2.5 py-1.5 text-sm text-[#e4e4e9] outline-none transition-colors hover:border-blk-accent/40 focus:border-blk-accent/60 disabled:opacity-50";

/**
 * Панель действий над отмеченными строками: «Выбрано: N», свои действия,
 * экспорт в Excel, архив/восстановление и «Снять выделение».
 */
export function BulkBar({
  count,
  archived,
  busy,
  onExport,
  onArchive,
  onRestore,
  onClear,
  children,
}: {
  count: number;
  /** Показан архив: вместо «В архив» — «Восстановить» */
  archived: boolean;
  busy: boolean;
  onExport: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onClear: () => void;
  /** Действия раздела: перевод, статус… */
  children?: ReactNode;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blk-accent/30 bg-blk-accent/5 px-4 py-2.5 text-sm">
      <span>
        {tr("common.bulk_bar.vybrano")}{" "}<span className="font-medium">{count}</span>
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <button
          type="button"
          onClick={onExport}
          disabled={busy}
          className={bulkButtonClass}
        >
          <FileSpreadsheet className="size-4 text-blk-accent" />
          {tr("common.bulk_bar.eksport_xlsx")}
        </button>
        {archived ? (
          <button
            type="button"
            onClick={onRestore}
            disabled={busy}
            className={bulkButtonClass}
          >
            <ArchiveRestore className="size-4 text-emerald-300" />
            {tr("common.bulk_bar.vosstanovit")}
          </button>
        ) : (
          <button
            type="button"
            onClick={onArchive}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-[#ff5c8a]/30 px-3 py-1.5 text-[#ff8fae] transition-colors hover:bg-[#ff5c8a]/10 disabled:pointer-events-none disabled:opacity-50"
          >
            <Archive className="size-4" />{tr("common.bulk_bar.v_arhiv")}
          </button>
        )}
        <button
          type="button"
          onClick={onClear}
          className="rounded-lg px-3 py-1.5 text-blk-muted transition-colors hover:text-blk-text"
        >
          {tr("common.bulk_bar.snyat_vydelenie")}
        </button>
      </div>
    </div>
  );
}

/** Переключатель «Показать архив» в панели фильтров. */
export function ArchiveToggle({
  active,
  count,
  onChange,
}: {
  active: boolean;
  count: number;
  onChange: (active: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onChange(!active)}
      className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
        active
          ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
          : "border-blk-border bg-(--blk-surface) text-[#c9c9cf] hover:border-(--blk-border-strong) hover:text-blk-text"
      }`}
    >
      <Archive className="size-4" />
      {tr("common.bulk_bar.pokazat_arhiv")}
      <span className="text-xs text-blk-muted tabular-nums">{count}</span>
    </button>
  );
}
