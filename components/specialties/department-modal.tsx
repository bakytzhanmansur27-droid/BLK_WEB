"use client";

import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { departmentNameError, normalizeDepartmentName } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";

type Props = {
  title: string;
  submitLabel: string;
  /** Переименование: id и прежнее название */
  initial?: { id: string; name: string };
  onClose: () => void;
  onSubmit: (name: string) => Promise<void> | void;
};

export function DepartmentModal({
  title,
  submitLabel,
  initial,
  onClose,
  onSubmit,
}: Props) {
  const { departments, teachers } = useDatabase();
  const [name, setName] = useState(initial?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, submit] = usePendingSubmit();
  const teachersCount = initial
    ? teachers.filter((t) => t.department === initial.name).length
    : 0;
  const renaming =
    initial !== undefined &&
    normalizeDepartmentName(name) !== "" &&
    normalizeDepartmentName(name) !== initial.name;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const value = normalizeDepartmentName(name);
    const next = departmentNameError(departments, value, initial?.id);
    setError(next);
    if (next) return;
    void submit(() => onSubmit(value));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="flex flex-col gap-3 px-6 py-5">
          <Field label="Название кафедры" error={error ?? undefined}>
            <input
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="Информационные системы"
              className={fieldClass}
            />
          </Field>
          {renaming && teachersCount > 0 && (
            <p className="text-xs text-blk-muted">
              Новое название появится у всех преподавателей кафедры (
              {teachersCount}).
            </p>
          )}
        </div>
        <ModalActions
          submitLabel={submitLabel}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
