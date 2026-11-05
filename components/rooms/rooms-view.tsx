"use client";

import {
  Dumbbell,
  Monitor,
  Pencil,
  Plus,
  Presentation,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import {
  DataError,
  pairsLabel,
  ROOM_TYPES,
  type Room,
  type RoomInput,
  type RoomType,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { primaryButtonClass, selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { toastDataError } from "@/components/ui/data-error-toast";
import { RoomModal } from "./room-modal";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PAGE_SIZE = 10;

const typeMeta: Record<RoomType, { icon: LucideIcon; style: string }> = {
  Лекционная: {
    icon: Presentation,
    style: "border-blk-accent/20 bg-blk-accent/10 text-blk-accent",
  },
  "Компьютерный класс": {
    icon: Monitor,
    style: "border-[#34343b] bg-[#1f1f24] text-[#e4e4e9]",
  },
  Спортзал: {
    icon: Dumbbell,
    style: "border-blk-border bg-[#17171b] text-[#c9c9cf]",
  },
};

type ModalState = { mode: "create" } | { mode: "edit"; room: Room };

export function RoomsView() {
  const api = useDataApi();
  const db = useDatabase();
  const [query, setQuery] = useState("");
  const [building, setBuilding] = useState("all");
  const [type, setType] = useState<RoomType | "all">("all");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<ModalState | null>(null);

  const closeModal = useCallback(() => setModal(null), []);

  const rooms = [...db.rooms].sort(
    (a, b) =>
      a.building.localeCompare(b.building, "ru") ||
      a.name.localeCompare(b.name, "ru", { numeric: true }),
  );
  const buildings = [...new Set(rooms.map((r) => r.building))];
  // Нагрузка считается по расписанию: пар в неделю
  const pairs = (id: string) =>
    db.lessons.filter((l) => l.roomId === id).length;

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = rooms.filter(
    (r) =>
      (building === "all" || r.building === building) &&
      (type === "all" || r.type === type) &&
      (!normalizedQuery ||
        r.name.toLowerCase().includes(normalizedQuery) ||
        r.building.toLowerCase().includes(normalizedQuery)),
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const hasFilters =
    normalizedQuery !== "" || building !== "all" || type !== "all";
  const seats = rooms.reduce((a, r) => a + r.capacity, 0);

  function resetPage<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  async function removeRoom(room: Room) {
    let removed: Room;
    try {
      removed = await api.deleteRoom(room.id);
    } catch (e) {
      toastDataError(e, tr("admin.rooms_view.ne_udalos_udalit_auditoriyu"));
      return;
    }
    toast.success(tr("admin.rooms_view.auditoriya_udalena", { name: removed.name }), {
      action: {
        label: tr("admin.students_view.otmenit"),
        onClick: () =>
          api
            .restoreRoom(removed)
            .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
      },
    });
  }

  async function handleSubmit(values: RoomInput) {
    try {
      if (modal?.mode === "edit") {
        await api.updateRoom(modal.room.id, values);
        toast.success(tr("admin.students_view.izmeneniya_sohraneny"), {
          description: `${values.name} · ${values.building}`,
        });
      } else {
        const room = await api.createRoom(values);
        toast.success(tr("admin.rooms_view.auditoriya_dobavlena"), {
          description: tr("admin.rooms_view.mest", { name: room.name, building: room.building, capacity: room.capacity }),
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
            {tr("admin.sidebar.auditorii")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.rooms_view.vsego_auditoriy_mest", { count: rooms.length, seats })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          className={primaryButtonClass}
        >
          <Plus className="size-4" strokeWidth={2.5} />
          {tr("admin.rooms_view.dobavit_auditoriyu")}
        </button>
      </header>

      {/* Filters */}
      <section className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => resetPage(setQuery)(e.target.value)}
            placeholder={tr("admin.rooms_view.poisk_po_nomeru_ili_korpusu")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={building}
          onChange={(e) => resetPage(setBuilding)(e.target.value)}
          aria-label={tr("admin.room_modal.korpus")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.rooms_view.vse_korpusa")}</option>
          {buildings.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <select
          value={type}
          onChange={(e) =>
            resetPage(setType)(e.target.value as RoomType | "all")
          }
          aria-label={tr("common.announcement_modal.tip")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.rooms_view.vse_tipy")}</option>
          {ROOM_TYPES.map((t) => (
            <option key={t}>{valueLabel(t)}</option>
          ))}
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setBuilding("all");
              setType("all");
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
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.value.19p6wt1")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.room_modal.korpus")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.rooms_view.vmestimost")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.announcement_modal.tip")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.teachers_view.nagruzka")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => {
                const { icon: Icon, style } = typeMeta[r.type];
                const load = pairs(r.id);
                return (
                  <tr
                    key={r.id}
                    className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-[#17171b]"
                  >
                    <td className="py-3 pr-4 pl-5">
                      <div className="flex items-center gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#1f1f24] text-blk-accent">
                          <Icon className="size-4" />
                        </div>
                        <span className="font-medium">{r.name}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-[#e4e4e9]">{r.building}</td>
                    <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                      {tr("admin.rooms_view.mest_2", { capacity: r.capacity })}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}
                      >
                        <span className="size-1.5 rounded-full bg-current" />
                        {valueLabel(r.type)}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-[#c9c9cf]">
                      {load ? tr("admin.rooms_view.v_nedelyu", { pairsLabel: pairsLabel(load) }) : tr("admin.rooms_view.svobodna")}
                    </td>
                    <td className="py-3 pr-5">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          aria-label={tr("admin.students_view.redaktirovat", { name: r.name })}
                          onClick={() => setModal({ mode: "edit", room: r })}
                          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={tr("admin.rooms_view.udalit", { name: r.name })}
                          onClick={() => removeRoom(r)}
                          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {tr("admin.rooms_view.auditorii_ne_naydeny")}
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
        <RoomModal
          key={modal.mode === "edit" ? modal.room.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.rooms_view.auditoriya", { name: modal.room.name })
              : tr("admin.rooms_view.dobavit_auditoriyu")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit")}
          initial={modal.mode === "edit" ? modal.room : undefined}
          editId={modal.mode === "edit" ? modal.room.id : undefined}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
    </main>
  );
}
