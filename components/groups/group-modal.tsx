"use client";

import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { COURSES, GROUP_ID_RE, shortName, type GroupInput } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";

type Props = {
  title: string;
  submitLabel: string;
  /** Редактирование: код группы менять нельзя */
  initial?: GroupInput;
  onClose: () => void;
  onSubmit: (values: GroupInput) => Promise<void> | void;
};

type Errors = Partial<Record<"id" | "program", string>>;

export function GroupModal({
  title,
  submitLabel,
  initial,
  onClose,
  onSubmit,
}: Props) {
  const db = useDatabase();
  const isEdit = Boolean(initial);
  const [values, setValues] = useState<GroupInput>(
    initial ?? {
      id: "",
      course: 1,
      program: "",
      curatorId: null,
      headmanId: null,
    },
  );
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  const programs = [...new Set(db.groups.map((g) => g.program))].sort((a, b) =>
    a.localeCompare(b, "ru"),
  );
  // Куратором не назначаем тех, кто больше не работает (текущего — оставляем)
  const curators = db.teachers
    .filter(
      (t) =>
        (t.status !== "Неактивен" && !t.archivedAt) ||
        t.id === values.curatorId,
    )
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const candidates = db.students
    .filter(
      (s) =>
        s.group === values.id &&
        ((s.status === "Активен" && !s.archivedAt) ||
          s.id === values.headmanId),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));

  function update<K extends keyof GroupInput>(key: K, value: GroupInput[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const id = values.id.trim().toUpperCase();
    const program = values.program.trim().replace(/\s+/g, " ");

    const next: Errors = {};
    if (!isEdit) {
      if (!GROUP_ID_RE.test(id))
        next.id = "Формат: 2–4 латинские буквы, дефис, 4 цифры";
      else if (db.groups.some((g) => g.id === id))
        next.id = "Такая группа уже есть";
    }
    if (!program) next.program = "Укажите образовательную программу";

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() => onSubmit({ ...values, id, program }));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <Field label="Код группы" error={errors.id}>
            <input
              autoFocus={!isEdit}
              value={values.id}
              disabled={isEdit}
              onChange={(e) => update("id", e.target.value.toUpperCase())}
              placeholder="CS-2403"
              className={`${fieldClass} font-mono disabled:opacity-60`}
            />
          </Field>
          <Field label="Курс">
            <select
              value={values.course}
              onChange={(e) => update("course", Number(e.target.value))}
              className={fieldClass}
            >
              {COURSES.map((c) => (
                <option key={c} value={c}>
                  {c} курс
                </option>
              ))}
            </select>
          </Field>
          <div className="col-span-2">
            <Field label="Образовательная программа" error={errors.program}>
              <input
                autoFocus={isEdit}
                list="group-programs"
                value={values.program}
                onChange={(e) => update("program", e.target.value)}
                placeholder="Информационные системы"
                className={fieldClass}
              />
              <datalist id="group-programs">
                {programs.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label="Куратор">
              <select
                value={values.curatorId ?? ""}
                onChange={(e) => update("curatorId", e.target.value || null)}
                className={fieldClass}
              >
                <option value="">Не назначен</option>
                {curators.map((t) => (
                  <option key={t.id} value={t.id}>
                    {shortName(t.name)} · {t.department}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label="Староста">
              <select
                value={values.headmanId ?? ""}
                onChange={(e) => update("headmanId", e.target.value || null)}
                disabled={candidates.length === 0}
                className={`${fieldClass} disabled:opacity-60`}
              >
                <option value="">
                  {candidates.length === 0
                    ? "В группе пока нет студентов"
                    : "Не назначен"}
                </option>
                {candidates.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id}
                  </option>
                ))}
              </select>
            </Field>
          </div>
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
