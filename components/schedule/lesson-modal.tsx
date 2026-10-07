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
    if (!values.subjectId) next.subjectId = "Выберите предмет";
    if (!values.teacherId) next.teacherId = "Выберите преподавателя";
    if (!values.roomId) next.roomId = "Выберите аудиторию";

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    // Кнопка при конфликтах — «Всё равно сохранить»: нажатие и есть подтверждение
    void submit(() =>
      onSubmit(values, { confirmConflicts: conflicts.length > 0 }),
    );
  }

  const saveLabel = editId ? "Сохранить" : "Добавить";

  return (
    <Modal
      title={editId ? "Редактировать занятие" : "Добавить занятие"}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <div className="col-span-2">
            <Field label="Название предмета" error={errors.subjectId}>
              <select
                autoFocus
                value={values.subjectId}
                onChange={(e) => update("subjectId", e.target.value)}
                className={fieldClass}
              >
                <option value="" disabled>
                  Выберите предмет
                </option>
                {db.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Тип занятия">
            <select
              value={values.type}
              onChange={(e) => update("type", e.target.value as LessonType)}
              className={fieldClass}
            >
              {LESSON_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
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
          <Field label="Преподаватель" error={errors.teacherId}>
            <select
              value={values.teacherId}
              onChange={(e) => update("teacherId", e.target.value)}
              className={fieldClass}
            >
              <option value="" disabled>
                Выберите преподавателя
              </option>
              {matching.length > 0 && (
                <optgroup label="Ведут дисциплину">
                  {matching.map((t) => (
                    <option key={t.id} value={t.id}>
                      {shortName(t.name)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup
                label={matching.length > 0 ? "Остальные" : "Преподаватели"}
              >
                {others.map((t) => (
                  <option key={t.id} value={t.id}>
                    {shortName(t.name)}
                  </option>
                ))}
              </optgroup>
            </select>
          </Field>
          <Field label="Аудитория" error={errors.roomId}>
            <select
              value={values.roomId}
              onChange={(e) => update("roomId", e.target.value)}
              className={fieldClass}
            >
              <option value="" disabled>
                Выберите аудиторию
              </option>
              {db.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRoom(r.name)} · {r.capacity} мест
                  {busyRooms.has(r.id)
                    ? " · занята"
                    : r.capacity < students
                      ? " · мало мест"
                      : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="День недели">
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
          <Field label="Время пары">
            <select
              value={values.slot}
              onChange={(e) => update("slot", Number(e.target.value))}
              className={fieldClass}
            >
              {slots().map((s, i) => (
                <option key={s.start} value={i}>
                  {i + 1} пара · {s.start}–{s.end}
                </option>
              ))}
            </select>
          </Field>

          {/* Подсказка: свободные аудитории на этот день и пару */}
          <div className="col-span-2 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs text-blk-muted">
              <DoorOpen className="size-3.5 text-blk-accent" />
              {free.length > 0
                ? `Свободны в ${DAYS[values.day].short.toLowerCase()}, ${values.slot + 1} пара, и вмещают ${values.group} (${students} студ.):`
                : `В ${DAYS[values.day].short.toLowerCase()}, ${values.slot + 1} пара, нет свободных аудиторий на ${students} студ.`}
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
                    {formatRoom(r.name)} · {r.capacity} мест · {r.type}
                  </button>
                ))}
              </div>
            )}
            {values.roomId &&
              !freeIds.has(values.roomId) &&
              free.length > 0 && (
                <div className="mt-2 text-xs text-blk-muted">
                  Выбранная аудитория не подходит — возьмите одну из свободных.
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
                  ? "Конфликт в это время"
                  : `Конфликтов в это время: ${conflicts.length}`}
              </div>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-9 text-[#ffc2d2]">
                {conflicts.map((c) => (
                  <li key={`${c.kind}:${c.lessonId ?? ""}`}>{c.text}</li>
                ))}
              </ul>
              <p className="mt-2 text-[#ff8fae]/80">
                Сохранить можно, но только осознанно — кнопкой «Всё равно
                сохранить».
              </p>
            </div>
          )}
        </div>

        <ModalActions
          submitLabel={conflicts.length > 0 ? "Всё равно сохранить" : saveLabel}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
