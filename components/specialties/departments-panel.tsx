"use client";

import { GlassTable } from "@/components/glass/table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { peopleLabel, type Department } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { primaryButtonClass } from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { DepartmentModal } from "./department-modal";
import { tr } from "@/lib/i18n";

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
      toastDataError(e, tr("admin.departments_panel.ne_udalos_udalit_kafedru"));
      return;
    }
    toast.success(tr("admin.departments_panel.kafedra_udalena", { name: removed.name }), {
      action: {
        label: tr("admin.students_view.otmenit"),
        onClick: () =>
          api
            .restoreDepartment(removed)
            .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
      },
    });
  }

  async function handleSubmit(name: string) {
    try {
      if (modal?.mode === "edit") {
        await api.updateDepartment(modal.department.id, name);
        toast.success(tr("admin.departments_panel.kafedra_pereimenovana"), {
          description: `${modal.department.name} → ${name}`,
        });
      } else {
        await api.createDepartment(name);
        toast.success(tr("admin.departments_panel.kafedra_dobavlena"), { description: name });
      }
    } catch (e) {
      toastDataError(e, tr("admin.departments_panel.ne_udalos_sohranit_kafedru"));
      return;
    }
    setModal(null);
  }

  return (
    <>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-blk-muted">
          {tr("admin.departments_panel.kafedr", { count: db.departments.length, value: without > 0 && tr("admin.departments_panel.bez_kafedry", { peopleLabel: peopleLabel("teachers", without) }) })}
        </p>
        <button
          type="button"
          onClick={() => setModal({ mode: "create" })}
          className={primaryButtonClass}
        >
          <Plus className="size-4" strokeWidth={2.5} />
          {tr("admin.departments_panel.dobavit_kafedru")}
        </button>
      </div>

      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <GlassTable className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.value.1ik81i8")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.departments_panel.prepodavateley")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("admin.departments_panel.specialnostey")}</th>
                <th className="py-3.5 pr-5 text-right font-medium">{tr("admin.students_view.deystviya")}</th>
              </tr>
            </thead>
            <tbody>
              {db.departments.map((d) => (
                <tr
                  key={d.id}
                  className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-(--blk-surface)"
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
                        aria-label={tr("admin.departments_panel.pereimenovat", { name: d.name })}
                        onClick={() =>
                          setModal({ mode: "edit", department: d })
                        }
                        className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-(--blk-surface-2) hover:text-blk-accent"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={tr("admin.rooms_view.udalit", { name: d.name })}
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
                    {tr("admin.departments_panel.kafedr_poka_net_dobavte_pervuyu")}
                  </td>
                </tr>
              )}
            </tbody>
          </GlassTable>
      </section>

      {modal && (
        <DepartmentModal
          key={modal.mode === "edit" ? modal.department.id : "create"}
          title={
            modal.mode === "edit"
              ? tr("admin.departments_panel.kafedra", { name: modal.department.name })
              : tr("admin.departments_panel.dobavit_kafedru")
          }
          submitLabel={modal.mode === "edit" ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit")}
          initial={modal.mode === "edit" ? modal.department : undefined}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
    </>
  );
}
