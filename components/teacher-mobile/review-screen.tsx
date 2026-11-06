"use client";

import { ExternalLink, FileText, Inbox, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { useOpenFile } from "@/components/ui/use-open-file";
import {
  formatSize,
  submissionViews,
  type SubmissionStatus,
  type SubmissionView,
} from "@/components/teacher/assignments-data";
import { useTeacherId } from "@/components/teacher/data";
import {
  ReviewModal,
  type ReviewResult,
} from "@/components/teacher/review-modal";
import { useReviewSubmission } from "@/components/teacher/use-review";
import { useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const FILTERS: SubmissionStatus[] = [
  "На проверке",
  "На доработке",
  "Проверено",
];

const statusStyle: Record<SubmissionStatus, string> = {
  "На проверке": "bg-amber-400/10 text-amber-300",
  Проверено: "bg-emerald-400/10 text-emerald-300",
  "На доработке": "bg-[#ff5c8a]/10 text-[#ff8fae]",
};

/** Сданные работы: открыть файл, поставить балл и комментарий, вернуть. */
export function ReviewScreen() {
  const db = useDatabase();
  const teacherId = useTeacherId();
  const openFile = useOpenFile();
  const review = useReviewSubmission();
  const [filter, setFilter] = useState<SubmissionStatus>("На проверке");
  const [reviewing, setReviewing] = useState<SubmissionView | null>(null);
  const closeReview = useCallback(() => setReviewing(null), []);

  const submissions = submissionViews(db, teacherId);
  const visible = submissions.filter((s) => s.status === filter);
  const countOf = (f: SubmissionStatus) =>
    submissions.filter((s) => s.status === f).length;

  async function handleReview(result: ReviewResult) {
    if (reviewing && (await review(reviewing, result))) setReviewing(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={valueLabel("Статус")}
        data-no-swipe
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      >
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-sm ${
              filter === f
                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border bg-blk-card text-[#c9c9cf]"
            }`}
          >
            {valueLabel(f)}
            <span className="tabular-nums opacity-70">{countOf(f)}</span>
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-2.5">
        {visible.map((s) => (
          <li
            key={s.id}
            className="rounded-2xl border border-blk-border bg-blk-card p-4"
          >
            <div className="flex items-start gap-3">
              <Avatar seed={s.studentId} name={s.student} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{s.student}</div>
                <div className="truncate text-sm text-blk-muted">
                  {s.group} · {s.assignment}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-medium ${statusStyle[s.status]}`}
              >
                {s.status === "Проверено" && s.grade !== null
                  ? `${s.grade}/${s.maxScore}`
                  : s.status}
              </span>
            </div>

            {s.storagePath && s.file && (
              <button
                type="button"
                onClick={() => openFile("submission", s.storagePath!, s.file!)}
                className="mt-3 flex w-full items-center gap-2.5 rounded-xl bg-(--blk-surface) px-3 py-3 text-left text-sm active:bg-(--blk-surface-2)"
              >
                <FileText className="size-4 shrink-0 text-blk-accent" />
                <span className="min-w-0 flex-1 truncate">{s.file}</span>
                <span className="shrink-0 text-blk-muted">
                  {formatSize(s.size ?? 0)}
                </span>
              </button>
            )}
            {s.answer && (
              <div
                role="group"
                aria-label={tr("teacher.review_screen.otvet_studenta", { student: s.student })}
                className="mt-3 flex gap-2.5 rounded-xl bg-(--blk-surface) px-3 py-3 text-sm"
              >
                <MessageSquareText className="mt-0.5 size-4 shrink-0 text-blk-accent" />
                <p className="max-h-48 min-w-0 flex-1 overflow-y-auto break-words whitespace-pre-wrap text-[#e4e4e9]">
                  {s.answer}
                </p>
              </div>
            )}
            <div className="mt-2 text-sm text-blk-muted">
              {tr("teacher.review_modal.sdano", { submittedAt: s.submittedAt })}
              {s.late && (
                <span className="text-amber-300">{" "}{tr("teacher.review_modal.s_opozdaniem")}</span>
              )}
            </div>
            {s.comment && s.status !== "На проверке" && (
              <p className="mt-2 rounded-xl bg-(--blk-surface) px-3 py-2 text-sm text-[#c9c9cf]">
                {s.comment}
              </p>
            )}

            <button
              type="button"
              onClick={() => setReviewing(s)}
              className={`mt-3 flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold active:scale-[0.99] ${
                s.status === "На проверке"
                  ? "bg-blk-accent text-[#1a1014]"
                  : "border border-blk-border text-[#c9c9cf]"
              }`}
            >
              {valueLabel(s.status === "На проверке" ? tr("common.verify_view.proverit") : tr("teacher.review_screen.izmenit_ocenku"))}
            </button>
          </li>
        ))}
        {visible.length === 0 && (
          <li className="flex flex-col items-center gap-2 rounded-2xl bg-blk-card px-4 py-10 text-center text-sm text-blk-muted">
            <Inbox className="size-6" />
            {valueLabel(filter === "На проверке"
              ? tr("teacher.review_screen.vse_raboty_provereny")
              : tr("teacher.review_screen.zdes_poka_pusto"))}
          </li>
        )}
      </ul>

      <Link
        href="/teacher#assignments"
        className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm"
      >
        {tr("teacher.review_screen.moduli_i_zadaniya_v_polnoy")}
        <ExternalLink className="size-4 text-blk-muted" />
      </Link>

      {reviewing && (
        <ReviewModal
          key={reviewing.id}
          submission={reviewing}
          onClose={closeReview}
          onSubmit={handleReview}
        />
      )}
    </div>
  );
}
