"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { subjectName, type Module } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { moduleScopes } from "./modules-data";
import { useTeacherId } from "./data";
import { tr } from "@/lib/i18n";

/**
 * Копия модуля в другую свою группу той же дисциплины: файлы, видео,
 * задания с ТЗ. Копия скрыта — проверить сроки и открыть студентам.
 */
export function ModuleCopyModal({
  module: source,
  onClose,
  onCopied,
}: {
  module: Module;
  onClose: () => void;
  onCopied: (copy: Module) => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const [pending, submit] = usePendingSubmit();
  const groups = moduleScopes(db, teacherId)
    .filter((s) => s.subjectId === source.subjectId && s.group !== source.group)
    .map((s) => s.group);
  const [group, setGroup] = useState(groups[0] ?? "");

  function copy(e: FormEvent) {
    e.preventDefault();
    if (!group) return;
    void submit(async () => {
      try {
        const created = await api.copyModule(source.id, group);
        toast.success(tr("teacher.module_copy_modal.modul_skopirovan_v", { group }), {
          description:
            tr("teacher.module_copy_modal.kopiya_skryta_ot_studentov_proverte"),
        });
        onCopied(created);
        onClose();
      } catch (err) {
        toastDataError(err, tr("teacher.module_copy_modal.modul_ne_skopirovan"));
      }
    });
  }

  return (
    <Modal title={tr("teacher.module_copy_modal.kopirovat_modul")} onClose={onClose}>
      <form onSubmit={copy} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5 text-sm">
          <p>
            «{source.title}» · {source.group} ·{" "}
            {subjectName(db, source.subjectId)}
          </p>
          {groups.length ? (
            <>
              <Field label={tr("teacher.module_copy_modal.v_gruppu")}>
                <select
                  autoFocus
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  className={fieldClass}
                >
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </Field>
              <p className="text-xs text-blk-muted">
                {tr("teacher.module_copy_modal.skopiruyutsya_opisanie_fayly_bez_povtorn")}
              </p>
            </>
          ) : (
            <p className="text-blk-muted">
              {tr("teacher.module_copy_modal.u_vas_net_drugoy_gruppy")}
            </p>
          )}
        </div>
        {groups.length > 0 && (
          <ModalActions
            submitLabel={tr("teacher.module_copy_modal.kopirovat")}
            onCancel={onClose}
            pending={pending}
          />
        )}
      </form>
    </Modal>
  );
}
