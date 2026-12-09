"use client";

import { GlassTable } from "@/components/glass/table";
import { ClipboardCheck, FileText, Inbox } from "lucide-react";
import { useCallback, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { fileIcon } from "@/components/ui/file-icon";
import { useDatabase } from "@/lib/data/provider";
import {
  formatSize,
  submissionViews,
  type SubmissionStatus,
  type SubmissionView,
} from "./assignments-data";
import { useTeacherId } from "./data";
import { ReviewModal, type ReviewResult } from "./review-modal";
import { useReviewSubmission } from "./use-review";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const statusStyles: Record<SubmissionStatus, string> = {
  "На проверке": "border-amber-400/20 bg-amber-400/10 text-amber-300",
  Проверено: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  "На доработке": "border-[#ff5c6c]/20 bg-[#ff5c6c]/10 text-[#ff8a94]",
};

const statusFilters: ("all" | SubmissionStatus)[] = [
  "На проверке",
  "Проверено",
  "На доработке",
  "all",
];

/**
 * Общая очередь сданных работ по всем заданиям преподавателя: сначала
 * ждущие проверки, фильтр по статусу, «Проверить» — окно проверки.
 */
export function ReviewQueue() {
  const db = useDatabase();
  const teacherId = useTeacherId();
  const [filter, setFilter] = useState<"all" | SubmissionStatus>("На проверке");
  const [reviewing, setReviewing] = useState<SubmissionView | null>(null);
  const closeReview = useCallback(() => setReviewing(null), []);
  const review = useReviewSubmission();

  const submissions = submissionViews(db, teacherId);
  const visible = submissions.filter(
    (s) => filter === "all" || s.status === filter,
  );
  const countOf = (f: "all" | SubmissionStatus) =>
    submissions.filter((s) => f === "all" || s.status === f).length;

  async function handleReview(result: ReviewResult) {
    if (reviewing && (await review(reviewing, result))) setReviewing(null);
  }

  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
          <div className="flex items-center gap-3">
            <Inbox className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">{tr("common.value.11grkxv")}</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {statusFilters.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  filter === f
                    ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                    : "border-blk-border text-[#c9c9cf] hover:border-(--blk-border-strong) hover:text-blk-text"
                }`}
              >
                {valueLabel(f === "all" ? tr("teacher.tests_section.vse") : f)}{" "}
                <span className="text-blk-muted tabular-nums">
                  {countOf(f)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <GlassTable className="w-full min-w-[920px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-6 font-medium">{tr("common.verify_view.student")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.17z28sn")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("teacher.review_queue.fayl")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("teacher.review_queue.data_sdachi")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.value.rjiojw")}</th>
                <th className="py-3.5 pr-4 font-medium">{tr("common.teacher_reports_data.ocenka")}</th>
                <th className="py-3.5 pr-6 text-right font-medium">{tr("teacher.review_queue.deystvie")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => {
                const Icon = s.file ? fileIcon(s.file) : FileText;
                const pending = s.status === "На проверке";
                return (
                  <tr
                    key={s.id}
                    className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-(--blk-surface)"
                  >
                    <td className="py-3 pr-4 pl-6">
                      <div className="flex items-center gap-3">
                        <Avatar seed={s.studentId} name={s.student} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {s.student}
                          </div>
                          <div className="truncate text-xs text-blk-muted">
                            {s.assignment}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-[#e4e4e9]">{s.group}</td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <Icon className="size-4 shrink-0 text-blk-accent" />
                        <div className="min-w-0">
                          <div className="max-w-[180px] truncate text-[#e4e4e9]">
                            {s.file ?? tr("teacher.review_queue.tekstovyy_otvet")}
                          </div>
                          <div className="text-xs text-blk-muted">
                            {s.size === null
                              ? tr("teacher.review_queue.simv", { count: s.answer.length })
                              : formatSize(s.size)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="text-[#e4e4e9] tabular-nums">
                        {s.submittedAt}
                      </div>
                      {s.late && (
                        <div className="text-xs text-amber-300">
                          {tr("teacher.review_queue.s_opozdaniem")}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusStyles[s.status]}`}
                      >
                        <span className="size-1.5 rounded-full bg-current" />
                        {valueLabel(s.status)}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      {s.grade !== null ? (
                        <span className="font-semibold tabular-nums">
                          {s.grade}
                          <span className="text-xs font-normal text-blk-muted">
                            {" "}
                            / {s.maxScore}
                          </span>
                        </span>
                      ) : (
                        <span className="text-blk-muted">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-6 text-right">
                      <button
                        type="button"
                        onClick={() => setReviewing(s)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          pending
                            ? "bg-blk-accent text-(--blk-on-accent) hover:bg-(--blk-accent-hover)"
                            : "border border-blk-border text-[#c9c9cf] hover:border-blk-accent/40 hover:text-blk-accent"
                        }`}
                      >
                        <ClipboardCheck className="size-3.5" />
                        {valueLabel(pending ? tr("common.verify_view.proverit") : tr("teacher.review_queue.izmenit"))}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-sm text-blk-muted"
                  >
                    {tr("teacher.review_queue.rabot_s_takim_statusom_net")}
                  </td>
                </tr>
              )}
            </tbody>
          </GlassTable>
      </section>

      {reviewing && (
        <ReviewModal
          key={reviewing.id}
          submission={reviewing}
          onClose={closeReview}
          onSubmit={handleReview}
        />
      )}
    </>
  );
}
