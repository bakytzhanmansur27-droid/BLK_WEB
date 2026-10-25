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
          toast.success("Модуль сохранён", { description: title.trim() });
        } else {
          const created = await api.createModule(input);
          toast.success("Модуль создан", {
            description: `${created.title} · ${group} — добавьте файлы, видео и задания`,
          });
          onCreated?.(created);
        }
        onClose();
      } catch (err) {
        toastDataError(err, "Модуль не сохранён");
      }
    });
  }

  return (
    <Modal
      title={existing ? "Изменить модуль" : "Новый модуль"}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form onSubmit={save} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <p className="text-xs text-blk-muted">
            {group} · {subjectName(db, subjectId)}
          </p>
          <Field label="Название" error={errors.title ?? undefined}>
            <input
              autoFocus
              value={title}
              maxLength={MODULE_TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrors({});
              }}
              placeholder="Модуль 1. Введение"
              className={fieldClass}
            />
          </Field>
          <Field label="Описание" error={errors.description ?? undefined}>
            <textarea
              rows={3}
              value={description}
              maxLength={MODULE_DESCRIPTION_MAX}
              onChange={(e) => {
                setDescription(e.target.value);
                setErrors({});
              }}
              placeholder="Темы модуля, что прочитать и посмотреть"
              className={`${fieldClass} resize-y`}
            />
          </Field>
          <Field label="Контрольная точка">
            <select
              value={checkpoint ?? ""}
              onChange={(e) =>
                setCheckpoint(
                  (e.target.value || null) as ModuleCheckpoint | null,
                )
              }
              className={fieldClass}
            >
              <option value="">— без контрольной точки</option>
              {MODULE_CHECKPOINTS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <p className="-mt-2 text-xs text-blk-muted">
            Баллы за задания модуля с контрольной точкой — подсказка к этой
            колонке в ведомости; оценку ставите вы.
          </p>
        </div>
        <ModalActions
          submitLabel={existing ? "Сохранить" : "Создать модуль"}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
