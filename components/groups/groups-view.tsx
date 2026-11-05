"use client";

import {
  Crown,
  Download,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { toast } from "sonner";
import {
  compareGroupCodes,
  COURSES,
  DataError,
  groupLine,
  groupView,
  parseTable,
  shortName,
  type Group,
  type GroupInput,
  type RawRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx";
import { GroupImportModal } from "@/components/import/group-import-modal";
import { downloadGroupsTemplate } from "@/components/import/templates";
import { Avatar } from "@/components/ui/avatar";
import {
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { toastDataError } from "@/components/ui/data-error-toast";
import { GroupCard } from "./group-card";
import { GroupModal } from "./group-modal";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 10;

type ModalState = { mode: "create" } | { mode: "edit"; group: Group };

/** Цвет полосы посещаемости: как пороги в отчётах преподавателя. */
function attendanceColor(percent: number) {
  if (percent >= 85) return "bg-emerald-300";
  if (percent >= 70) return "bg-amber-300";
  return "bg-[#ff5c8a]";
}

export function GroupsView() {
  const api = useDataApi();
  const db = useDatabase();
  const [query, setQuery] = useState("");
  const [course, setCourse] = useState("all");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    rows: RawRow[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const closeModal = useCallback(() => setModal(null), []);
  const closeCard = useCallback(() => setOpenId(null), []);

  const groups = db.groups
    .map((g) => groupView(db, g))
    .sort((a, b) => a.course - b.course || compareGroupCodes(a.id, b.id));
  // Фильтр — по отложенному значению: ввод не ждёт пересчёта таблицы
  const normalizedQuery = useDeferredValue(query).trim().toLowerCase();
  const filtered = groups.filter(
    (g) =>
      (course === "all" || g.course === Number(course)) &&
      (!normalizedQuery ||
        g.id.toLowerCase().includes(normalizedQuery) ||
        g.specialty?.name.toLowerCase().includes(normalizedQuery) ||
        g.specialty?.code.toLowerCase().includes(normalizedQuery) ||
        g.curator?.name.toLowerCase().includes(normalizedQuery)),
  );
  const opened = groups.find((g) => g.id === openId) ?? null;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const hasFilters = normalizedQuery !== "" || course !== "all";
  const totalStudents = groups.reduce((a, g) => a + g.students, 0);

  async function removeGroup(group: Group) {
    let removed: Group;
    try {
      removed = await api.deleteGroup(group.id);
    } catch (e) {
      toastDataError(e, tr("admin.groups_view.ne_udalos_udalit_gruppu"));
      return;
    }
    toast.success(tr("admin.groups_view.gruppa_udalena", { id: removed.id }), {
      action: {
        label: tr("admin.students_view.otmenit"),
        onClick: () =>
          api
            .restoreGroup(removed)
            .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
      },
    });
  }

  /** Файл групп → строки по колонкам шаблона → предпросмотр. */
  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Сбрасываем, чтобы повторный выбор того же файла снова вызвал onChange
    e.target.value = "";
    if (!file || reading) return;
    setReading(true);
    try {
      const parsed = parseTable(await readSpreadsheet(file), "groups");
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

  async function handleSubmit(values: GroupInput) {
    try {
      if (modal?.mode === "edit") {
        const from = modal.group.id;
        await api.updateGroup(from, values);
        // Переименовали — карточка остаётся открытой на той же группе
        if (openId === from) setOpenId(values.id);
        toast.success(
          values.id === from ? tr("admin.students_view.izmeneniya_sohraneny") : tr("admin.groups_view.gruppa_pereimenovana"),
          {
            description:
              values.id === from
                ? groupLine({ ...db, groups: [values] }, values.id)
                : `${from} → ${values.id}`,
          },
        );
      } else {
        const group = await api.createGroup(values);
        setPage(1);
        toast.success(tr("admin.groups_view.gruppa_sozdana"), {
          description: groupLine({ ...db, groups: [group] }, group.id),
        });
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
            {tr("admin.templates.gruppy")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.groups_view.vsego_grupp_studentov", { count: groups.length, totalStudents })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadGroupsTemplate(db)}
            className={secondaryButtonClass}
            title={tr("admin.groups_view.shablon_excel_dlya_importa_grupp")}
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
            {tr("admin.groups_view.sozdat_gruppu")}
          </button>
        </div>
      </header>

      {/* Filters */}
      <section className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={tr("admin.groups_view.poisk_po_kodu_specialnosti_ili")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={course}
          onChange={(e) => {
            setCourse(e.target.value);
            setPage(1);
          }}
          aria-label={valueLabel("Курс")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.groups_view.vse_kursy")}</option>
          {COURSES.map((c) => (
            <option key={c} value={c}>
              {tr("admin.student_modal.kurs", { c })}
            </option>
          ))}
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setCourse("all");
              setPage(1);
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
      </section>

      {/* Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.value.17z28sn")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.2hk1rh")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.1wuqil2")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.group_card.starosta")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.analytics_export.studentov")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.analytics_view.poseschaemost")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((g) => (
                <tr
                  key={g.id}
                  onClick={() => setOpenId(g.id)}
                  className="cursor-pointer border-b border-blk-border/70 transition-colors last:border-0 hover:bg-[#17171b]"
                >
                  <td className="py-3 pr-4 pl-5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenId(g.id);
                      }}
                      className="text-left"
                    >
                      <div className="font-mono font-medium text-blk-text">
                        {g.id}
                      </div>
                      <div className="text-xs text-blk-muted">
                        {g.specialty?.name ?? tr("admin.group_card.specialnost_ne_ukazana")}
                      </div>
                    </button>
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">{g.course}</td>
                  <td className="py-3 pr-4">
                    {g.curator ? (
                      <div className="flex items-center gap-3">
                        <Avatar seed={g.curator.id} name={g.curator.name} />
                        <span className="truncate text-[#e4e4e9]">
                          {shortName(g.curator.name)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-blk-muted">{tr("admin.curriculum_modal.ne_naznachen")}</span>
                    )}
                  </td>
                  <td className="py-3 pr-4">
                    {g.headman ? (
                      <span className="flex items-center gap-1.5 text-[#e4e4e9]">
                        <Crown className="size-3.5 text-amber-300" />
                        {g.headman.name}
                      </span>
                    ) : (
                      <span className="text-blk-muted">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                    {g.students}
                  </td>
                  <td className="py-3 pr-4">
                    {g.attendance === null ? (
                      <span className="text-blk-muted">{tr("admin.groups_view.net_otmetok")}</span>
                    ) : (
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#26262c]">
                          <div
                            className={`h-full rounded-full ${attendanceColor(g.attendance)}`}
                            style={{ width: `${g.attendance}%` }}
                          />
                        </div>
                        <span className="text-xs text-[#e4e4e9] tabular-nums">
                          {g.attendance}%
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="py-3 pr-5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={tr("admin.groups_view.redaktirovat", { id: g.id })}
                        onClick={(e) => {
                          e.stopPropagation();
                          setModal({ mode: "edit", group: g });
                        }}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={tr("admin.groups_view.udalit", { id: g.id })}
                        onClick={(e) => {
                          e.stopPropagation();
                          void removeGroup(g);
                        }}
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
                    colSpan={7}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {tr("admin.groups_view.gruppy_ne_naydeny")}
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

      {opened && !modal && (
        <GroupCard
          group={opened}
          onClose={closeCard}
          onEdit={() => setModal({ mode: "edit", group: opened })}
        />
      )}

      {modal && (
        <GroupModal
          key={modal.mode === "edit" ? modal.group.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.groups_view.redaktirovat", { id: modal.group.id })
              : tr("admin.groups_view.sozdat_gruppu")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.groups_view.sozdat")}
          initial={
            modal.mode === "edit"
              ? {
                  id: modal.group.id,
                  course: modal.group.course,
                  specialtyId: modal.group.specialtyId,
                  studyForm: modal.group.studyForm,
                  curatorId: modal.group.curatorId,
                  headmanId: modal.group.headmanId,
                }
              : undefined
          }
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}

      {pendingImport && (
        <GroupImportModal
          fileName={pendingImport.fileName}
          rows={pendingImport.rows}
          onClose={() => setPendingImport(null)}
        />
      )}
    </main>
  );
}
