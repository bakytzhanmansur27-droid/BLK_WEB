"use client";

import { Check } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ResendInvite } from "@/components/ui/invite-button";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  POSITIONS,
  TEACHER_STATUSES,
  type TeacherInput,
  type TeacherStatus,
} from "@/lib/data";
import { useDatabase, useSubjects } from "@/lib/data/provider";

type Props = {
  title: string;
  submitLabel: string;
  initial?: TeacherInput;
  takenEmails: string[];
  /** Редактирование: id записи — для «Отправить приглашение повторно» */
  editId?: string;
  onClose: () => void;
  onSubmit: (values: TeacherInput) => Promise<void> | void;
};

type Errors = Partial<
  Record<"name" | "email" | "phone" | "subjectIds", string>
>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function TeacherModal({
  title,
  submitLabel,
  initial,
  takenEmails,
  editId,
  onClose,
  onSubmit,
}: Props) {
  const subjects = useSubjects();
  const { departments } = useDatabase();
  const [values, setValues] = useState<TeacherInput>(
    initial ?? {
      name: "",
      email: "",
      phone: "",
      department: departments[0]?.name ?? "",
      position: POSITIONS[3],
      subjectIds: [],
      status: "Активен",
    },
  );
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  function update<K extends keyof TeacherInput>(
    key: K,
    value: TeacherInput[K],
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function toggleSubject(subject: string) {
    update(
      "subjectIds",
      values.subjectIds.includes(subject)
        ? values.subjectIds.filter((s) => s !== subject)
        : [...values.subjectIds, subject],
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const name = values.name.trim().replace(/\s+/g, " ");
    const email = values.email.trim().toLowerCase();
    const phone = values.phone.trim();

    const next: Errors = {};
    if (name.split(" ").length < 2) next.name = "Укажите фамилию и имя";
    if (!EMAIL_RE.test(email)) next.email = "Некорректный email";
    else if (takenEmails.includes(email))
      next.email = "Преподаватель с таким email уже есть";
    if (phone && phone.replace(/\D/g, "").length < 10)
      next.phone = "Номер слишком короткий";
    if (values.subjectIds.length === 0)
      next.subjectIds = "Выберите хотя бы одну дисциплину";

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() => onSubmit({ ...values, name, email, phone }));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <div className="col-span-2">
            <Field label="ФИО" error={errors.name}>
              <input
                autoFocus
                value={values.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder="Фамилия Имя Отчество"
                className={fieldClass}
              />
            </Field>
          </div>
          <Field label="Email" error={errors.email}>
            <input
              type="email"
              value={values.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder="teacher@blk.edu"
              className={fieldClass}
            />
          </Field>
          <Field label="Телефон" error={errors.phone}>
            <input
              type="tel"
              value={values.phone}
              onChange={(e) => update("phone", e.target.value)}
              placeholder="+7 700 000 00 00"
              className={fieldClass}
            />
          </Field>
          <Field label="Кафедра">
            <select
              value={values.department}
              onChange={(e) => update("department", e.target.value)}
              className={fieldClass}
            >
              <option value="">Без кафедры</option>
              {departments.map((d) => (
                <option key={d.id}>{d.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Должность">
            <select
              value={values.position}
              onChange={(e) => update("position", e.target.value)}
              className={fieldClass}
            >
              {POSITIONS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>

          <fieldset className="col-span-2 flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-[#c9c9cf]">
              Дисциплины
              {values.subjectIds.length > 0 && (
                <span className="ml-1.5 text-blk-muted">
                  · {values.subjectIds.length}
                </span>
              )}
            </legend>
            <div className="flex flex-wrap gap-2">
              {subjects.map((subject) => {
                const active = values.subjectIds.includes(subject.id);
                return (
                  <button
                    key={subject.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSubject(subject.id)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                      active
                        ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                        : "border-blk-border bg-[#17171b] text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                    }`}
                  >
                    {active && <Check className="size-3" strokeWidth={3} />}
                    {subject.name}
                  </button>
                );
              })}
            </div>
            {errors.subjectIds && (
              <span className="text-xs text-[#ff5c8a]">
                {errors.subjectIds}
              </span>
            )}
          </fieldset>

          <div className="col-span-2">
            <Field label="Статус">
              <select
                value={values.status}
                onChange={(e) =>
                  update("status", e.target.value as TeacherStatus)
                }
                className={fieldClass}
              >
                {TEACHER_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        {editId ? (
          <ResendInvite kind="teachers" id={editId} email={values.email} />
        ) : (
          <p className="mx-6 mb-5 text-xs text-blk-muted">
            После сохранения на email придёт приглашение: ссылка, чтобы задать
            пароль и войти в кабинет.
          </p>
        )}

        <ModalActions
          submitLabel={submitLabel}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
