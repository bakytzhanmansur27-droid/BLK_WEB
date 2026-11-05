"use client";

import {
  Archive,
  ArchiveRestore,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import {
  DataError,
  formatShortDate,
  IMPORT_COLUMNS,
  peopleLabel,
  STUDENT_STATUSES,
  type Student,
  type StudentBulkPatch,
  type StudentInput,
  type StudentStatus,
} from "@/lib/data";
import { useDataApi, useGroups, useStudents } from "@/lib/data/provider";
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
import { toastDataError } from "@/components/ui/data-error-toast";
import { StudentPaymentsModal } from "@/components/payments/student-payments-modal";
import { StudentModal } from "./student-modal";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 10;

const statusStyles: Record<StudentStatus, string> = {
  Активен: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  Академ: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  Отчислен: "border-[#ff5c8a]/20 bg-[#ff5c8a]/10 text-[#ff8fae]",
};

const EXPORT_HEADER = [...IMPORT_COLUMNS.students];

const exportRow = (s: Student) => [
  s.id,
  s.name,
  s.email,
  s.iin ?? "",
  s.group,
  s.course,
  s.status,
  s.funding ?? "",
  s.archivedAt ? formatShortDate(s.archivedAt) : "",
];

type ModalState = { mode: "create" } | { mode: "edit"; student: Student };

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Карточка по ссылке: /students#ST-24002 (из «Аналитики»). */
function useHashStudentId() {
  return useSyncExternalStore(
    subscribeHash,
    () => decodeURIComponent(window.location.hash.slice(1)),
    () => "",
  );
}

export function StudentsView() {
  const api = useDataApi();
  const allStudents = useStudents();
  const groups = useGroups();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [status, setStatus] = useState<StudentStatus | "all">("all");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picked, setModal] = useState<ModalState | null>(null);
  // Карточка оплаты студента — поверх карточки студента
  const [paymentsOf, setPaymentsOf] = useState<string | null>(null);
  const hashId = useHashStudentId();
  // Закрытую карточку из ссылки не открываем снова
  const [dismissedHash, setDismissedHash] = useState("");
  const linked =
    hashId && hashId !== dismissedHash
      ? allStudents.find((s) => s.id === hashId)
      : undefined;
  const modal: ModalState | null =
    picked ?? (linked ? { mode: "edit", student: linked } : null);
  const [busy, setBusy] = useState(false);
  const invite = useInvite();

  const closeModal = useCallback(() => {
    setModal(null);
    setDismissedHash(hashId);
    if (window.location.hash)
      history.replaceState(
        history.state,
        "",
        window.location.pathname + window.location.search,
      );
  }, [hashId]);

  const students = allStudents.filter((s) => !s.archivedAt);
  const archivedCount = allStudents.length - students.length;
  // Фильтр — по отложенному значению: ввод не ждёт пересчёта таблицы
  const normalizedQuery = useDeferredValue(query).trim().toLowerCase();
  const filtered = allStudents.filter(
    (s) =>
      Boolean(s.archivedAt) === archived &&
      (group === "all" || s.group === group) &&
      (status === "all" || s.status === status) &&
      (!normalizedQuery ||
        s.name.toLowerCase().includes(normalizedQuery) ||
        s.id.toLowerCase().includes(normalizedQuery)),
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const pageIds = pageRows.map((s) => s.id);
  const selectedOnPage = pageIds.filter((id) => selected.has(id)).length;
  const allOnPageSelected =
    pageIds.length > 0 && selectedOnPage === pageIds.length;
  const hasFilters =
    normalizedQuery !== "" || group !== "all" || status !== "all";
  // Отмеченные — только среди видимых в текущем режиме (архив / список)
  const selectedStudents = allStudents.filter(
    (s) => selected.has(s.id) && Boolean(s.archivedAt) === archived,
  );
  const selectedIds = selectedStudents.map((s) => s.id);

  function resetPage<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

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

  function bulkUpdate(patch: StudentBulkPatch) {
    const targets = selectedStudents;
    if (!targets.length) return;
    // Для «Отменить» — прежние значения каждого
    const before = targets.map((s) => ({
      id: s.id,
      group: s.group,
      status: s.status,
    }));
    void act(tr("admin.students_view.ne_udalos_izmenit"), async () => {
      await api.updateStudents(
        targets.map((s) => s.id),
        patch,
      );
      const who = peopleLabel("students", targets.length);
      toast.success(
        patch.group
          ? tr("admin.students_view.perevedeno_v", { group: patch.group, who })
          : tr("admin.students_view.status", { status: valueLabel(patch.status), who }),
        {
          action: {
            label: tr("admin.students_view.otmenit"),
            onClick: () => void undoUpdate(before, patch),
          },
        },
      );
    });
  }

  async function undoUpdate(
    before: { id: string; group: string; status: StudentStatus }[],
    patch: StudentBulkPatch,
  ) {
    const key = patch.group ? "group" : "status";
    const byValue = new Map<string, string[]>();
    for (const s of before)
      byValue.set(s[key], [...(byValue.get(s[key]) ?? []), s.id]);
    try {
      for (const [value, ids] of byValue)
        await api.updateStudents(
          ids,
          key === "group"
            ? { group: value }
            : { status: value as StudentStatus },
        );
    } catch (e) {
      toastDataError(e, tr("admin.students_view.ne_udalos_otmenit"));
    }
  }

  function archiveStudents(ids: string[]) {
    if (!ids.length) return;
    void act(tr("admin.students_view.ne_udalos_perenesti_v_arhiv"), async () => {
      const done = await api.archiveStudents(ids);
      forget(ids);
      toast.success(
        done.length === 1
          ? tr("admin.students_view.v_arhive", { name: done[0].name })
          : tr("admin.students_view.v_arhiv", { peopleLabel: peopleLabel("students", done.length) }),
        {
          description: tr("admin.students_view.ocenki_poseschaemost_i_sdachi_sohraneny"),
          action: {
            label: tr("admin.students_view.otmenit"),
            onClick: () =>
              api
                .unarchiveStudents(ids)
                .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
          },
        },
      );
    });
  }

  function restoreStudents(ids: string[]) {
    if (!ids.length) return;
    void act(tr("admin.students_view.ne_udalos_vosstanovit"), async () => {
      await api.unarchiveStudents(ids);
      forget(ids);
      toast.success(tr("admin.students_view.vosstanovleno", { peopleLabel: peopleLabel("students", ids.length) }));
    });
  }

  function exportStudents(rows: Student[]) {
    if (!rows.length) return;
    downloadXlsx(
      "students",
      archived ? tr("admin.students_view.arhiv_studentov") : tr("admin.students_view.studenty"),
      EXPORT_HEADER,
      rows.map(exportRow),
    );
    toast.success(tr("admin.students_view.eksport_v_excel"), {
      description: `${peopleLabel("students", rows.length)} · .xlsx`,
    });
    // Файл уже скачан — в журнал записываем вдогонку
    api
      .logExport(
        "students",
        rows.map((s) => s.id),
      )
      .catch((e) =>
        toastDataError(e, tr("admin.students_view.fayl_skachan_no_vygruzka_ne")),
      );
  }

  async function handleSubmit(values: StudentInput) {
    const { name, email, group, course, status, iin, funding } = values;
    const input = { name, email, group, course, status, iin, funding };
    try {
      if (modal?.mode === "edit") {
        await api.updateStudent(modal.student.id, input);
        toast.success(tr("admin.students_view.izmeneniya_sohraneny"), {
          description: `${name} · ${group}`,
        });
      } else {
        const student = await api.createStudent(input);
        setPage(1);
        toast.success(tr("admin.students_view.student_dobavlen"), {
          description: `${name} · ${group} · ${student.id}`,
        });
        // Аккаунт и письмо-приглашение; ошибка письма не отменяет запись
        void invite("students", student.id);
      }
    } catch (e) {
      if (e instanceof DataError) toast.error(e.message);
      else throw e;
      return;
    }
    closeModal();
  }

  const others = allStudents.filter(
    (s) => modal?.mode !== "edit" || s.id !== modal.student.id,
  );
  const takenEmails = others.map((s) => s.email.toLowerCase());
  const takenIins = others.flatMap((s) => (s.iin ? [s.iin] : []));

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("admin.students_view.upravlenie_studentami")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.students_view.vsego_v_sisteme", { count: students.length, value: archivedCount > 0 && tr("admin.students_view.v_arhive_2", { archivedCount }) })}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => exportStudents(filtered)}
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
            {tr("admin.students_view.dobavit_studenta")}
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
            placeholder={tr("admin.students_view.poisk_po_fio_ili_id")}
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
          {groups.map((g) => (
            <option key={g.id}>{g.id}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) =>
            resetPage(setStatus)(e.target.value as StudentStatus | "all")
          }
          aria-label={valueLabel("Статус")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.students_view.vse_statusy")}</option>
          {STUDENT_STATUSES.map((s) => (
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
              setGroup("all");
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
          onExport={() => exportStudents(selectedStudents)}
          onArchive={() => archiveStudents(selectedIds)}
          onRestore={() => restoreStudents(selectedIds)}
          onClear={() => setSelected(new Set())}
        >
          {!archived && (
            <>
              <select
                value=""
                disabled={busy}
                onChange={(e) => bulkUpdate({ group: e.target.value })}
                aria-label={tr("admin.students_view.perevesti_v_gruppu")}
                className={bulkSelectClass}
              >
                <option value="" disabled>
                  {tr("admin.students_view.perevesti_v_gruppu_2")}
                </option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {tr("admin.students_view.kurs", { id: g.id, course: g.course })}
                  </option>
                ))}
              </select>
              <select
                value=""
                disabled={busy}
                onChange={(e) =>
                  bulkUpdate({ status: e.target.value as StudentStatus })
                }
                aria-label={tr("admin.students_view.smenit_status")}
                className={bulkSelectClass}
              >
                <option value="" disabled>
                  {tr("admin.students_view.smenit_status_2")}
                </option>
                {STUDENT_STATUSES.map((s) => (
                  <option key={s}>{valueLabel(s)}</option>
                ))}
              </select>
            </>
          )}
        </BulkBar>
      )}

      {/* Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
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
                <th className="py-3.5 pr-4 font-medium">{tr("common.verify_view.student")}</th>
                <th className="py-3.5 pr-4 font-medium">ID</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.17z28sn")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.2hk1rh")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.rjiojw")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((s) => {
                const isSelected = selected.has(s.id);
                return (
                  <tr
                    key={s.id}
                    className={`border-b border-blk-border/70 transition-colors last:border-0 ${
                      isSelected ? "bg-blk-accent/5" : "hover:bg-[#17171b]"
                    }`}
                  >
                    <td className="py-3 pl-5">
                      <input
                        type="checkbox"
                        aria-label={tr("admin.students_view.vybrat", { name: s.name })}
                        checked={isSelected}
                        onChange={() => toggleOne(s.id)}
                        className="size-4 cursor-pointer accent-blk-accent"
                      />
                    </td>
                    <td className="py-3 pr-4">
                      <div
                        className={`flex items-center gap-3 ${archived ? "opacity-70" : ""}`}
                      >
                        <Avatar seed={s.id} name={s.name} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{s.name}</div>
                          <div
                            data-selectable
                            className="truncate text-xs text-blk-muted"
                          >
                            {s.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td
                      data-selectable
                      className="py-3 pr-4 font-mono text-xs text-[#c9c9cf]"
                    >
                      {s.id}
                    </td>
                    <td className="py-3 pr-4 text-[#e4e4e9]">{s.group}</td>
                    <td className="py-3 pr-4 text-[#e4e4e9]">{s.course}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusStyles[s.status]}`}
                      >
                        <span className="size-1.5 rounded-full bg-current" />
                        {valueLabel(s.status)}
                      </span>
                      {s.archivedAt && (
                        <div className="mt-1 text-[11px] text-blk-muted">
                          {tr("admin.students_view.v_arhive_s", { formatShortDate: formatShortDate(s.archivedAt) })}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-5">
                      <div className="flex justify-end gap-1">
                        {archived ? (
                          <button
                            type="button"
                            aria-label={tr("admin.students_view.vosstanovit", { name: s.name })}
                            title={tr("common.bulk_bar.vosstanovit")}
                            disabled={busy}
                            onClick={() => restoreStudents([s.id])}
                            className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-emerald-400/10 hover:text-emerald-300"
                          >
                            <ArchiveRestore className="size-4" />
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              aria-label={tr("admin.students_view.redaktirovat", { name: s.name })}
                              onClick={() =>
                                setModal({ mode: "edit", student: s })
                              }
                              className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                            >
                              <Pencil className="size-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={tr("admin.students_view.v_arhiv_2", { name: s.name })}
                              title={tr("common.bulk_bar.v_arhiv")}
                              disabled={busy}
                              onClick={() => archiveStudents([s.id])}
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
                    {valueLabel(archived ? tr("admin.students_view.v_arhive_nikogo_net") : tr("admin.students_view.studenty_ne_naydeny"))}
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
        <StudentModal
          key={modal.mode === "edit" ? modal.student.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.students_view.redaktirovat_studenta")
              : tr("admin.students_view.dobavit_studenta")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit")}
          initial={modal.mode === "edit" ? modal.student : undefined}
          takenEmails={takenEmails}
          takenIins={takenIins}
          editId={modal.mode === "edit" ? modal.student.id : undefined}
          onOpenPayments={
            modal.mode === "edit"
              ? () => setPaymentsOf(modal.student.id)
              : undefined
          }
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
      {paymentsOf && (
        <StudentPaymentsModal
          studentId={paymentsOf}
          onClose={() => setPaymentsOf(null)}
        />
      )}
    </main>
  );
}
