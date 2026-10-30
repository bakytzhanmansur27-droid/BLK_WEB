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
  CONTROL_FORMS,
  HOURS_PER_CREDIT,
  SEMESTERS,
  shortName,
  type ControlForm,
  type CurriculumInput,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";

type Props = {
  title: string;
  submitLabel: string;
  initial: CurriculumInput;
  /** id редактируемой записи — чтобы не считать её дублем */
  editId?: string;
  onClose: () => void;
  onSubmit: (values: CurriculumInput) => Promise<void> | void;
};

type Errors = Partial<Record<"subjectId" | "hours" | "credits", string>>;

export function CurriculumModal({
  title,
  submitLabel,
  initial,
  editId,
  onClose,
  onSubmit,
}: Props) {
  const db = useDatabase();
  const [values, setValues] = useState({
    ...initial,
    hours: String(initial.hours),
    credits: String(initial.credits),
  });
  // Пока часы не правили вручную, они следуют за кредитами
  const [hoursTouched, setHoursTouched] = useState(Boolean(editId));
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  const subjects = [...db.subjects].sort((a, b) =>
    a.name.localeCompare(b.name, "ru"),
  );
  // Сначала те, у кого дисциплина в профиле; неактивных не предлагаем
  const teachers = db.teachers
    .filter(
      (t) =>
        (t.status !== "Неактивен" && !t.archivedAt) ||
        t.id === values.teacherId,
    )
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const leading = teachers.filter((t) =>
    t.subjectIds.includes(values.subjectId),
  );
  const others = teachers.filter(
    (t) => !t.subjectIds.includes(values.subjectId),
  );

  function update<K extends keyof typeof values>(
    key: K,
    value: (typeof values)[K],
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function setCredits(raw: string) {
    update("credits", raw);
    const credits = Number(raw);
    if (!hoursTouched && Number.isInteger(credits) && credits > 0)
      update("hours", String(credits * HOURS_PER_CREDIT));
  }

  function setSubject(subjectId: string) {
    update("subjectId", subjectId);
    const subject = db.subjects.find((s) => s.id === subjectId);
    if (subject && !editId) setCredits(String(subject.credits));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const hours = Number(values.hours);
    const credits = Number(values.credits);
    const next: Errors = {};
    if (!values.subjectId) next.subjectId = "Выберите дисциплину";
    else if (
      db.curriculum.some(
        (c) =>
          c.id !== editId &&
          c.group === values.group &&
          c.semester === values.semester &&
          c.subjectId === values.subjectId,
      )
    )
      next.subjectId = "Уже есть в плане на этот семестр";
    if (!Number.isInteger(credits) || credits < 1 || credits > 15)
      next.credits = "От 1 до 15";
    if (!Number.isInteger(hours) || hours < 1 || hours > 900)
      next.hours = "От 1 до 900";

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() => onSubmit({ ...values, hours, credits }));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <Field label="Группа">
            <select
              value={values.group}
              onChange={(e) => update("group", e.target.value)}
              className={fieldClass}
            >
              {db.groups.map((g) => (
                <option key={g.id}>{g.id}</option>
              ))}
            </select>
          </Field>
          <Field label="Семестр">
            <select
              value={values.semester}
              onChange={(e) => update("semester", Number(e.target.value))}
              className={fieldClass}
            >
              {SEMESTERS.map((s) => (
                <option key={s} value={s}>
                  {s} семестр
                </option>
              ))}
            </select>
          </Field>
          <div className="col-span-2">
            <Field label="Дисциплина" error={errors.subjectId}>
              <select
                autoFocus
                value={values.subjectId}
                onChange={(e) => setSubject(e.target.value)}
                className={fieldClass}
              >
                <option value="" disabled>
                  Выберите дисциплину
                </option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Кредиты" error={errors.credits}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={15}
              value={values.credits}
              onChange={(e) => setCredits(e.target.value)}
              className={fieldClass}
            />
          </Field>
          <Field label="Часы" error={errors.hours}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={900}
              value={values.hours}
              onChange={(e) => {
                setHoursTouched(true);
                update("hours", e.target.value);
              }}
              className={fieldClass}
            />
          </Field>
          <div className="col-span-2">
            <Field label="Форма контроля (необязательно)">
              <select
                value={values.control ?? ""}
                onChange={(e) =>
                  update(
                    "control",
                    (e.target.value || null) as ControlForm | null,
                  )
                }
                className={fieldClass}
              >
                <option value="">Не указана</option>
                {CONTROL_FORMS.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="col-span-2">
            <Field label="Ведущий преподаватель">
              <select
                value={values.teacherId ?? ""}
                onChange={(e) => update("teacherId", e.target.value || null)}
                className={fieldClass}
              >
                <option value="">Не назначен</option>
                {leading.length > 0 && (
                  <optgroup label="Ведут эту дисциплину">
                    {leading.map((t) => (
                      <option key={t.id} value={t.id}>
                        {shortName(t.name)} · {t.position}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Остальные преподаватели">
                  {others.map((t) => (
                    <option key={t.id} value={t.id}>
                      {shortName(t.name)}
                      {t.department ? ` · ${t.department}` : ""}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
          </div>
          <p className="col-span-2 -mt-1 text-xs text-blk-muted">
            1 кредит = {HOURS_PER_CREDIT} академических часов — часы
            пересчитываются, пока их не изменили вручную.
          </p>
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
