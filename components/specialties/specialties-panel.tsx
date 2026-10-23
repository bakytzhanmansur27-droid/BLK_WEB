"use client";

import {
  Download,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import {
  formatDuration,
  parseTable,
  SPECIALTY_LEVELS,
  type RawRow,
  type Specialty,
  type SpecialtyInput,
  type SpecialtyLevel,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx";
import { SpecialtyImportModal } from "@/components/import/specialty-import-modal";
import { downloadSpecialtiesTemplate } from "@/components/import/templates";
import {
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { SpecialtyModal } from "./specialty-modal";

type ModalState = { mode: "create" } | { mode: "edit"; specialty: Specialty };

/** Вкладка «Специальности»: справочник образовательных программ. */
export function SpecialtiesPanel() {
  const api = useDataApi();
  const db = useDatabase();
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<SpecialtyLevel | "all">("all");
  const [modal, setModal] = useState<ModalState | null>(null);
  const [reading, setReading] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    rows: RawRow[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const closeModal = useCallback(() => setModal(null), []);

  const departmentName = (id: string | null) =>
    db.departments.find((d) => d.id === id)?.name ?? "";
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = db.specialties.filter(
    (s) =>
      (level === "all" || s.level === level) &&
      (!normalizedQuery ||
        s.code.toLowerCase().includes(normalizedQuery) ||
        s.name.toLowerCase().includes(normalizedQuery) ||
        departmentName(s.departmentId).toLowerCase().includes(normalizedQuery)),
  );
  const hasFilters = normalizedQuery !== "" || level !== "all";

  async function remove(specialty: Specialty) {
    let removed: Specialty;
    try {
      removed = await api.deleteSpecialty(specialty.id);
    } catch (e) {
      toastDataError(e, "Не удалось удалить специальность");
      return;
    }
    toast.success(`Специальность «${removed.name}» удалена`, {
      action: {
        label: "Отменить",
        onClick: () =>
          api
            .restoreSpecialty(removed)
            .catch((e) => toastDataError(e, "Не удалось восстановить")),
      },
    });
  }

  async function handleSubmit(values: SpecialtyInput) {
    try {
      if (modal?.mode === "edit") {
        await api.updateSpecialty(modal.specialty.id, values);
        toast.success("Изменения сохранены", { description: values.name });
      } else {
        await api.createSpecialty(values);
        toast.success("Специальность добавлена", {
          description: [values.code, values.name].filter(Boolean).join(" · "),
        });
      }
    } catch (e) {
      toastDataError(e, "Не удалось сохранить специальность");
      return;
    }
    setModal(null);
  }

  /** Файл специальностей → строки по колонкам шаблона → предпросмотр. */
  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Сбрасываем, чтобы повторный выбор того же файла снова вызвал onChange
    e.target.value = "";
    if (!file || reading) return;
    setReading(true);
    try {
      const parsed = parseTable(await readSpreadsheet(file), "specialties");
      if (!parsed.ok)
        toast.error("Файл не подходит для импорта", {
          description: parsed.error,
        });
      else setPendingImport({ fileName: file.name, rows: parsed.rows });
    } catch (err) {
      toast.error("Не удалось прочитать файл", {
        description:
          err instanceof SpreadsheetError
            ? err.message
            : `«${file.name}» повреждён или это не таблица .xlsx/.csv`,
      });
    } finally {
      setReading(false);
    }
  }

  return (
    <>
      <div className="mt-7 flex flex-wrap items-center gap-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-blk-card px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по коду, названию или кафедре..."
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value as SpecialtyLevel | "all")}
          aria-label="Уровень"
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">Все уровни</option>
          {SPECIALTY_LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setLevel("all");
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            Сбросить
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadSpecialtiesTemplate(db)}
            className={secondaryButtonClass}
            title="Шаблон Excel для импорта специальностей"
          >
            <Download className="size-4 text-blk-accent" />
            Шаблон
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={reading}
            className={`${secondaryButtonClass} disabled:opacity-60`}
          >
            {reading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Upload className="size-4 text-blk-accent" />
            )}
            Импорт из Excel
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => setModal({ mode: "create" })}
            className={primaryButtonClass}
          >
            <Plus className="size-4" strokeWidth={2.5} />
            Добавить специальность
          </button>
        </div>
      </div>

      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">Код</th>
                <th className="py-3.5 pr-4 font-medium">Специальность</th>
                <th className="py-3.5 pr-4 font-medium">Уровень</th>
                <th className="py-3.5 pr-4 font-medium">Срок</th>
                <th className="py-3.5 pr-5 text-right font-medium">Действия</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-[#17171b]"
                >
                  <td className="py-3 pr-4 pl-5 font-mono text-[#e4e4e9]">
                    {s.code || <span className="text-blk-muted">—</span>}
                  </td>
                  <td className="py-3 pr-4">
                    <div className="font-medium">{s.name}</div>
                    {s.departmentId && (
                      <div className="text-xs text-blk-muted">
                        {departmentName(s.departmentId)}
                      </div>
                    )}
                  </td>
                  <td className="py-3 pr-4">
                    <span className="rounded-full border border-blk-border bg-[#17171b] px-2.5 py-0.5 text-xs text-[#c9c9cf]">
                      {s.level}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">
                    {formatDuration(s.durationMonths)}
                  </td>
                  <td className="py-3 pr-5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Редактировать ${s.name}`}
                        onClick={() => setModal({ mode: "edit", specialty: s })}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Удалить ${s.name}`}
                        onClick={() => void remove(s)}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {db.specialties.length
                      ? "Специальности не найдены"
                      : "Специальностей пока нет — добавьте или загрузите из Excel"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {modal && (
        <SpecialtyModal
          key={modal.mode === "edit" ? modal.specialty.id : "create"}
          title={
            modal.mode === "edit"
              ? `Специальность «${modal.specialty.name}»`
              : "Добавить специальность"
          }
          submitLabel={modal.mode === "edit" ? "Сохранить" : "Добавить"}
          initial={modal.mode === "edit" ? modal.specialty : undefined}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}

      {pendingImport && (
        <SpecialtyImportModal
          fileName={pendingImport.fileName}
          rows={pendingImport.rows}
          onClose={() => setPendingImport(null)}
        />
      )}
    </>
  );
}
