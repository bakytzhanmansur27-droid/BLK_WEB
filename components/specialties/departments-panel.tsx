"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { peopleLabel, type Department } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { primaryButtonClass } from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { DepartmentModal } from "./department-modal";

type ModalState = { mode: "create" } | { mode: "edit"; department: Department };

/** Вкладка «Кафедры»: справочник учреждения, у преподавателей — название. */
export function DepartmentsPanel() {
  const api = useDataApi();
  const db = useDatabase();
  const [modal, setModal] = useState<ModalState | null>(null);
  const closeModal = useCallback(() => setModal(null), []);

  // Вместе с архивными: ссылка на кафедру у них остаётся
  const teachersOf = (name: string) =>
    db.teachers.filter((t) => t.department === name).length;
  const specialtiesOf = (id: string) =>
    db.specialties.filter((s) => s.departmentId === id).length;
  const without = db.teachers.filter(
    (t) => !t.department && !t.archivedAt,
  ).length;

  async function remove(department: Department) {
    let removed: Department;
    try {
      removed = await api.deleteDepartment(department.id);
    } catch (e) {
      toastDataError(e, "Не удалось удалить кафедру");
      return;
    }
    toast.success(`Кафедра «${removed.name}» удалена`, {
      action: {
        label: "Отменить",
        onClick: () =>
          api
            .restoreDepartment(removed)
            .catch((e) => toastDataError(e, "Не удалось восстановить")),
      },
    });
  }

  async function handleSubmit(name: string) {
    try {
      if (modal?.mode === "edit") {
        await api.updateDepartment(modal.department.id, name);
        toast.success("Кафедра переименована", {
          description: `${modal.department.name} → ${name}`,
        });
      } else {
        await api.createDepartment(name);
        toast.success("Кафедра добавлена", { description: name });
      }
    } catch (e) {
      toastDataError(e, "Не удалось сохранить кафедру");
      return;
    }
    setModal(null);
  }

  return (
    <>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-blk-muted">
          Кафедр: {db.departments.length}
          {without > 0 && ` · без кафедры: ${peopleLabel("teachers", without)}`}
        </p>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          className={primaryButtonClass}
        >
          <Plus className="size-4" strokeWidth={2.5} />
          Добавить кафедру
        </button>
      </div>

      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">Кафедра</th>
                <th className="py-3.5 pr-4 font-medium">Преподавателей</th>
                <th className="py-3.5 pr-4 font-medium">Специальностей</th>
                <th className="py-3.5 pr-5 text-right font-medium">Действия</th>
              </tr>
            </thead>
            <tbody>
              {db.departments.map((d) => (
                <tr
                  key={d.id}
                  className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-[#17171b]"
                >
                  <td className="py-3 pr-4 pl-5 font-medium">{d.name}</td>
                  <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                    {teachersOf(d.name)}
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                    {specialtiesOf(d.id)}
                  </td>
                  <td className="py-3 pr-5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Переименовать ${d.name}`}
                        onClick={() =>
                          setModal({ mode: "edit", department: d })
                        }
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Удалить ${d.name}`}
                        onClick={() => void remove(d)}
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {db.departments.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    Кафедр пока нет — добавьте первую
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {modal && (
        <DepartmentModal
          key={modal.mode === "edit" ? modal.department.id : "create"}
          title={
            modal.mode === "edit"
              ? `Кафедра «${modal.department.name}»`
              : "Добавить кафедру"
          }
          submitLabel={modal.mode === "edit" ? "Сохранить" : "Добавить"}
          initial={modal.mode === "edit" ? modal.department : undefined}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
    </>
  );
}
