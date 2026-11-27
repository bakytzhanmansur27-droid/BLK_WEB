"use client";

import { Download } from "lucide-react";
import { fileIcon } from "@/components/ui/file-icon";
import { useOpenFile } from "@/components/ui/use-open-file";
import { formatSize, isOpaqueFileName } from "@/lib/data";
import type { AttachedFile } from "./data";
import { tr } from "@/lib/i18n";

/** Название в списке: вместо имени-кода — тип файла. Скачивается с исходным именем. */
function shownName(name: string) {
  if (!isOpaqueFileName(name)) return name;
  const ext = name.match(/\.([^.]+)$/)?.[1]?.toUpperCase() ?? "";
  return tr("common.course_attached_files.fayl", { ext }).trim();
}

/**
 * Файлы с кнопкой «Скачать»: ТЗ к заданию или файлы модуля (kind — подпись
 * перед размером, null — без неё). compact — для мобильной карточки.
 */
export function AttachedFiles({
  files,
  compact = false,
  kind = tr("common.course_attached_files.tz"),
}: {
  files: AttachedFile[];
  compact?: boolean;
  kind?: string | null;
}) {
  const openFile = useOpenFile();
  if (files.length === 0) return null;

  return (
    <ul className={`flex flex-col gap-2 ${compact ? "mt-3" : "mt-4"}`}>
      {files.map((f) => {
        const Icon = fileIcon(f.name);
        return (
          <li
            key={f.id}
            className={`flex items-center gap-3 border border-blk-border bg-(--blk-surface) ${
              compact ? "rounded-xl px-3 py-2.5" : "rounded-xl px-4 py-3"
            }`}
          >
            <Icon className="size-4 shrink-0 text-blk-accent" />
            <div className="min-w-0 flex-1">
              <div className={`truncate ${compact ? "text-xs" : "text-sm"}`}>
                {shownName(f.name)}
              </div>
              <div className="text-xs text-blk-muted">
                {kind ? `${kind} · ` : ""}
                {formatSize(f.size)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => openFile("material", f.storagePath, f.name)}
              aria-label={tr("common.course_attached_files.skachat", { name: f.name })}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg border border-blk-border text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent active:bg-blk-accent/5 ${
                compact ? "p-2" : "px-3 py-1.5 text-xs font-medium"
              }`}
            >
              <Download className={compact ? "size-4" : "size-3.5"} />
              {!compact && tr("common.student_attached_files.skachat_2")}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
