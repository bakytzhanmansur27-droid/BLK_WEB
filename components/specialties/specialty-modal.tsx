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
  normalizeSpecialtyText,
  SPECIALTY_LEVELS,
  specialtyErrors,
  type SpecialtyErrors,
  type SpecialtyInput,
  type SpecialtyLevel,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Props = {
  title: string;
  submitLabel: string;
  /** Редактирование: id и прежние поля */
  initial?: SpecialtyInput & { id: string };
  onClose: () => void;
  onSubmit: (values: SpecialtyInput) => Promise<void> | void;
};

/** Типичный срок уровня: бакалавриат — 4 года, колледж — 3 г. 10 мес. */
const DEFAULT_MONTHS: Record<SpecialtyLevel, number> = {
  Бакалавриат: 48,
  Колледж: 46,
};

export function SpecialtyModal({
  title,
  submitLabel,
  initial,
  onClose,
  onSubmit,
}: Props) {
  const db = useDatabase();
  const firstLevel: SpecialtyLevel =
    initial?.level ??
    (db.institution.kind === "college" ? "Колледж" : "Бакалавриат");
  const months = initial ? initial.durationMonths : DEFAULT_MONTHS[firstLevel];
  const [values, setValues] = useState({
    code: initial?.code ?? "",
    name: initial?.name ?? "",
    level: firstLevel,
    departmentId: initial?.departmentId ?? "",
    years: months === null ? "" : String(Math.floor(months / 12)),
    months: months === null ? "" : String(months % 12),
  });
  const [errors, setErrors] = useState<SpecialtyErrors>({});
  const [pending, submit] = usePendingSubmit();

  function update<K extends keyof typeof values>(
    key: K,
    value: (typeof values)[K],
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
    const field = key === "years" || key === "months" ? "duration" : key;
    if (field in errors) setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const years = values.years.trim() === "" ? 0 : Number(values.years);
    const rest = values.months.trim() === "" ? 0 : Number(values.months);
    const empty = values.years.trim() === "" && values.months.trim() === "";
    const input: SpecialtyInput = {
      code: normalizeSpecialtyText(values.code),
      name: normalizeSpecialtyText(values.name),
      level: values.level,
      departmentId: values.departmentId || null,
      durationMonths: empty
        ? null
        : Number.isInteger(years) && Number.isInteger(rest) && rest < 12
          ? years * 12 + rest
          : NaN,
    };
    const next = specialtyErrors(
      db.specialties,
      db.departments,
      input,
      initial?.id,
    );
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    void submit(() => onSubmit(input));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <Field label={valueLabel("Код")} error={errors.code}>
            <input
              autoFocus
              value={values.code}
              onChange={(e) => update("code", e.target.value)}
              placeholder="6B06102"
              className={`${fieldClass} font-mono`}
            />
          </Field>
          <Field label={valueLabel("Уровень")}>
            <select
              value={values.level}
              onChange={(e) =>
                update("level", e.target.value as SpecialtyLevel)
              }
              className={fieldClass}
            >
              {SPECIALTY_LEVELS.map((l) => (
                <option key={l}>{valueLabel(l)}</option>
              ))}
            </select>
          </Field>
          <div className="col-span-2">
            <Field label={tr("admin.institution_view.nazvanie")} error={errors.name}>
              <input
                value={values.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder={tr("admin.specialty_modal.programmnaya_inzheneriya")}
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={valueLabel("Срок обучения")} error={errors.duration}>
              <div className="flex items-center gap-2">
                <div className="w-24">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={6}
                    aria-label={tr("admin.specialty_modal.let")}
                    value={values.years}
                    onChange={(e) => update("years", e.target.value)}
                    className={fieldClass}
                  />
                </div>
                <span className="text-sm text-blk-muted">{tr("admin.specialty_modal.let_2")}</span>
                <div className="w-24">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={11}
                    aria-label={tr("admin.specialty_modal.mesyacev")}
                    value={values.months}
                    onChange={(e) => update("months", e.target.value)}
                    className={fieldClass}
                  />
                </div>
                <span className="text-sm text-blk-muted">{tr("admin.specialty_modal.mes")}</span>
              </div>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={valueLabel("Кафедра")} error={errors.department}>
              <select
                value={values.departmentId}
                onChange={(e) => update("departmentId", e.target.value)}
                className={fieldClass}
              >
                <option value="">{tr("admin.student_modal.ne_ukazana")}</option>
                {db.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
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
