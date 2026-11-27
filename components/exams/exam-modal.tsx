"use client";

import { TriangleAlert } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { useDatabase } from "@/lib/data/provider";
import { workingTeachers } from "@/lib/data/selectors";
import { examsApi } from "@/lib/exams/client";
import {
  cleanExamInput,
  emptyExamInput,
  EXAM_FORMATS,
  EXAM_KINDS,
  examErrors,
  findDuplicate,
  formatLabel,
  kindLabel,
  type Exam,
  type ExamErrors,
  type ExamInput,
} from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";

/** Без преподавателя в системе — ФИО текстом. */
const OUTSIDE = "__outside__";

/**
 * «Добавить экзамен» / «Изменить экзамен»: все поля, проверки
 * (examErrors — конец позже начала, дата обязательна) и предупреждение о
 * дубле группа + дисциплина + дата (сохранить всё равно можно).
 */
export function ExamModal({
  exam,
  groups,
  exams,
  teacherModulesOnly,
  onClose,
  onSaved,
}: {
  /** null — новый */
  exam: Exam | null;
  /** Группы, доступные пользователю */
  groups: string[];
  /** Все видимые — для предупреждения о дубле */
  exams: Exam[];
  /** Преподаватель: в выборе модуля — только свои */
  teacherModulesOnly: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useDatabase();
  const formId = useId();
  const [form, setForm] = useState<ExamInput>(() =>
    exam ? { ...exam } : emptyExamInput(groups[0] ?? ""),
  );
  const [teacherMode, setTeacherMode] = useState<string>(
    exam ? (exam.teacherId ?? (exam.teacherName ? OUTSIDE : "")) : "",
  );
  const [errors, setErrors] = useState<ExamErrors>({});
  const [pending, submit] = usePendingSubmit();

  const set = <K extends keyof ExamInput>(key: K, value: ExamInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const subjects = useMemo(
    () => [...new Set(db.subjects.map((s) => s.name))].sort((a, b) => a.localeCompare(b)),
    [db.subjects],
  );
  const teachers = useMemo(
    () => workingTeachers(db).sort((a, b) => a.name.localeCompare(b.name)),
    [db],
  );
  const modules = useMemo(
    () =>
      db.modules
        .filter(
          (m) =>
            m.group === form.group &&
            (!teacherModulesOnly || m.teacherId === teacherModulesOnly),
        )
        .map((m) => ({
          id: m.id,
          label: `${db.subjects.find((s) => s.id === m.subjectId)?.name ?? m.subjectId} — ${m.title}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [db, form.group, teacherModulesOnly],
  );
  const duplicate =
    form.subject && form.date ? findDuplicate(exams, form, exam?.id) : null;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const input = cleanExamInput({
      ...form,
      teacherId: teacherMode && teacherMode !== OUTSIDE ? teacherMode : null,
      teacherName: teacherMode === OUTSIDE ? form.teacherName : "",
      moduleId: modules.some((m) => m.id === form.moduleId) ? form.moduleId : null,
    });
    const found = examErrors(input);
    setErrors(found);
    if (Object.keys(found).length) return;
    void submit(async () => {
      try {
        if (exam) await examsApi.update(db, exam.id, input);
        else await examsApi.create(db, input);
        toast.success(exam ? tr("common.exams.saved") : tr("common.exams.added"));
        onSaved();
        onClose();
      } catch (err) {
        toastDataError(err);
      }
    });
  }

  return (
    <Modal
      title={exam ? tr("common.exams.edit_title") : tr("common.exams.add_title")}
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <form id={formId} onSubmit={onSubmit} noValidate>
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
        <Field label={tr("common.exams.f_group")} error={errors.group}>
          <select
            value={form.group}
            onChange={(e) => {
              set("group", e.target.value);
              set("moduleId", null);
            }}
            className={fieldClass}
          >
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("common.exams.f_subject")} error={errors.subject}>
          <input
            value={form.subject}
            onChange={(e) => set("subject", e.target.value)}
            list={`${formId}-subjects`}
            maxLength={220}
            className={fieldClass}
            required
          />
          <datalist id={`${formId}-subjects`}>
            {subjects.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label={tr("common.exams.f_kind")} error={errors.kind}>
          <select
            value={form.kind}
            onChange={(e) => set("kind", e.target.value as ExamInput["kind"])}
            className={fieldClass}
          >
            {EXAM_KINDS.map((k) => (
              <option key={k} value={k}>
                {kindLabel(k)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("common.exams.f_format")} error={errors.format}>
          <select
            value={form.format}
            onChange={(e) => set("format", e.target.value as ExamInput["format"])}
            className={fieldClass}
          >
            {EXAM_FORMATS.map((f) => (
              <option key={f} value={f}>
                {formatLabel(f)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("common.exams.f_date")} error={errors.date}>
          <input
            type="date"
            value={form.date}
            onChange={(e) => set("date", e.target.value)}
            className={fieldClass}
            required
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr("common.exams.f_start")} error={errors.startsAt}>
            <input
              type="time"
              value={form.startsAt}
              onChange={(e) => set("startsAt", e.target.value)}
              className={fieldClass}
              required
            />
          </Field>
          <Field label={tr("common.exams.f_end")} error={errors.endsAt}>
            <input
              type="time"
              value={form.endsAt}
              onChange={(e) => set("endsAt", e.target.value)}
              className={fieldClass}
              required
            />
          </Field>
        </div>
        <Field label={tr("common.exams.f_building")} error={errors.building}>
          <input
            value={form.building}
            onChange={(e) => set("building", e.target.value)}
            maxLength={120}
            className={fieldClass}
          />
        </Field>
        <Field label={tr("common.exams.f_room")} error={errors.room}>
          <input
            value={form.room}
            onChange={(e) => set("room", e.target.value)}
            maxLength={80}
            className={fieldClass}
          />
        </Field>
        <Field label={tr("common.exams.f_room_type")} error={errors.roomType}>
          <input
            value={form.roomType}
            onChange={(e) => set("roomType", e.target.value)}
            placeholder={tr("common.exams.f_room_type_ph")}
            maxLength={120}
            className={fieldClass}
          />
        </Field>
        <Field label={tr("common.exams.f_teacher")}>
          <select
            value={teacherMode}
            onChange={(e) => setTeacherMode(e.target.value)}
            className={fieldClass}
          >
            <option value="">{tr("common.exams.f_teacher_none")}</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value={OUTSIDE}>{tr("common.exams.f_teacher_outside")}</option>
          </select>
        </Field>
        {teacherMode === OUTSIDE && (
          <Field label={tr("common.exams.f_teacher_name")} error={errors.teacherName}>
            <input
              value={form.teacherName}
              onChange={(e) => set("teacherName", e.target.value)}
              maxLength={220}
              className={fieldClass}
            />
          </Field>
        )}
        <Field label={tr("common.exams.f_module")}>
          <select
            value={form.moduleId ?? ""}
            onChange={(e) => set("moduleId", e.target.value || null)}
            className={fieldClass}
          >
            <option value="">{tr("common.exams.f_module_none")}</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={tr("common.exams.f_note")} error={errors.note}>
            <textarea
              value={form.note}
              onChange={(e) => set("note", e.target.value)}
              maxLength={520}
              rows={2}
              className={fieldClass}
            />
          </Field>
        </div>
        <p className="text-sm text-blk-muted sm:col-span-2">
          {tr("common.exams.f_module_hint")}
        </p>
        {duplicate && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-xl bg-amber-300/10 px-3 py-2 text-sm text-amber-200 sm:col-span-2"
          >
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {tr("common.exams.duplicate", {
              group: duplicate.group,
              subject: duplicate.subject,
              time: `${duplicate.startsAt}–${duplicate.endsAt}`,
            })}
          </p>
        )}
        </div>
        <ModalActions
          submitLabel={exam ? tr("common.exams.save") : tr("common.exams.add")}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
