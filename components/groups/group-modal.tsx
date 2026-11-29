"use client";

import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  COURSES,
  GROUP_CODE_PLACEHOLDER,
  groupCodeError,
  normalizeGroupCode,
  shortName,
  specialtyLabel,
  STUDY_FORMS,
  type GroupInput,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Props = {
  title: string;
  submitLabel: string;
  /** Редактирование; новый код — переименование группы */
  initial?: GroupInput;
  onClose: () => void;
  onSubmit: (values: GroupInput) => Promise<void> | void;
};

type Errors = Partial<Record<"id", string>>;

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
      specialtyId: null,
      studyForm: null,
      curatorId: null,
      headmanId: null,
    },
  );
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  // Куратором не назначаем тех, кто больше не работает (текущего — оставляем)
  const curators = db.teachers
    .filter(
      (t) =>
        (t.status !== "Неактивен" && !t.archivedAt) ||
        t.id === values.curatorId,
    )
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  // Студенты группы — под сохранённым кодом (новый ещё не записан)
  const rosterId = initial?.id ?? values.id;
  const renaming =
    isEdit &&
    normalizeGroupCode(values.id) !== "" &&
    normalizeGroupCode(values.id) !== initial?.id;
  const candidates = db.students
    .filter(
      (s) =>
        s.group === rosterId &&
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
    const id = normalizeGroupCode(values.id);

    const next: Errors = {};
    const idError = groupCodeError(db.groups, id, initial?.id);
    if (idError) next.id = idError;

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() => onSubmit({ ...values, id }));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <Field label={tr("admin.group_modal.kod_gruppy")} error={errors.id}>
            <input
              autoFocus={!isEdit}
              value={values.id}
              onChange={(e) => update("id", e.target.value)}
              placeholder={GROUP_CODE_PLACEHOLDER()}
              className={`${fieldClass} font-mono`}
            />
          </Field>
          <Field label={valueLabel("Курс")}>
            <select
              value={values.course}
              onChange={(e) => update("course", Number(e.target.value))}
              className={fieldClass}
            >
              {COURSES.map((c) => (
                <option key={c} value={c}>
                  {tr("admin.student_modal.kurs", { c })}
                </option>
              ))}
            </select>
          </Field>
          <div className="col-span-2">
            <Field label={valueLabel("Специальность")}>
              <select
                autoFocus={isEdit}
                value={values.specialtyId ?? ""}
                onChange={(e) => update("specialtyId", e.target.value || null)}
                className={fieldClass}
              >
                <option value="">
                  {valueLabel(db.specialties.length
                    ? tr("admin.student_modal.ne_ukazana")
                    : tr("admin.group_modal.spravochnik_pust_razdel_specialnosti"))}
                </option>
                {db.specialties.map((s) => (
                  <option key={s.id} value={s.id}>
                    {specialtyLabel(s)} · {s.level.toLowerCase()}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={valueLabel("Форма обучения")}>
              <select
                value={values.studyForm ?? ""}
                onChange={(e) =>
                  update(
                    "studyForm",
                    (e.target.value || null) as GroupInput["studyForm"],
                  )
                }
                className={fieldClass}
              >
                <option value="">{tr("admin.student_modal.ne_ukazana")}</option>
                {STUDY_FORMS.map((f) => (
                  <option key={f} value={f}>
                    {valueLabel(f)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={valueLabel("Куратор")}>
              <select
                value={values.curatorId ?? ""}
                onChange={(e) => update("curatorId", e.target.value || null)}
                className={fieldClass}
              >
                <option value="">{tr("admin.curriculum_modal.ne_naznachen")}</option>
                {curators.map((t) => (
                  <option key={t.id} value={t.id}>
                    {shortName(t.name)}
                    {t.department ? ` · ${t.department}` : ""}
                  </option>
                ))}
              </select>
              <span className="text-xs text-blk-muted">
                {tr("admin.group_modal.curator_hint")}
              </span>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={tr("admin.group_card.starosta")}>
              <select
                value={values.headmanId ?? ""}
                onChange={(e) => update("headmanId", e.target.value || null)}
                disabled={candidates.length === 0}
                className={`${fieldClass} disabled:opacity-60`}
              >
                <option value="">
                  {valueLabel(candidates.length === 0
                    ? tr("admin.group_card.v_gruppe_poka_net_studentov")
                    : tr("admin.curriculum_modal.ne_naznachen"))}
                </option>
                {candidates.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {renaming && (
            <p className="col-span-2 text-xs text-blk-muted">
              {tr("admin.group_modal.gruppa_stanet_vo_vseh_razdelah", { normalizeGroupCode: normalizeGroupCode(values.id) })}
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
