"use client";

import { Check, FileText, Undo2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import type { ReviewInput } from "@/lib/data";
import { formatSize, type SubmissionView } from "./assignments-data";
import { useOpenFile } from "@/components/ui/use-open-file";
import { tr } from "@/lib/i18n";

export type ReviewResult = ReviewInput;

export function ReviewModal({
  submission,
  onClose,
  onSubmit,
}: {
  submission: SubmissionView;
  onClose: () => void;
  onSubmit: (result: ReviewResult) => Promise<void> | void;
}) {
  const [pending, submit] = usePendingSubmit();
  const openFile = useOpenFile();
  const [grade, setGrade] = useState(
    submission.grade === null ? "" : String(submission.grade),
  );
  const [comment, setComment] = useState(submission.comment);
  const [errors, setErrors] = useState<{ grade?: string; comment?: string }>(
    {},
  );

  function accept(e: FormEvent) {
    e.preventDefault();
    const n = Number(grade);
    const max = submission.maxScore;
    if (grade === "" || !Number.isInteger(n) || n < 0 || n > max) {
      setErrors({ grade: tr("teacher.review_modal.ocenka_celoe_chislo_ot_0", { max }) });
      return;
    }
    void submit(() =>
      onSubmit({ decision: "accept", grade: n, comment: comment.trim() }),
    );
  }

  function sendBack() {
    if (!comment.trim()) {
      setErrors({ comment: tr("teacher.review_modal.napishite_chto_nuzhno_ispravit") });
      return;
    }
    void submit(() =>
      onSubmit({ decision: "return", comment: comment.trim() }),
    );
  }

  return (
    <Modal title={tr("teacher.review_modal.proverka_raboty")} onClose={onClose}>
      <form onSubmit={accept} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="rounded-xl border border-blk-border bg-(--blk-surface) p-4">
            <div className="text-sm font-medium">{submission.student}</div>
            <div className="mt-0.5 text-xs text-blk-muted">
              {submission.group} · {submission.assignment}
            </div>
            {submission.storagePath && submission.file && (
              <div className="mt-3 flex items-center gap-2 text-sm">
                <FileText className="size-4 shrink-0 text-blk-accent" />
                <button
                  type="button"
                  title={tr("teacher.review_modal.skachat_rabotu")}
                  onClick={() =>
                    openFile(
                      "submission",
                      submission.storagePath!,
                      submission.file!,
                    )
                  }
                  className="truncate hover:underline"
                >
                  {submission.file}
                </button>
                <span className="text-xs text-blk-muted">
                  {formatSize(submission.size ?? 0)}
                </span>
              </div>
            )}
            {submission.answer && (
              <div role="group" aria-label={tr("teacher.review_modal.otvet_studenta")} className="mt-3">
                <div className="mb-1 text-xs text-blk-muted">
                  {tr("teacher.review_modal.otvet_studenta")}
                </div>
                <p className="max-h-56 overflow-y-auto rounded-lg border border-blk-border bg-[#131316] px-3 py-2 text-sm whitespace-pre-wrap text-[#e4e4e9]">
                  {submission.answer}
                </p>
              </div>
            )}
            <div className="mt-1 text-xs text-blk-muted">
              {tr("teacher.review_modal.sdano", { submittedAt: submission.submittedAt })}
              {submission.late && (
                <span className="ml-2 text-amber-300">{tr("teacher.review_modal.s_opozdaniem")}</span>
              )}
            </div>
          </div>

          <Field
            label={tr("teacher.review_modal.ocenka_0", { maxScore: submission.maxScore })}
            error={errors.grade}
          >
            <input
              autoFocus
              inputMode="numeric"
              value={grade}
              onChange={(e) => {
                setGrade(e.target.value.replace(/\D/g, "").slice(0, 3));
                setErrors({});
              }}
              placeholder={tr("teacher.review_modal.naprimer_85")}
              className={`${fieldClass} w-32`}
            />
          </Field>
          <Field label={tr("teacher.review_modal.kommentariy_studentu")} error={errors.comment}>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
                setErrors({});
              }}
              placeholder={tr("teacher.review_modal.chto_poluchilos_horosho_chto_uluchshit")}
              className={`${fieldClass} resize-none`}
            />
          </Field>
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={sendBack}
            disabled={pending}
            className={`${secondaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
          >
            <Undo2 className="size-4" />
            {tr("teacher.review_modal.na_dorabotku")}
          </button>
          <button
            type="submit"
            disabled={pending}
            className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
          >
            <Check className="size-4" />
            {tr("teacher.review_modal.prinyat_s_ocenkoy")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
