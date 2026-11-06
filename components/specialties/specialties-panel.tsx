"use client";

import { GlassTable } from "@/components/glass/table";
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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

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
      toastDataError(e, tr("admin.specialties_panel.ne_udalos_udalit_specialnost"));
      return;
    }
    toast.success(tr("admin.specialties_panel.specialnost_udalena", { name: removed.name }), {
      action: {
        label: tr("admin.students_view.otmenit"),
        onClick: () =>
          api
            .restoreSpecialty(removed)
            .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
      },
    });
  }

  async function handleSubmit(values: SpecialtyInput) {
    try {
      if (modal?.mode === "edit") {
        await api.updateSpecialty(modal.specialty.id, values);
        toast.success(tr("admin.students_view.izmeneniya_sohraneny"), { description: values.name });
      } else {
        await api.createSpecialty(values);
        toast.success(tr("admin.specialties_panel.specialnost_dobavlena"), {
          description: [values.code, values.name].filter(Boolean).join(" · "),
        });
      }
    } catch (e) {
      toastDataError(e, tr("admin.specialties_panel.ne_udalos_sohranit_specialnost"));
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
        toast.error(tr("admin.dashboard_main.fayl_ne_podhodit_dlya_importa"), {
          description: parsed.error,
        });
      else setPendingImport({ fileName: file.name, rows: parsed.rows });
    } catch (err) {
      toast.error(tr("admin.dashboard_main.ne_udalos_prochitat_fayl"), {
        description:
          err instanceof SpreadsheetError
            ? err.message
            : tr("admin.dashboard_main.povrezhden_ili_eto_ne_tablica", { name: file.name }),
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
            placeholder={tr("admin.specialties_panel.poisk_po_kodu_nazvaniyu_ili")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value as SpecialtyLevel | "all")}
          aria-label={valueLabel("Уровень")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.specialties_panel.vse_urovni")}</option>
          {SPECIALTY_LEVELS.map((l) => (
            <option key={l}>{valueLabel(l)}</option>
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
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadSpecialtiesTemplate(db)}
            className={secondaryButtonClass}
            title={tr("admin.specialties_panel.shablon_excel_dlya_importa_specialnostey")}
          >
            <Download className="size-4 text-blk-accent" />
            {tr("admin.groups_view.shablon")}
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
            {tr("admin.curriculum_view.import_iz_excel")}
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
            {tr("admin.specialties_panel.dobavit_specialnost")}
          </button>
        </div>
      </div>

      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <GlassTable className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.value.1w5hvif")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.pcdmrf")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.z0m1aw")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.specialties_panel.srok")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-(--blk-surface)"
                >
                  <td
                    data-selectable
                    className="py-3 pr-4 pl-5 font-mono text-[#e4e4e9]"
                  >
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
                    <span className="rounded-full border border-blk-border bg-(--blk-surface) px-2.5 py-0.5 text-xs text-[#c9c9cf]">
                      {valueLabel(s.level)}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">
                    {formatDuration(s.durationMonths)}
                  </td>
                  <td className="py-3 pr-5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={tr("admin.students_view.redaktirovat", { name: s.name })}
                        onClick={() => setModal({ mode: "edit", specialty: s })}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-(--blk-surface-2) hover:text-blk-accent"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={tr("admin.rooms_view.udalit", { name: s.name })}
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
                    {valueLabel(db.specialties.length
                      ? tr("admin.specialties_panel.specialnosti_ne_naydeny")
                      : tr("admin.specialties_panel.specialnostey_poka_net_dobavte_ili"))}
                  </td>
                </tr>
              )}
            </tbody>
          </GlassTable>
      </section>

      {modal && (
        <SpecialtyModal
          key={modal.mode === "edit" ? modal.specialty.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.specialties_panel.specialnost", { name: modal.specialty.name })
              : tr("admin.specialties_panel.dobavit_specialnost")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit")}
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
