"use client";

import {
  Archive,
  ArchiveRestore,
  FileSpreadsheet,
  Pencil,
  Phone,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useCallback, useDeferredValue, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import {
  ArchiveToggle,
  BulkBar,
  bulkSelectClass,
  downloadXlsx,
} from "@/components/ui/bulk-bar";
import { useInvite } from "@/components/ui/invite-button";
import { primaryButtonClass, selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import {
  DataError,
  formatShortDate,
  IMPORT_COLUMNS,
  peopleLabel,
  TEACHER_STATUSES,
  teacherWeeklyLoad,
  type Teacher,
  type TeacherBulkPatch,
  type TeacherInput,
  type TeacherStatus,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { toastDataError } from "@/components/ui/data-error-toast";
import { TeacherModal } from "./teacher-modal";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 10;
/** Пар в неделю, при которых шкала нагрузки заполнена полностью. */
const MAX_LOAD = 10;
const VISIBLE_SUBJECTS = 2;

const statusStyles: Record<TeacherStatus, string> = {
  Активен: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  "В отпуске": "border-amber-400/20 bg-amber-400/10 text-amber-300",
  Неактивен: "border-[#3a3a42] bg-[#1f1f24] text-blk-muted",
};

const EXPORT_HEADER = [...IMPORT_COLUMNS.teachers];
/** «Без кафедры» в списке массового изменения ("" там — подсказка). */
const NO_DEPARTMENT = "__none__";

type ModalState = { mode: "create" } | { mode: "edit"; teacher: Teacher };

export function TeachersView() {
  const api = useDataApi();
  const db = useDatabase();
  const allTeachers = db.teachers;
  const teachers = allTeachers.filter((t) => !t.archivedAt);
  const archivedCount = allTeachers.length - teachers.length;
  const subjectNames = (t: Teacher) =>
    t.subjectIds.map((id) => db.subjects.find((s) => s.id === id)?.name ?? id);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("all");
  const [status, setStatus] = useState<TeacherStatus | "all">("all");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const invite = useInvite();

  const closeModal = useCallback(() => setModal(null), []);

  // Фильтр — по отложенному значению: ввод не ждёт пересчёта таблицы
  const normalizedQuery = useDeferredValue(query).trim().toLowerCase();
  const filtered = allTeachers.filter(
    (t) =>
      Boolean(t.archivedAt) === archived &&
      (department === "all" || t.department === department) &&
      (status === "all" || t.status === status) &&
      (!normalizedQuery ||
        t.name.toLowerCase().includes(normalizedQuery) ||
        t.email.toLowerCase().includes(normalizedQuery) ||
        subjectNames(t).some((s) => s.toLowerCase().includes(normalizedQuery))),
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const activeCount = teachers.filter((t) => t.status === "Активен").length;
  const hasFilters =
    normalizedQuery !== "" || department !== "all" || status !== "all";

  const pageIds = pageRows.map((t) => t.id);
  const selectedOnPage = pageIds.filter((id) => selected.has(id)).length;
  const allOnPageSelected =
    pageIds.length > 0 && selectedOnPage === pageIds.length;
  // Отмеченные — только среди видимых в текущем режиме (архив / список)
  const selectedTeachers = allTeachers.filter(
    (t) => selected.has(t.id) && Boolean(t.archivedAt) === archived,
  );
  const selectedIds = selectedTeachers.map((t) => t.id);

  function toggleAllOnPage() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of pageIds) {
        if (allOnPageSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function forget(ids: string[]) {
    const gone = new Set(ids);
    setSelected((prev) => new Set([...prev].filter((id) => !gone.has(id))));
  }

  /** Действие с блокировкой панели; ошибка — тостом. */
  async function act(title: string, task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toastDataError(e, title);
    } finally {
      setBusy(false);
    }
  }

  function bulkUpdate(patch: TeacherBulkPatch) {
    const targets = selectedTeachers;
    if (!targets.length) return;
    const key = patch.department !== undefined ? "department" : "status";
    // Для «Отменить» — прежние значения, сгруппированные по значению
    const before = new Map<string, string[]>();
    for (const t of targets)
      before.set(t[key], [...(before.get(t[key]) ?? []), t.id]);
    void act(tr("admin.students_view.ne_udalos_izmenit"), async () => {
      await api.updateTeachers(
        targets.map((t) => t.id),
        patch,
      );
      const who = peopleLabel("teachers", targets.length);
      toast.success(
        key === "department"
          ? `${patch.department ? tr("admin.teachers_view.kafedra", { department: patch.department }) : tr("admin.teacher_modal.bez_kafedry")}: ${who}`
          : tr("admin.students_view.status", { status: valueLabel(patch.status), who }),
        {
          action: {
            label: tr("admin.students_view.otmenit"),
            onClick: async () => {
              try {
                for (const [value, ids] of before)
                  await api.updateTeachers(
                    ids,
                    key === "department"
                      ? { department: value }
                      : { status: value as TeacherStatus },
                  );
              } catch (e) {
                toastDataError(e, tr("admin.students_view.ne_udalos_otmenit"));
              }
            },
          },
        },
      );
    });
  }

  function archiveTeachers(ids: string[]) {
    if (!ids.length) return;
    void act(tr("admin.teachers_view.nelzya_perenesti_v_arhiv"), async () => {
      const done = await api.archiveTeachers(ids);
      forget(ids);
      toast.success(
        done.length === 1
          ? tr("admin.students_view.v_arhive", { name: done[0].name })
          : tr("admin.students_view.v_arhiv", { peopleLabel: peopleLabel("teachers", done.length) }),
        {
          description: tr("admin.teachers_view.zhurnaly_ocenki_i_materialy_sohraneny"),
          action: {
            label: tr("admin.students_view.otmenit"),
            onClick: () =>
              api
                .unarchiveTeachers(ids)
                .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
          },
        },
      );
    });
  }

  function restoreTeachers(ids: string[]) {
    if (!ids.length) return;
    void act(tr("admin.students_view.ne_udalos_vosstanovit"), async () => {
      await api.unarchiveTeachers(ids);
      forget(ids);
      toast.success(tr("admin.students_view.vosstanovleno", { peopleLabel: peopleLabel("teachers", ids.length) }));
    });
  }

  function exportTeachers(rows: Teacher[]) {
    if (!rows.length) return;
    downloadXlsx(
      "teachers",
      archived ? tr("admin.teachers_view.arhiv_prepodavateley") : tr("common.titles.prepodavateli"),
      EXPORT_HEADER,
      rows.map((t) => [
        t.id,
        t.name,
        t.email,
        t.phone,
        t.department,
        t.position,
        subjectNames(t).join(", "),
        teacherWeeklyLoad(db, t.id),
        t.status,
        t.archivedAt ? formatShortDate(t.archivedAt) : "",
      ]),
    );
    toast.success(tr("admin.students_view.eksport_v_excel"), {
      description: `${peopleLabel("teachers", rows.length)} · .xlsx`,
    });
    api
      .logExport(
        "teachers",
        rows.map((t) => t.id),
      )
      .catch((e) =>
        toastDataError(e, tr("admin.students_view.fayl_skachan_no_vygruzka_ne")),
      );
  }

  function withPageReset<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  async function handleSubmit(values: TeacherInput) {
    const { name, email, phone, department, position, subjectIds, status } =
      values;
    const input = {
      name,
      email,
      phone,
      department,
      position,
      subjectIds,
      status,
    };
    try {
      if (modal?.mode === "edit") {
        await api.updateTeacher(modal.teacher.id, input);
        toast.success(tr("admin.students_view.izmeneniya_sohraneny"), {
          description: `${name} · ${position}`,
        });
      } else {
        const teacher = await api.createTeacher(input);
        setPage(1);
        toast.success(tr("admin.teachers_view.prepodavatel_dobavlen"), {
          description: `${name} · ${department}`,
        });
        // Аккаунт и письмо-приглашение; ошибка письма не отменяет запись
        void invite("teachers", teacher.id);
      }
    } catch (e) {
      if (e instanceof DataError) toast.error(e.message);
      else throw e;
      return;
    }
    setModal(null);
  }

  const takenEmails = allTeachers
    .filter((t) => modal?.mode !== "edit" || t.id !== modal.teacher.id)
    .map((t) => t.email.toLowerCase());

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("common.titles.prepodavateli")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.teachers_view.vsego_aktivnyh", { count: teachers.length, activeCount, value: archivedCount > 0 && tr("admin.students_view.v_arhive_2", { archivedCount }) })}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => exportTeachers(filtered)}
            disabled={filtered.length === 0}
            className="flex items-center gap-2 rounded-xl border border-blk-border bg-blk-card px-4 py-2.5 text-sm text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text disabled:pointer-events-none disabled:opacity-50"
          >
            <FileSpreadsheet className="size-4 text-blk-accent" />
            {tr("admin.students_view.eksport")}
          </button>
          <button
            type="button"
            onClick={() => setModal({ mode: "create" })}
            className={primaryButtonClass}
          >
            <Plus className="size-4" strokeWidth={2.5} />
            {tr("admin.teachers_view.dobavit_prepodavatelya")}
          </button>
        </div>
      </header>

      {/* Filters */}
      <section className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => withPageReset(setQuery)(e.target.value)}
            placeholder={tr("admin.teachers_view.poisk_po_fio_email_ili")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={department}
          onChange={(e) => withPageReset(setDepartment)(e.target.value)}
          aria-label={valueLabel("Кафедра")}
          className={`${selectClass} min-w-[200px]`}
        >
          <option value="all">{tr("admin.teachers_view.vse_kafedry")}</option>
          {db.departments.map((d) => (
            <option key={d.id}>{d.name}</option>
          ))}
          <option value="">{tr("admin.teacher_modal.bez_kafedry")}</option>
        </select>
        <select
          value={status}
          onChange={(e) =>
            withPageReset(setStatus)(e.target.value as TeacherStatus | "all")
          }
          aria-label={valueLabel("Статус")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.students_view.vse_statusy")}</option>
          {TEACHER_STATUSES.map((s) => (
            <option key={s}>{valueLabel(s)}</option>
          ))}
        </select>
        <ArchiveToggle
          active={archived}
          count={archivedCount}
          onChange={(v) => {
            setArchived(v);
            setSelected(new Set());
            setPage(1);
          }}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setDepartment("all");
              setStatus("all");
              setPage(1);
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
      </section>

      {/* Bulk actions */}
      {selectedIds.length > 0 && (
        <BulkBar
          count={selectedIds.length}
          archived={archived}
          busy={busy}
          onExport={() => exportTeachers(selectedTeachers)}
          onArchive={() => archiveTeachers(selectedIds)}
          onRestore={() => restoreTeachers(selectedIds)}
          onClear={() => setSelected(new Set())}
        >
          {!archived && (
            <>
              <select
                value=""
                disabled={busy}
                onChange={(e) =>
                  bulkUpdate({ status: e.target.value as TeacherStatus })
                }
                aria-label={tr("admin.students_view.smenit_status")}
                className={bulkSelectClass}
              >
                <option value="" disabled>
                  {tr("admin.students_view.smenit_status_2")}
                </option>
                {TEACHER_STATUSES.map((s) => (
                  <option key={s}>{valueLabel(s)}</option>
                ))}
              </select>
              <select
                value=""
                disabled={busy}
                onChange={(e) =>
                  bulkUpdate({
                    department:
                      e.target.value === NO_DEPARTMENT ? "" : e.target.value,
                  })
                }
                aria-label={tr("admin.teachers_view.smenit_kafedru")}
                className={bulkSelectClass}
              >
                <option value="" disabled>
                  {tr("admin.teachers_view.smenit_kafedru_2")}
                </option>
                {db.departments.map((d) => (
                  <option key={d.id}>{d.name}</option>
                ))}
                <option value={NO_DEPARTMENT}>{tr("admin.teacher_modal.bez_kafedry")}</option>
              </select>
            </>
          )}
        </BulkBar>
      )}

      {/* Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="w-12 py-3.5 pl-5">
                  <input
                    type="checkbox"
                    aria-label={tr("admin.students_view.vybrat_vseh_na_stranice")}
                    checked={allOnPageSelected}
                    ref={(el) => {
                      if (el)
                        el.indeterminate =
                          selectedOnPage > 0 && !allOnPageSelected;
                    }}
                    onChange={toggleAllOnPage}
                    disabled={pageIds.length === 0}
                    className="size-4 cursor-pointer accent-blk-accent"
                  />
                </th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.ls9ua4")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.teachers_view.kafedra_i_dolzhnost")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.1lgx8ec")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.teachers_view.nagruzka")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.rjiojw")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((t) => {
                const load = teacherWeeklyLoad(db, t.id);
                const subjects = subjectNames(t);
                const hidden = subjects.length - VISIBLE_SUBJECTS;
                const isSelected = selected.has(t.id);
                return (
                  <tr
                    key={t.id}
                    className={`border-b border-blk-border/70 transition-colors last:border-0 ${
                      isSelected ? "bg-blk-accent/5" : "hover:bg-[#17171b]"
                    }`}
                  >
                    <td className="py-3 pl-5">
                      <input
                        type="checkbox"
                        aria-label={tr("admin.students_view.vybrat", { name: t.name })}
                        checked={isSelected}
                        onChange={() => toggleOne(t.id)}
                        className="size-4 cursor-pointer accent-blk-accent"
                      />
                    </td>
                    <td className="py-3 pr-4">
                      <div
                        className={`flex items-center gap-3 ${archived ? "opacity-70" : ""}`}
                      >
                        <Avatar seed={t.id} name={t.name} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{t.name}</div>
                          <div
                            data-selectable
                            className="flex items-center gap-2 truncate text-xs text-blk-muted"
                          >
                            {t.email}
                            {t.phone && (
                              <span className="flex items-center gap-1">
                                <Phone className="size-3" />
                                {t.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <div
                        className={
                          t.department ? "text-[#e4e4e9]" : "text-blk-muted"
                        }
                      >
                        {t.department || tr("admin.teacher_modal.bez_kafedry")}
                      </div>
                      <div className="text-xs text-blk-muted">{valueLabel(t.position)}</div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex max-w-[260px] flex-wrap gap-1.5">
                        {subjects.slice(0, VISIBLE_SUBJECTS).map((s) => (
                          <span
                            key={s}
                            className="rounded-md border border-blk-border bg-[#17171b] px-2 py-0.5 text-xs text-[#d4d4da]"
                          >
                            {s}
                          </span>
                        ))}
                        {hidden > 0 && (
                          <span
                            title={subjects.slice(VISIBLE_SUBJECTS).join(", ")}
                            className="rounded-md bg-blk-accent/10 px-2 py-0.5 text-xs text-blk-accent"
                          >
                            +{hidden}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex w-28 flex-col gap-1.5">
                        <span className="text-xs text-[#e4e4e9] tabular-nums">
                          {tr("admin.teachers_view.par_ned", { load })}
                        </span>
                        <div className="h-1 overflow-hidden rounded-full bg-[#26262c]">
                          <div
                            className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
                            style={{
                              width: `${Math.min(100, (load / MAX_LOAD) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusStyles[t.status]}`}
                      >
                        <span className="size-1.5 rounded-full bg-current" />
                        {valueLabel(t.status)}
                      </span>
                      {t.archivedAt && (
                        <div className="mt-1 text-[11px] text-blk-muted">
                          {tr("admin.students_view.v_arhive_s", { formatShortDate: formatShortDate(t.archivedAt) })}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-5">
                      <div className="flex justify-end gap-1">
                        {archived ? (
                          <button
                            type="button"
                            aria-label={tr("admin.students_view.vosstanovit", { name: t.name })}
                            title={tr("common.bulk_bar.vosstanovit")}
                            disabled={busy}
                            onClick={() => restoreTeachers([t.id])}
                            className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-emerald-400/10 hover:text-emerald-300"
                          >
                            <ArchiveRestore className="size-4" />
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              aria-label={tr("admin.students_view.redaktirovat", { name: t.name })}
                              onClick={() =>
                                setModal({ mode: "edit", teacher: t })
                              }
                              className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                            >
                              <Pencil className="size-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={tr("admin.students_view.v_arhiv_2", { name: t.name })}
                              title={tr("common.bulk_bar.v_arhiv")}
                              disabled={busy}
                              onClick={() => archiveTeachers([t.id])}
                              className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                            >
                              <Archive className="size-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {valueLabel(archived
                      ? tr("admin.students_view.v_arhive_nikogo_net")
                      : tr("admin.teachers_view.prepodavateli_ne_naydeny"))}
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
        <TeacherModal
          key={modal.mode === "edit" ? modal.teacher.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.teachers_view.redaktirovat_prepodavatelya")
              : tr("admin.teachers_view.dobavit_prepodavatelya")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit")}
          initial={modal.mode === "edit" ? modal.teacher : undefined}
          takenEmails={takenEmails}
          editId={modal.mode === "edit" ? modal.teacher.id : undefined}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
    </main>
  );
}
