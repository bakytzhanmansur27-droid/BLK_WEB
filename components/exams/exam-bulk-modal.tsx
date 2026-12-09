"use client";

import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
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
  EXAM_KINDS,
  findDuplicate,
  formatLabel,
  kindLabel,
  parseExamLines,
  type Exam,
  type ExamKind,
} from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";

/**
 * Массовое добавление: группа, вид и преподаватель — один раз сверху, строки —
 * «дата; время; дисциплина; аудитория; форма». Предпросмотр с ошибками по
 * строкам; добавляются только строки без ошибок (одним запросом).
 */
export function ExamBulkModal({
  groups,
  exams,
  onClose,
  onSaved,
}: {
  groups: string[];
  exams: Exam[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useDatabase();
  const [group, setGroup] = useState(groups[0] ?? "");
  const [kind, setKind] = useState<ExamKind>("exam");
  const [text, setText] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const teachers = useMemo(
    () => workingTeachers(db).sort((a, b) => a.name.localeCompare(b.name)),
    [db],
  );
  const [pending, submit] = usePendingSubmit();
  const year = new Date().getFullYear();
  const rows = useMemo(
    () => parseExamLines(text, { group, kind }, year),
    [text, group, kind, year],
  );
  const valid = rows.filter((r) => r.input);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid.length) return;
    void submit(async () => {
      try {
        const added = await examsApi.createMany(
          db,
          valid.map((r) => ({ ...r.input!, teacherId: teacherId || null, teacherName: "" })),
        );
        toast.success(tr("common.exams.bulk_added", { n: added.length }));
        onSaved();
        onClose();
      } catch (err) {
        toastDataError(err);
      }
    });
  }

  return (
    <Modal title={tr("common.exams.bulk_title")} onClose={onClose} size="lg" closeOnBackdrop={false}>
      <form onSubmit={onSubmit} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr("common.exams.f_group")}>
              <select value={group} onChange={(e) => setGroup(e.target.value)} className={fieldClass}>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr("common.exams.f_kind")}>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as ExamKind)}
                className={fieldClass}
              >
                {EXAM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {kindLabel(k)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr("common.exams.f_teacher")}>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className={fieldClass}
              >
                <option value="">{tr("common.exams.f_teacher_none")}</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={tr("common.exams.bulk_lines")}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              placeholder={tr("common.exams.bulk_placeholder")}
              className={`${fieldClass} font-mono`}
            />
          </Field>
          <p className="text-sm text-blk-muted">{tr("common.exams.bulk_hint")}</p>
          {rows.length > 0 && (
            <div className="flex flex-col gap-2" aria-live="polite">
              <p className="text-sm text-[#c9c9cf]">
                {tr("common.exams.bulk_summary", { ok: valid.length, total: rows.length })}
              </p>
              <ul className="flex flex-col gap-1.5">
                {rows.map((r) => {
                  const dup = r.input ? findDuplicate(exams, r.input) : null;
                  return (
                    <li
                      key={r.line}
                      data-line={r.line}
                      className="flex items-start gap-2 rounded-xl border border-blk-border bg-(--blk-surface) px-3 py-2 text-sm"
                    >
                      {r.input ? (
                        <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                      ) : (
                        <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-[#ff8a94]" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-blk-muted">
                          {tr("common.exams.bulk_line", { n: r.line })}
                        </div>
                        {r.input ? (
                          <div className="[overflow-wrap:anywhere]">
                            {r.input.date} · {r.input.startsAt}–{r.input.endsAt} · {r.input.subject}
                            {r.input.room ? ` · ${r.input.room}` : ""}
                            {r.input.roomType ? ` (${r.input.roomType})` : ""} · {formatLabel(r.input.format)}
                          </div>
                        ) : (
                          <div className="text-[#ff8a94] [overflow-wrap:anywhere]">
                            {r.errors.join(" · ")}
                          </div>
                        )}
                        {dup && (
                          <div className="flex items-center gap-1.5 text-amber-200">
                            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
                            {tr("common.exams.bulk_duplicate")}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
        <ModalActions
          submitLabel={tr("common.exams.bulk_submit", { n: valid.length })}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
