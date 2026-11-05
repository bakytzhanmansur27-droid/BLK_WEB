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
import {
  MODULE_CHECKPOINTS,
  MODULE_DESCRIPTION_MAX,
  MODULE_TITLE_MAX,
  moduleErrors,
  subjectName,
  type Module,
  type ModuleCheckpoint,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Новый модуль группы × дисциплины или правка своего: название, описание,
 * контрольная точка (задания модуля — подсказка к РК в ведомости).
 */
export function ModuleModal({
  group,
  subjectId,
  module: existing,
  onClose,
  onCreated,
}: {
  group: string;
  subjectId: string;
  /** Нет — новый модуль */
  module?: Module;
  onClose: () => void;
  onCreated?: (module: Module) => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const [pending, submit] = usePendingSubmit();
  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [checkpoint, setCheckpoint] = useState<ModuleCheckpoint | null>(
    existing?.checkpoint ?? null,
  );
  const [errors, setErrors] = useState<{
    title?: string | null;
    description?: string | null;
  }>({});

  function save(e: FormEvent) {
    e.preventDefault();
    const input = { group, subjectId, title, description, checkpoint };
    const next = moduleErrors(input);
    setErrors(next);
    if (next.title || next.description) return;
    void submit(async () => {
      try {
        if (existing) {
          await api.updateModule(existing.id, input);
          toast.success(tr("teacher.module_modal.modul_sohranen"), { description: title.trim() });
        } else {
          const created = await api.createModule(input);
          toast.success(tr("teacher.module_modal.modul_sozdan"), {
            description: tr("teacher.module_modal.dobavte_fayly_video_i_zadaniya", { title: created.title, group }),
          });
          onCreated?.(created);
        }
        onClose();
      } catch (err) {
        toastDataError(err, tr("teacher.module_modal.modul_ne_sohranen"));
      }
    });
  }

  return (
    <Modal
      title={existing ? tr("teacher.module_modal.izmenit_modul") : tr("teacher.module_modal.novyy_modul")}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form onSubmit={save} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <p className="text-xs text-blk-muted">
            {group} · {subjectName(db, subjectId)}
          </p>
          <Field label={tr("teacher.assignment_modal.nazvanie")} error={errors.title ?? undefined}>
            <input
              autoFocus
              value={title}
              maxLength={MODULE_TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrors({});
              }}
              placeholder={tr("teacher.module_modal.modul_1_vvedenie")}
              className={fieldClass}
            />
          </Field>
          <Field label={tr("teacher.assignment_modal.opisanie")} error={errors.description ?? undefined}>
            <textarea
              rows={3}
              value={description}
              maxLength={MODULE_DESCRIPTION_MAX}
              onChange={(e) => {
                setDescription(e.target.value);
                setErrors({});
              }}
              placeholder={tr("teacher.module_modal.temy_modulya_chto_prochitat_i")}
              className={`${fieldClass} resize-y`}
            />
          </Field>
          <Field label={tr("teacher.module_modal.kontrolnaya_tochka")}>
            <select
              value={checkpoint ?? ""}
              onChange={(e) =>
                setCheckpoint(
                  (e.target.value || null) as ModuleCheckpoint | null,
                )
              }
              className={fieldClass}
            >
              <option value="">{tr("teacher.module_modal.bez_kontrolnoy_tochki")}</option>
              {MODULE_CHECKPOINTS.map((c) => (
                <option key={c} value={c}>
                  {valueLabel(c)}
                </option>
              ))}
            </select>
          </Field>
          <p className="-mt-2 text-xs text-blk-muted">
            {tr("teacher.module_modal.bally_za_zadaniya_modulya_s")}
          </p>
        </div>
        <ModalActions
          submitLabel={existing ? tr("common.avatar_cropper.sohranit") : tr("teacher.module_modal.sozdat_modul")}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
