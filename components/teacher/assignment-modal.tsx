"use client";

import { Paperclip, Upload, X } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { useNow } from "@/components/ui/use-now";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  addDays,
  almatyDate,
  almatyIso,
  ASSIGNMENT_DESCRIPTION_MAX,
  ASSIGNMENT_TITLE_MAX,
  formatClock,
  subjectName,
  teacherSubjectsByGroup,
  type Assignment,
  type AssignmentInput,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  ACCEPTED_MATERIALS,
  fileExtension,
  formatSize,
  MAX_MATERIAL_MB,
} from "./assignments-data";
import { useTeacherId } from "./data";

type Values = {
  group: string;
  subjectId: string;
  title: string;
  description: string;
  date: string;
  time: string;
  maxScore: string;
};

type Errors = Partial<Record<keyof Values | "form", string>>;

/**
 * Новое задание или правка своего: группа и дисциплина — только те, что
 * преподаватель ведёт; файлы условия — загрузить сразу или выбрать из уже
 * загруженных материалов (станут файлами задания).
 */
export function AssignmentModal({
  assignment,
  onClose,
}: {
  /** Нет — новое задание */
  assignment?: Assignment;
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const [pending, submit] = usePendingSubmit();
  const now = useNow();
  const teaches = teacherSubjectsByGroup(db, teacherId);
  const submitted = assignment
    ? db.submissions.filter((s) => s.assignmentId === assignment.id).length
    : 0;

  const [values, setValues] = useState<Values>(() => {
    if (assignment)
      return {
        group: assignment.group,
        subjectId: assignment.subjectId,
        title: assignment.title,
        description: assignment.description,
        date: almatyDate(assignment.deadline),
        time: formatClock(assignment.deadline),
        maxScore: String(assignment.maxScore),
      };
    // По умолчанию — через неделю, 23:59
    const first = teaches[0];
    return {
      group: first?.group ?? "",
      subjectId: first?.subjectIds[0] ?? "",
      title: "",
      description: "",
      date: almatyDate(addDays(new Date(), 7).toISOString()),
      time: "23:59",
      maxScore: "100",
    };
  });
  const [errors, setErrors] = useState<Errors>({});
  // Новые файлы — загрузятся после сохранения задания
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  // Уже загруженные материалы, которые будут файлами задания
  const attachedNow = assignment
    ? db.materials.filter((m) => m.assignmentId === assignment.id)
    : [];
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(attachedNow.map((m) => m.id)),
  );
  const inputRef = useRef<HTMLInputElement>(null);

  const subjects =
    teaches.find((t) => t.group === values.group)?.subjectIds ?? [];
  // Можно выбрать: файлы этого задания и свои материалы без задания
  // (прикрепляется ссылка на файл — сам материал остаётся где был)
  const attachedFiles = new Set(attachedNow.map((m) => m.storagePath));
  const library = [
    ...attachedNow,
    ...db.materials.filter(
      (m) =>
        m.teacherId === teacherId &&
        !m.assignmentId &&
        !attachedFiles.has(m.storagePath),
    ),
  ];

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  }

  function changeGroup(group: string) {
    const ids = teaches.find((t) => t.group === group)?.subjectIds ?? [];
    setValues((v) => ({
      ...v,
      group,
      subjectId: ids.includes(v.subjectId) ? v.subjectId : (ids[0] ?? ""),
    }));
    setErrors({});
  }

  function addFiles(e: ChangeEvent<HTMLInputElement>) {
    const ok: File[] = [];
    for (const file of Array.from(e.target.files ?? [])) {
      if (!ACCEPTED_MATERIALS.includes(fileExtension(file.name)))
        toast.error("Неподдерживаемый формат", {
          description: `«${file.name}»: допустимы PDF, Word, PowerPoint, Excel, ZIP, TXT`,
        });
      else if (file.size > MAX_MATERIAL_MB * 1024 * 1024)
        toast.error("Файл слишком большой", {
          description: `«${file.name}» больше ${MAX_MATERIAL_MB} МБ`,
        });
      else ok.push(file);
    }
    setFiles((prev) => [...prev, ...ok]);
    e.target.value = "";
  }

  function validate(now: number): AssignmentInput | null {
    const next: Errors = {};
    const title = values.title.trim();
    if (!values.group) next.group = "Выберите группу";
    if (!values.subjectId) next.subjectId = "Выберите дисциплину";
    if (!title) next.title = "Введите название";
    else if (title.length > ASSIGNMENT_TITLE_MAX)
      next.title = `Не длиннее ${ASSIGNMENT_TITLE_MAX} символов`;
    if (values.description.length > ASSIGNMENT_DESCRIPTION_MAX)
      next.description = `Не длиннее ${ASSIGNMENT_DESCRIPTION_MAX} символов`;
    const deadline =
      values.date && values.time ? almatyIso(values.date, values.time) : "";
    if (!deadline || Number.isNaN(Date.parse(deadline)))
      next.date = "Укажите дату и время";
    else if (
      Date.parse(deadline) <= now &&
      (!assignment || Date.parse(deadline) !== Date.parse(assignment.deadline))
    )
      next.date = "Дедлайн должен быть в будущем";
    const max = Number(values.maxScore);
    if (!Number.isInteger(max) || max < 1 || max > 100)
      next.maxScore = "Целое число от 1 до 100";
    setErrors(next);
    if (Object.keys(next).length) return null;
    return {
      group: values.group,
      subjectId: values.subjectId,
      title,
      description: values.description.trim(),
      deadline,
      maxScore: max,
    };
  }

  function save(e: FormEvent) {
    e.preventDefault();
    // Точная проверка срока — ещё и в api (checkAssignment)
    const input = validate(now?.getTime() ?? 0);
    if (!input) return;
    void submit(async () => {
      let id: string;
      try {
        if (assignment) {
          // Срок не меняли — оставляем исходную строку (секунды, пояс)
          await api.updateAssignment(assignment.id, {
            ...input,
            deadline:
              Date.parse(input.deadline) === Date.parse(assignment.deadline)
                ? assignment.deadline
                : input.deadline,
          });
          id = assignment.id;
        } else {
          id = (await api.createAssignment(input)).id;
        }
      } catch (err) {
        toastDataError(err, "Задание не сохранено");
        return;
      }

      // Файлы: прикрепить выбранные, открепить снятые, загрузить новые
      const failed: string[] = [];
      for (const m of library) {
        const want = picked.has(m.id);
        const has = m.assignmentId === id;
        if (want === has) continue;
        try {
          if (want) await api.attachMaterial(m.id, id);
          else await api.detachMaterial(m.id);
        } catch {
          failed.push(m.name);
        }
      }
      for (const [i, file] of files.entries()) {
        try {
          await api.uploadMaterial(
            {
              file,
              category: "Лабораторная",
              group: input.group,
              assignmentId: id,
            },
            (p) =>
              setProgress(
                `Загрузка ${i + 1} из ${files.length} · ${Math.round(p)}%`,
              ),
          );
        } catch {
          failed.push(file.name);
        }
      }
      setProgress(null);

      const what = `${input.group} · ${subjectName(db, input.subjectId)}`;
      if (failed.length)
        toast.error("Задание сохранено, но не все файлы прикреплены", {
          description: failed.join(", "),
        });
      else
        toast.success(assignment ? "Задание изменено" : "Задание создано", {
          description: assignment
            ? `${input.title} · ${what}`
            : `${input.title} · ${what} — студенты группы уже видят его`,
        });
      onClose();
    });
  }

  if (!teaches.length)
    return (
      <Modal title="Новое задание" onClose={onClose}>
        <p className="px-6 py-8 text-sm text-blk-muted">
          У вас пока нет групп: задание можно создать для группы, у которой вы
          ведёте занятия по расписанию или учебному плану.
        </p>
      </Modal>
    );

  const locked = submitted > 0;

  return (
    <Modal
      title={assignment ? "Редактировать задание" : "Новое задание"}
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <form onSubmit={save} noValidate>
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
          <Field label="Группа" error={errors.group}>
            <select
              value={values.group}
              disabled={locked}
              onChange={(e) => changeGroup(e.target.value)}
              className={fieldClass}
            >
              {teaches.map((t) => (
                <option key={t.group}>{t.group}</option>
              ))}
            </select>
          </Field>
          <Field label="Дисциплина" error={errors.subjectId}>
            <select
              value={values.subjectId}
              disabled={locked}
              onChange={(e) => set("subjectId", e.target.value)}
              className={fieldClass}
            >
              {subjects.map((id) => (
                <option key={id} value={id}>
                  {subjectName(db, id)}
                </option>
              ))}
            </select>
          </Field>
          {locked && (
            <p className="-mt-2 text-xs text-amber-300 sm:col-span-2">
              Сдано работ: {submitted} — группу и дисциплину уже не изменить
            </p>
          )}

          <div className="sm:col-span-2">
            <Field label="Название" error={errors.title}>
              <input
                autoFocus={!assignment}
                value={values.title}
                maxLength={ASSIGNMENT_TITLE_MAX}
                onChange={(e) => set("title", e.target.value)}
                placeholder="Лабораторная №5: графы"
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Описание" error={errors.description}>
              <textarea
                rows={4}
                value={values.description}
                maxLength={ASSIGNMENT_DESCRIPTION_MAX}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Что нужно сделать, формат сдачи, критерии оценки"
                className={`${fieldClass} resize-y`}
              />
            </Field>
          </div>

          <Field label="Дедлайн — дата" error={errors.date}>
            <input
              type="date"
              value={values.date}
              onChange={(e) => set("date", e.target.value)}
              className={fieldClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Время (Алматы)">
              <input
                type="time"
                value={values.time}
                onChange={(e) => set("time", e.target.value)}
                className={fieldClass}
              />
            </Field>
            <Field label="Макс. балл" error={errors.maxScore}>
              <input
                inputMode="numeric"
                value={values.maxScore}
                onChange={(e) =>
                  set("maxScore", e.target.value.replace(/\D/g, "").slice(0, 3))
                }
                className={fieldClass}
              />
            </Field>
          </div>

          <div className="flex flex-col gap-2 sm:col-span-2">
            <span className="text-xs font-medium text-[#c9c9cf]">
              Файлы задания (методичка, условие)
            </span>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPTED_MATERIALS.join(",")}
              onChange={addFiles}
              aria-label="Загрузить файлы задания"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#3a3a42] bg-[#141417] px-4 py-3 text-sm text-[#c9c9cf] transition-colors hover:border-blk-accent/60 hover:text-blk-text"
            >
              <Upload className="size-4 text-blk-accent" />
              Загрузить с компьютера
              <span className="text-xs text-blk-muted">
                · до {MAX_MATERIAL_MB} МБ
              </span>
            </button>
            {files.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {files.map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    className="flex items-center gap-2 rounded-xl bg-[#17171b] px-3 py-2 text-sm"
                  >
                    <Paperclip className="size-4 shrink-0 text-blk-accent" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="text-xs text-blk-muted">
                      {formatSize(f.size)} · новый
                    </span>
                    <button
                      type="button"
                      aria-label={`Убрать ${f.name}`}
                      onClick={() =>
                        setFiles((prev) => prev.filter((_, j) => j !== i))
                      }
                      className="rounded-lg p-1 text-blk-muted hover:text-[#ff8fae]"
                    >
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {library.length > 0 && (
              <fieldset className="rounded-xl border border-blk-border p-3">
                <legend className="px-1 text-xs text-blk-muted">
                  или выберите из загруженных материалов
                </legend>
                <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto">
                  {library.map((m) => (
                    <li key={m.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-[#17171b]">
                        <input
                          type="checkbox"
                          checked={picked.has(m.id)}
                          onChange={(e) =>
                            setPicked((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(m.id);
                              else next.delete(m.id);
                              return next;
                            })
                          }
                          className="size-4 accent-blk-accent"
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {m.name}
                        </span>
                        <span className="shrink-0 text-xs text-blk-muted">
                          {m.category} · {m.group ?? "все группы"}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
          </div>
          {progress && (
            <p className="text-xs text-blk-muted sm:col-span-2">{progress}</p>
          )}
        </div>
        <ModalActions
          submitLabel={assignment ? "Сохранить" : "Создать задание"}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
