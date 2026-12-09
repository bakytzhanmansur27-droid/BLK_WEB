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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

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
    if (name.split(" ").length < 2) next.name = tr("admin.student_modal.ukazhite_familiyu_i_imya");
    if (!EMAIL_RE.test(email)) next.email = tr("admin.student_modal.nekorrektnyy_email");
    else if (takenEmails.includes(email))
      next.email = tr("admin.teacher_modal.prepodavatel_s_takim_email_uzhe");
    if (phone && phone.replace(/\D/g, "").length < 10)
      next.phone = tr("admin.teacher_modal.nomer_slishkom_korotkiy");
    if (values.subjectIds.length === 0)
      next.subjectIds = tr("admin.teacher_modal.vyberite_hotya_by_odnu_disciplinu");

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() => onSubmit({ ...values, name, email, phone }));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <div className="col-span-2">
            <Field label={valueLabel("ФИО")} error={errors.name}>
              <input
                autoFocus
                value={values.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder={tr("admin.student_modal.familiya_imya_otchestvo")}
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
          <Field label={valueLabel("Телефон")} error={errors.phone}>
            <input
              type="tel"
              value={values.phone}
              onChange={(e) => update("phone", e.target.value)}
              placeholder="+7 700 000 00 00"
              className={fieldClass}
            />
          </Field>
          <Field label={valueLabel("Кафедра")}>
            <select
              value={values.department}
              onChange={(e) => update("department", e.target.value)}
              className={fieldClass}
            >
              <option value="">{tr("admin.teacher_modal.bez_kafedry")}</option>
              {departments.map((d) => (
                <option key={d.id}>{d.name}</option>
              ))}
            </select>
          </Field>
          <Field label={valueLabel("Должность")}>
            <select
              value={values.position}
              onChange={(e) => update("position", e.target.value)}
              className={fieldClass}
            >
              {POSITIONS.map((p) => (
                <option key={p} value={p}>{valueLabel(p)}</option>
              ))}
            </select>
          </Field>

          <fieldset className="col-span-2 flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-[#c9c9cf]">
              {tr("common.value.1lgx8ec")}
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
                        : "border-blk-border bg-(--blk-surface) text-[#c9c9cf] hover:border-(--blk-border-strong) hover:text-blk-text"
                    }`}
                  >
                    {active && <Check className="size-3" strokeWidth={3} />}
                    {subject.name}
                  </button>
                );
              })}
            </div>
            {errors.subjectIds && (
              <span className="text-xs text-[#ff5c6c]">
                {errors.subjectIds}
              </span>
            )}
          </fieldset>

          <div className="col-span-2">
            <Field label={valueLabel("Статус")}>
              <select
                value={values.status}
                onChange={(e) =>
                  update("status", e.target.value as TeacherStatus)
                }
                className={fieldClass}
              >
                {TEACHER_STATUSES.map((s) => (
                  <option key={s}>{valueLabel(s)}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        {editId ? (
          <ResendInvite kind="teachers" id={editId} email={values.email} />
        ) : (
          <p className="mx-6 mb-5 text-xs text-blk-muted">
            {tr("admin.student_modal.posle_sohraneniya_na_email_pridet")}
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
