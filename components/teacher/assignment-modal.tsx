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
  teacherModules,
  type Assignment,
  type AssignmentInput,
  type Module,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  ACCEPTED_MATERIALS,
  fileExtension,
  formatSize,
  MAX_MATERIAL_MB,
} from "./assignments-data";
import { useTeacherId } from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Values = {
  moduleId: string;
  title: string;
  description: string;
  date: string;
  time: string;
  maxScore: string;
};

type Errors = Partial<Record<keyof Values | "form", string>>;

/**
 * Новое задание в модуле или правка своего: группа и дисциплина — модуля
 * (при правке можно перенести в другой свой модуль той же группы ×
 * дисциплины); файлы условия — загрузить сразу или выбрать из уже
 * загруженных материалов (станут файлами задания).
 */
export function AssignmentModal({
  module: target,
  assignment,
  onClose,
}: {
  /** Модуль нового задания (у правки — его текущий) */
  module: Module;
  /** Нет — новое задание */
  assignment?: Assignment;
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const [pending, submit] = usePendingSubmit();
  const now = useNow();
  // Куда можно перенести: свои модули той же группы × дисциплины
  const siblings = teacherModules(
    db,
    teacherId,
    target.group,
    target.subjectId,
  );

  const [values, setValues] = useState<Values>(() => {
    if (assignment)
      return {
        moduleId: assignment.moduleId,
        title: assignment.title,
        description: assignment.description,
        date: almatyDate(assignment.deadline),
        time: formatClock(assignment.deadline),
        maxScore: String(assignment.maxScore),
      };
    // По умолчанию — через неделю, 23:59
    return {
      moduleId: target.id,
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

  function addFiles(e: ChangeEvent<HTMLInputElement>) {
    const ok: File[] = [];
    for (const file of Array.from(e.target.files ?? [])) {
      if (!ACCEPTED_MATERIALS.includes(fileExtension(file.name)))
        toast.error(tr("teacher.assignment_modal.nepodderzhivaemyy_format"), {
          description: tr("teacher.assignment_modal.dopustimy_pdf_word_powerpoint_excel", { name: file.name }),
        });
      else if (file.size > MAX_MATERIAL_MB * 1024 * 1024)
        toast.error(tr("teacher.assignment_modal.fayl_slishkom_bolshoy"), {
          description: tr("teacher.assignment_modal.bolshe_mb", { name: file.name, MAX_MATERIAL_MB }),
        });
      else ok.push(file);
    }
    setFiles((prev) => [...prev, ...ok]);
    e.target.value = "";
  }

  function validate(now: number): AssignmentInput | null {
    const next: Errors = {};
    const title = values.title.trim();
    if (!title) next.title = tr("teacher.assignment_modal.vvedite_nazvanie");
    else if (title.length > ASSIGNMENT_TITLE_MAX)
      next.title = tr("teacher.assignment_modal.ne_dlinnee_simvolov", { ASSIGNMENT_TITLE_MAX });
    if (values.description.length > ASSIGNMENT_DESCRIPTION_MAX)
      next.description = tr("teacher.assignment_modal.ne_dlinnee_simvolov_2", { ASSIGNMENT_DESCRIPTION_MAX });
    const deadline =
      values.date && values.time ? almatyIso(values.date, values.time) : "";
    if (!deadline || Number.isNaN(Date.parse(deadline)))
      next.date = tr("teacher.assignment_modal.ukazhite_datu_i_vremya");
    else if (
      Date.parse(deadline) <= now &&
      (!assignment || Date.parse(deadline) !== Date.parse(assignment.deadline))
    )
      next.date = tr("teacher.assignment_modal.dedlayn_dolzhen_byt_v_buduschem");
    const max = Number(values.maxScore);
    if (!Number.isInteger(max) || max < 1 || max > 100)
      next.maxScore = tr("teacher.assignment_modal.celoe_chislo_ot_1_do");
    setErrors(next);
    if (Object.keys(next).length) return null;
    return {
      moduleId: values.moduleId,
      group: target.group,
      subjectId: target.subjectId,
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
        toastDataError(err, tr("teacher.assignment_modal.zadanie_ne_sohraneno"));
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
              group: target.group,
              assignmentId: id,
            },
            (p) =>
              setProgress(
                tr("teacher.assignment_modal.zagruzka_iz", { value: i + 1, count: files.length, round: Math.round(p) }),
              ),
          );
        } catch {
          failed.push(file.name);
        }
      }
      setProgress(null);

      const what = `${target.group} · ${subjectName(db, target.subjectId)}`;
      if (failed.length)
        toast.error(tr("teacher.assignment_modal.zadanie_sohraneno_no_ne_vse"), {
          description: failed.join(", "),
        });
      else
        toast.success(assignment ? tr("teacher.assignment_modal.zadanie_izmeneno") : tr("teacher.assignment_modal.zadanie_sozdano"), {
          description: assignment
            ? `${input.title} · ${what}`
            : target.hidden
              ? tr("teacher.assignment_modal.modul_skryt_studenty_uvidyat_zadanie", { title: input.title, what })
              : tr("teacher.assignment_modal.studenty_gruppy_uzhe_vidyat_ego", { title: input.title, what }),
        });
      onClose();
    });
  }

  return (
    <Modal
      title={assignment ? tr("teacher.assignment_modal.redaktirovat_zadanie") : tr("teacher.assignment_modal.novoe_zadanie")}
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <form onSubmit={save} noValidate>
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
          <p className="text-xs text-blk-muted sm:col-span-2">
            {target.group} · {subjectName(db, target.subjectId)}
          </p>
          {assignment && siblings.length > 1 ? (
            <div className="sm:col-span-2">
              <Field label={tr("teacher.assignment_modal.modul")}>
                <select
                  value={values.moduleId}
                  onChange={(e) => set("moduleId", e.target.value)}
                  className={fieldClass}
                >
                  {siblings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : (
            <p className="-mt-2 text-sm sm:col-span-2">
              {tr("teacher.assignment_modal.modul_2")}{" "}<span className="font-medium">{target.title}</span>
            </p>
          )}

          <div className="sm:col-span-2">
            <Field label={tr("teacher.assignment_modal.nazvanie")} error={errors.title}>
              <input
                autoFocus={!assignment}
                value={values.title}
                maxLength={ASSIGNMENT_TITLE_MAX}
                onChange={(e) => set("title", e.target.value)}
                placeholder={tr("teacher.assignment_modal.laboratornaya_5_grafy")}
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label={tr("teacher.assignment_modal.opisanie")} error={errors.description}>
              <textarea
                rows={4}
                value={values.description}
                maxLength={ASSIGNMENT_DESCRIPTION_MAX}
                onChange={(e) => set("description", e.target.value)}
                placeholder={tr("teacher.assignment_modal.chto_nuzhno_sdelat_format_sdachi")}
                className={`${fieldClass} resize-y`}
              />
            </Field>
          </div>

          <Field label={tr("teacher.assignment_modal.dedlayn_data")} error={errors.date}>
            <input
              type="date"
              value={values.date}
              onChange={(e) => set("date", e.target.value)}
              className={fieldClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={tr("teacher.assignment_modal.vremya_almaty")}>
              <input
                type="time"
                value={values.time}
                onChange={(e) => set("time", e.target.value)}
                className={fieldClass}
              />
            </Field>
            <Field label={tr("teacher.assignment_modal.maks_ball")} error={errors.maxScore}>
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
              {tr("teacher.assignment_modal.fayly_zadaniya_metodichka_uslovie")}
            </span>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPTED_MATERIALS.join(",")}
              onChange={addFiles}
              aria-label={tr("teacher.assignment_modal.zagruzit_fayly_zadaniya")}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-(--blk-border-strong) bg-(--blk-surface-soft) px-4 py-3 text-sm text-[#c9c9cf] transition-colors hover:border-blk-accent/60 hover:text-blk-text"
            >
              <Upload className="size-4 text-blk-accent" />
              {tr("teacher.assignment_modal.zagruzit_s_kompyutera")}
              <span className="text-xs text-blk-muted">
                {tr("teacher.assignment_modal.do_mb", { MAX_MATERIAL_MB })}
              </span>
            </button>
            {files.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {files.map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    className="flex items-center gap-2 rounded-xl bg-(--blk-surface) px-3 py-2 text-sm"
                  >
                    <Paperclip className="size-4 shrink-0 text-blk-accent" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="text-xs text-blk-muted">
                      {tr("teacher.assignment_modal.novyy", { formatSize: formatSize(f.size) })}
                    </span>
                    <button
                      type="button"
                      aria-label={tr("teacher.assignment_modal.ubrat", { name: f.name })}
                      onClick={() =>
                        setFiles((prev) => prev.filter((_, j) => j !== i))
                      }
                      className="rounded-lg p-1 text-blk-muted hover:text-[#ff8a94]"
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
                  {tr("teacher.assignment_modal.ili_vyberite_iz_zagruzhennyh_materialov")}
                </legend>
                <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto">
                  {library.map((m) => (
                    <li key={m.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-(--blk-surface)">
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
                          {valueLabel(m.category)} · {m.group ?? tr("teacher.assignment_modal.vse_gruppy")}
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
          submitLabel={assignment ? tr("common.avatar_cropper.sohranit") : tr("teacher.assignment_modal.sozdat_zadanie")}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
