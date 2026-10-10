"use client";

import { Crown, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import {
  compareGroupCodes,
  COURSES,
  DataError,
  groupView,
  shortName,
  type Group,
  type GroupInput,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { Avatar } from "@/components/ui/avatar";
import { primaryButtonClass, selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { toastDataError } from "@/components/ui/data-error-toast";
import { GroupCard } from "./group-card";
import { GroupModal } from "./group-modal";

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

  const closeModal = useCallback(() => setModal(null), []);
  const closeCard = useCallback(() => setOpenId(null), []);

  const groups = db.groups
    .map((g) => groupView(db, g))
    .sort((a, b) => a.course - b.course || compareGroupCodes(a.id, b.id));
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = groups.filter(
    (g) =>
      (course === "all" || g.course === Number(course)) &&
      (!normalizedQuery ||
        g.id.toLowerCase().includes(normalizedQuery) ||
        g.program.toLowerCase().includes(normalizedQuery) ||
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
      toastDataError(e, "Не удалось удалить группу");
      return;
    }
    toast.success(`Группа ${removed.id} удалена`, {
      action: {
        label: "Отменить",
        onClick: () =>
          api
            .restoreGroup(removed)
            .catch((e) => toastDataError(e, "Не удалось восстановить")),
      },
    });
  }

  async function handleSubmit(values: GroupInput) {
    try {
      if (modal?.mode === "edit") {
        const from = modal.group.id;
        await api.updateGroup(from, values);
        // Переименовали — карточка остаётся открытой на той же группе
        if (openId === from) setOpenId(values.id);
        toast.success(
          values.id === from ? "Изменения сохранены" : "Группа переименована",
          {
            description:
              values.id === from
                ? `${values.id} · ${values.program}`
                : `${from} → ${values.id}`,
          },
        );
      } else {
        const group = await api.createGroup(values);
        setPage(1);
        toast.success("Группа создана", {
          description: `${group.id} · ${group.course} курс · ${group.program}`,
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
            Группы
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            Всего групп: {groups.length} · студентов: {totalStudents}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          className={primaryButtonClass}
        >
          <Plus className="size-4" strokeWidth={2.5} />
          Создать группу
        </button>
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
            placeholder="Поиск по коду, программе или куратору..."
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={course}
          onChange={(e) => {
            setCourse(e.target.value);
            setPage(1);
          }}
          aria-label="Курс"
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">Все курсы</option>
          {COURSES.map((c) => (
            <option key={c} value={c}>
              {c} курс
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
            Сбросить
          </button>
        )}
      </section>

      {/* Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">Группа</th>
                <th className="py-3.5 pr-4 font-medium">Курс</th>
                <th className="py-3.5 pr-4 font-medium">Куратор</th>
                <th className="py-3.5 pr-4 font-medium">Староста</th>
                <th className="py-3.5 pr-4 font-medium">Студентов</th>
                <th className="py-3.5 pr-4 font-medium">Посещаемость</th>
                <th className="py-3.5 pr-5 text-right font-medium">Действия</th>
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
                      <div className="text-xs text-blk-muted">{g.program}</div>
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
                      <span className="text-blk-muted">Не назначен</span>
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
                      <span className="text-blk-muted">Нет отметок</span>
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
                        aria-label={`Редактировать ${g.id}`}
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
                        aria-label={`Удалить ${g.id}`}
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
                    Группы не найдены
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
              ? `Редактировать ${modal.group.id}`
              : "Создать группу"
          }
          submitLabel={modal.mode === "edit" ? "Сохранить" : "Создать"}
          initial={
            modal.mode === "edit"
              ? {
                  id: modal.group.id,
                  course: modal.group.course,
                  program: modal.group.program,
                  curatorId: modal.group.curatorId,
                  headmanId: modal.group.headmanId,
                }
              : undefined
          }
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
    </main>
  );
}
