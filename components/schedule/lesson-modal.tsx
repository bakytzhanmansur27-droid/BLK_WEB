"use client";

import { DoorOpen, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  DAYS,
  formatRoom,
  freeRooms,
  groupRoster,
  LESSON_TYPES,
  lessonConflictDetails,
  shortName,
  slots,
  workingTeachers,
  type LessonInput,
  type LessonSaveOptions,
  type LessonType,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Props = {
  /** Новая пара: день, слот, группа; редактирование — все поля */
  initial: Pick<LessonInput, "day" | "slot" | "group"> & Partial<LessonInput>;
  /** id редактируемой пары: она не конфликтует сама с собой */
  editId?: string;
  onClose: () => void;
  onSubmit: (
    values: LessonInput,
    options: LessonSaveOptions,
  ) => Promise<void> | void;
};

type Errors = Partial<Record<"subjectId" | "teacherId" | "roomId", string>>;

export function LessonModal({ initial, editId, onClose, onSubmit }: Props) {
  const db = useDatabase();
  const [values, setValues] = useState<LessonInput>({
    subjectId: "",
    type: "Лекция",
    teacherId: "",
    roomId: "",
    ...initial,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  const teachers = workingTeachers(db);
  // Сначала — те, кто ведёт выбранную дисциплину
  const matching = teachers.filter((t) =>
    t.subjectIds.includes(values.subjectId),
  );
  const others = teachers.filter(
    (t) => !t.subjectIds.includes(values.subjectId),
  );

  // Конфликты считаются сразу, по мере заполнения формы
  const conflicts = lessonConflictDetails(db, values, editId);
  const students = groupRoster(db, values.group).length;
  const free = freeRooms(db, values.day, values.slot, values.group, editId);
  const freeIds = new Set(free.map((r) => r.id));
  const busyRooms = new Set(
    db.lessons
      .filter(
        (l) =>
          l.id !== editId && l.day === values.day && l.slot === values.slot,
      )
      .map((l) => l.roomId),
  );

  function update<K extends keyof LessonInput>(key: K, value: LessonInput[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const next: Errors = {};
    if (!values.subjectId) next.subjectId = tr("admin.lesson_modal.vyberite_predmet");
    if (!values.teacherId) next.teacherId = tr("admin.lesson_modal.vyberite_prepodavatelya");
    if (!values.roomId) next.roomId = tr("admin.lesson_modal.vyberite_auditoriyu");

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    // Кнопка при конфликтах — «Всё равно сохранить»: нажатие и есть подтверждение
    void submit(() =>
      onSubmit(values, { confirmConflicts: conflicts.length > 0 }),
    );
  }

  const saveLabel = editId ? tr("common.avatar_cropper.sohranit") : tr("admin.students_view.dobavit");

  return (
    <Modal
      title={editId ? tr("admin.lesson_modal.redaktirovat_zanyatie") : tr("admin.lesson_modal.dobavit_zanyatie")}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <div className="col-span-2">
            <Field label={tr("admin.lesson_modal.nazvanie_predmeta")} error={errors.subjectId}>
              <select
                autoFocus
                value={values.subjectId}
                onChange={(e) => update("subjectId", e.target.value)}
                className={fieldClass}
              >
                <option value="" disabled>
                  {tr("admin.lesson_modal.vyberite_predmet")}
                </option>
                {db.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={valueLabel("Тип занятия")}>
            <select
              value={values.type}
              onChange={(e) => update("type", e.target.value as LessonType)}
              className={fieldClass}
            >
              {LESSON_TYPES.map((t) => (
                <option key={t}>{valueLabel(t)}</option>
              ))}
            </select>
          </Field>
          <Field label={valueLabel("Группа")}>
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
          <Field label={valueLabel("Преподаватель")} error={errors.teacherId}>
            <select
              value={values.teacherId}
              onChange={(e) => update("teacherId", e.target.value)}
              className={fieldClass}
            >
              <option value="" disabled>
                {tr("admin.lesson_modal.vyberite_prepodavatelya")}
              </option>
              {matching.length > 0 && (
                <optgroup label={tr("admin.lesson_modal.vedut_disciplinu")}>
                  {matching.map((t) => (
                    <option key={t.id} value={t.id}>
                      {shortName(t.name)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup
                label={matching.length > 0 ? tr("admin.lesson_modal.ostalnye") : tr("admin.teachers_view.prepodavateli")}
              >
                {others.map((t) => (
                  <option key={t.id} value={t.id}>
                    {shortName(t.name)}
                  </option>
                ))}
              </optgroup>
            </select>
          </Field>
          <Field label={valueLabel("Аудитория")} error={errors.roomId}>
            <select
              value={values.roomId}
              onChange={(e) => update("roomId", e.target.value)}
              className={fieldClass}
            >
              <option value="" disabled>
                {tr("admin.lesson_modal.vyberite_auditoriyu")}
              </option>
              {db.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {tr("admin.lesson_modal.mest", { formatRoom: formatRoom(r.name), capacity: r.capacity })}
                  {valueLabel(busyRooms.has(r.id)
                    ? tr("admin.lesson_modal.zanyata")
                    : r.capacity < students
                      ? tr("admin.lesson_modal.malo_mest")
                      : "")}
                </option>
              ))}
            </select>
          </Field>
          <Field label={valueLabel("День недели")}>
            <select
              value={values.day}
              onChange={(e) => update("day", Number(e.target.value))}
              className={fieldClass}
            >
              {DAYS.map((d, i) => (
                <option key={d.full} value={i}>
                  {d.full}
                </option>
              ))}
            </select>
          </Field>
          <Field label={tr("admin.lesson_modal.vremya_pary")}>
            <select
              value={values.slot}
              onChange={(e) => update("slot", Number(e.target.value))}
              className={fieldClass}
            >
              {slots().map((s, i) => (
                <option key={s.start} value={i}>
                  {tr("admin.lesson_modal.para", { value: i + 1, start: s.start, end: s.end })}
                </option>
              ))}
            </select>
          </Field>

          {/* Подсказка: свободные аудитории на этот день и пару */}
          <div className="col-span-2 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs text-blk-muted">
              <DoorOpen className="size-3.5 text-blk-accent" />
              {free.length > 0
                ? tr("admin.lesson_modal.svobodny_v_para_i_vmeschayut", { toLowerCase: DAYS[values.day].short.toLowerCase(), value: values.slot + 1, group: values.group, students })
                : tr("admin.lesson_modal.v_para_net_svobodnyh_auditoriy", { toLowerCase: DAYS[values.day].short.toLowerCase(), value: values.slot + 1, students })}
            </div>
            {free.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {free.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={values.roomId === r.id}
                    onClick={() => update("roomId", r.id)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      values.roomId === r.id
                        ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                        : "border-blk-border text-[#c9c9cf] hover:border-blk-accent/40 hover:text-blk-text"
                    }`}
                  >
                    {tr("admin.lesson_modal.mest_2", { formatRoom: formatRoom(r.name), capacity: r.capacity, type: valueLabel(r.type) })}
                  </button>
                ))}
              </div>
            )}
            {values.roomId &&
              !freeIds.has(values.roomId) &&
              free.length > 0 && (
                <div className="mt-2 text-xs text-blk-muted">
                  {tr("admin.lesson_modal.vybrannaya_auditoriya_ne_podhodit_vozmit")}
                </div>
              )}
          </div>

          {conflicts.length > 0 && (
            <div
              role="alert"
              className="col-span-2 rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/10 px-3.5 py-3 text-xs text-[#ff8fae]"
            >
              <div className="flex items-center gap-2 font-medium">
                <TriangleAlert className="size-4 shrink-0" />
                {conflicts.length === 1
                  ? tr("admin.lesson_modal.konflikt_v_eto_vremya")
                  : tr("admin.lesson_modal.konfliktov_v_eto_vremya", { count: conflicts.length })}
              </div>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-9 text-[#ffc2d2]">
                {conflicts.map((c) => (
                  <li key={`${c.kind}:${c.lessonId ?? ""}`}>{c.text}</li>
                ))}
              </ul>
              <p className="mt-2 text-[#ff8fae]/80">
                {tr("admin.lesson_modal.sohranit_mozhno_no_tolko_osoznanno")}
              </p>
            </div>
          )}
        </div>

        <ModalActions
          submitLabel={conflicts.length > 0 ? tr("admin.lesson_modal.vse_ravno_sohranit") : saveLabel}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
