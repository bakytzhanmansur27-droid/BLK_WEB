"use client";

import {
  CopyPlus,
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
  compareGroupCodes,
  DataError,
  HOURS_PER_CREDIT,
  parseTable,
  peopleLabel,
  SEMESTERS,
  shortName,
  subjectName,
  type CurriculumInput,
  type CurriculumItem,
  type RawRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx";
import { CurriculumImportModal } from "@/components/import/curriculum-import-modal";
import { downloadCurriculumTemplate } from "@/components/import/templates";
import { Avatar } from "@/components/ui/avatar";
import {
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { toastDataError } from "@/components/ui/data-error-toast";
import { CopyCurriculumModal } from "./copy-curriculum-modal";
import { CurriculumModal } from "./curriculum-modal";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 10;

type ModalState =
  | { mode: "create"; initial: CurriculumInput }
  | { mode: "edit"; item: CurriculumItem };

export function CurriculumView() {
  const api = useDataApi();
  const db = useDatabase();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [semester, setSemester] = useState("all");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [copying, setCopying] = useState(false);

  const closeModal = useCallback(() => setModal(null), []);
  const closeCopy = useCallback(() => setCopying(false), []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    rows: RawRow[];
  } | null>(null);

  /** Файл плана → строки по колонкам шаблона → предпросмотр. */
  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Сбрасываем, чтобы повторный выбор того же файла снова вызвал onChange
    e.target.value = "";
    if (!file || reading) return;
    setReading(true);
    try {
      const parsed = parseTable(await readSpreadsheet(file), "curriculum");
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

  async function copyPlan(inputs: CurriculumInput[], source: string) {
    let created: CurriculumItem[];
    try {
      created = await api.createCurriculumItems(inputs);
    } catch (e) {
      toastDataError(e, tr("admin.curriculum_view.plan_ne_skopirovan"));
      return;
    }
    const groups = new Set(created.map((c) => c.group)).size;
    toast.success(tr("admin.curriculum_view.plan_skopirovan", { source }), {
      description: tr("admin.curriculum_view.disciplin_veduschih_naznachte_v_plane", { count: created.length, peopleLabel: peopleLabel("groups", groups) }),
      action: {
        label: tr("admin.students_view.otmenit"),
        onClick: () =>
          api
            .deleteCurriculumItems(created.map((c) => c.id))
            .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_otmenit"))),
      },
    });
    setCopying(false);
  }

  const rows = db.curriculum
    .map((c) => ({
      ...c,
      subject: subjectName(db, c.subjectId),
      teacher: db.teachers.find((t) => t.id === c.teacherId) ?? null,
    }))
    .sort(
      (a, b) =>
        compareGroupCodes(a.group, b.group) ||
        a.semester - b.semester ||
        a.subject.localeCompare(b.subject, "ru"),
    );
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = rows.filter(
    (c) =>
      (group === "all" || c.group === group) &&
      (semester === "all" || c.semester === Number(semester)) &&
      (!normalizedQuery ||
        c.subject.toLowerCase().includes(normalizedQuery) ||
        c.teacher?.name.toLowerCase().includes(normalizedQuery)),
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const hasFilters =
    normalizedQuery !== "" || group !== "all" || semester !== "all";
  const hours = filtered.reduce((a, c) => a + c.hours, 0);
  const credits = filtered.reduce((a, c) => a + c.credits, 0);
  const planned = new Set(rows.map((c) => c.group)).size;

  function resetPage<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  function openCreate() {
    // Новая строка — в план, который сейчас выбран в фильтрах
    const subject = db.subjects[0];
    setModal({
      mode: "create",
      initial: {
        group: group === "all" ? (db.groups[0]?.id ?? "") : group,
        semester: semester === "all" ? 1 : Number(semester),
        subjectId: "",
        teacherId: null,
        credits: subject?.credits ?? 5,
        hours: (subject?.credits ?? 5) * HOURS_PER_CREDIT,
        control: null,
      },
    });
  }

  async function removeItem(item: CurriculumItem) {
    let removed: CurriculumItem;
    try {
      removed = await api.deleteCurriculumItem(item.id);
    } catch (e) {
      toastDataError(e, tr("admin.curriculum_view.ne_udalos_udalit"));
      return;
    }
    toast.success(
      tr("admin.curriculum_view.ubrana_iz_plana", { subjectName: subjectName(db, removed.subjectId), group: removed.group }),
      {
        action: {
          label: tr("admin.students_view.otmenit"),
          onClick: () =>
            api
              .restoreCurriculumItem(removed)
              .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
        },
      },
    );
  }

  async function handleSubmit(values: CurriculumInput) {
    const label = tr("admin.curriculum_view.semestr", { subjectName: subjectName(db, values.subjectId), group: values.group, semester: values.semester });
    try {
      if (modal?.mode === "edit") {
        await api.updateCurriculumItem(modal.item.id, values);
        toast.success(tr("admin.students_view.izmeneniya_sohraneny"), { description: label });
      } else {
        await api.createCurriculumItem(values);
        toast.success(tr("admin.curriculum_view.disciplina_dobavlena_v_plan"), { description: label });
      }
    } catch (e) {
      if (e instanceof DataError) toast.error(e.message);
      else throw e;
      return;
    }
    setModal(null);
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("admin.sidebar.uchebnye_plany")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.curriculum_view.grupp_s_planom_iz_disciplin", { planned, count: db.groups.length, count2: rows.length })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCurriculumTemplate(db)}
            className={secondaryButtonClass}
            title={tr("admin.curriculum_view.shablon_excel_dlya_importa_uchebnogo")}
          >
            <Download className="size-4 text-blk-accent" />
            {tr("admin.dashboard_main.skachat_shablon")}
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
            onClick={() => setCopying(true)}
            disabled={rows.length === 0}
            title={
              rows.length === 0
                ? tr("admin.curriculum_view.snachala_sostavte_plan_hotya_by")
                : tr("admin.curriculum_view.discipliny_chasy_i_kredity_odnoy")
            }
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <CopyPlus className="size-4 text-blk-accent" />
            {tr("admin.copy_curriculum_modal.skopirovat_plan_iz_gruppy")}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className={primaryButtonClass}
          >
            <Plus className="size-4" strokeWidth={2.5} />
            {tr("admin.curriculum_view.dobavit_disciplinu")}
          </button>
        </div>
      </header>

      {/* Filters */}
      <section className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => resetPage(setQuery)(e.target.value)}
            placeholder={tr("admin.curriculum_view.poisk_po_discipline_ili_prepodavatelyu")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={group}
          onChange={(e) => resetPage(setGroup)(e.target.value)}
          aria-label={valueLabel("Группа")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
          {db.groups.map((g) => (
            <option key={g.id}>{g.id}</option>
          ))}
        </select>
        <select
          value={semester}
          onChange={(e) => resetPage(setSemester)(e.target.value)}
          aria-label={valueLabel("Семестр")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.copy_curriculum_modal.vse_semestry")}</option>
          {SEMESTERS.map((s) => (
            <option key={s} value={s}>
              {tr("admin.copy_curriculum_modal.semestr", { s })}
            </option>
          ))}
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setGroup("all");
              setSemester("all");
              setPage(1);
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
      </section>

      {/* Итоги выбранного плана */}
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-blk-border bg-blk-card px-4 py-2.5 text-sm">
        <span className="text-blk-muted">
          {group === "all" ? tr("admin.students_view.vse_gruppy") : group} ·{" "}
          {semester === "all" ? tr("admin.curriculum_view.vse_semestry") : tr("common.admin_curriculum_import.semestr", { semester })}
        </span>
        <span>
          {tr("admin.curriculum_view.disciplin")}{" "}<span className="font-medium">{filtered.length}</span>
        </span>
        <span>
          {tr("admin.curriculum_view.chasov")}{" "}<span className="font-medium tabular-nums">{hours}</span>
        </span>
        <span>
          {tr("admin.curriculum_view.kreditov")}{" "}<span className="font-medium tabular-nums">{credits}</span>
        </span>
      </div>

      {/* Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.value.1xeg585")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.17z28sn")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.1g1iqa1")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.1jlpaeu")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.575955")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.curriculum_view.kontrol")}</th>
                <th className="py-3.5 pr-4 font-medium">
                  {tr("admin.curriculum_modal.veduschiy_prepodavatel")}
                </th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-[#17171b]"
                >
                  <td className="py-3 pr-4 pl-5 font-medium">{c.subject}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-[#e4e4e9]">
                    {c.group}
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">{c.semester}</td>
                  <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                    {c.hours}
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                    {c.credits}
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">
                    {valueLabel(c.control) ?? <span className="text-blk-muted">—</span>}
                  </td>
                  <td className="py-3 pr-4">
                    {c.teacher ? (
                      <div className="flex items-center gap-3">
                        <Avatar seed={c.teacher.id} name={c.teacher.name} />
                        <span className="truncate text-[#e4e4e9]">
                          {shortName(c.teacher.name)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-blk-muted">{tr("admin.curriculum_modal.ne_naznachen")}</span>
                    )}
                  </td>
                  <td className="py-3 pr-5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={tr("admin.curriculum_view.redaktirovat", { subject: c.subject, group: c.group })}
                        onClick={() => setModal({ mode: "edit", item: c })}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={tr("admin.curriculum_view.udalit", { subject: c.subject, group: c.group })}
                        onClick={() => removeItem(c)}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {valueLabel(hasFilters
                      ? tr("admin.curriculum_view.v_vybrannom_plane_net_disciplin")
                      : tr("admin.curriculum_view.uchebnye_plany_poka_pusty"))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={currentPage}
          totalPages={totalPages}
          rangeStart={pageStart + 1}
          rangeEnd={pageStart + pageRows.length}
          total={filtered.length}
          onPageChange={setPage}
        />
      </section>

      {modal && (
        <CurriculumModal
          key={modal.mode === "edit" ? modal.item.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.curriculum_view.redaktirovat_disciplinu_plana")
              : tr("admin.curriculum_view.dobavit_disciplinu_v_plan")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit")}
          initial={
            modal.mode === "edit"
              ? {
                  group: modal.item.group,
                  semester: modal.item.semester,
                  subjectId: modal.item.subjectId,
                  teacherId: modal.item.teacherId,
                  hours: modal.item.hours,
                  credits: modal.item.credits,
                  control: modal.item.control,
                }
              : modal.initial
          }
          editId={modal.mode === "edit" ? modal.item.id : undefined}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}

      {pendingImport && (
        <CurriculumImportModal
          fileName={pendingImport.fileName}
          rows={pendingImport.rows}
          onClose={() => setPendingImport(null)}
        />
      )}

      {copying && (
        <CopyCurriculumModal
          initialSource={group === "all" ? null : group}
          initialSemester={semester === "all" ? null : Number(semester)}
          onClose={closeCopy}
          onSubmit={copyPlan}
        />
      )}
    </main>
  );
}
