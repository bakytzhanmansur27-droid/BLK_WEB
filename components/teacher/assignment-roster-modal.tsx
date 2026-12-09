"use client";

import { ClipboardCheck, FileText, MessageSquareText } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import type { Assignment } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { assignmentRoster, type RosterState } from "./modules-data";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const STATE_LABEL: Record<RosterState, string> = lazyMap(() => ({
  submitted: tr("teacher.assignment_roster_modal.sdal"),
  returned: valueLabel("На доработке"),
  missing: tr("teacher.assignment_roster_modal.ne_sdal"),
  graded: valueLabel("Оценено"),
}));

const STATE_STYLE: Record<RosterState, string> = {
  submitted: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  returned: "border-[#ff5c6c]/20 bg-[#ff5c6c]/10 text-[#ff8a94]",
  missing: "border-blk-border text-blk-muted",
  graded: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
};

/**
 * Список группы по заданию: сдал (дата) / на доработке / не сдал / оценено
 * (балл), «Сдали N из M»; из списка — открыть работу и проверить.
 */
export function AssignmentRosterModal({
  assignment,
  onClose,
  onReview,
}: {
  assignment: Assignment;
  onClose: () => void;
  onReview: (submissionId: string) => void;
}) {
  const db = useDatabase();
  const { rows, submitted, total } = assignmentRoster(db, assignment);

  return (
    <Modal title={assignment.title} onClose={onClose} size="lg">
      <div className="flex flex-col gap-4 px-6 py-5">
        <p className="text-sm">
          {tr("common.teacher_reports_data.sdali")}{" "}<span className="font-semibold tabular-nums">{submitted}</span>
          <span className="text-blk-muted">{" "}{tr("teacher.assignment_roster_modal.iz", { total })}</span>
          <span className="text-blk-muted"> · {assignment.group}</span>
        </p>
        <ul className="flex flex-col gap-1.5" aria-label={tr("teacher.assignment_roster_modal.studenty_gruppy")}>
          {rows.map((r) => (
            <li
              key={r.studentId}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5"
            >
              <Avatar seed={r.studentId} name={r.name} />
              <div className="min-w-0 flex-1 basis-40">
                <div className="truncate text-sm font-medium">{r.name}</div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-blk-muted">
                  {r.submittedAt ? (
                    <>
                      <span className="tabular-nums">{r.submittedAt}</span>
                      {r.late && (
                        <span className="text-amber-300">{tr("teacher.review_modal.s_opozdaniem")}</span>
                      )}
                      {r.submission?.fileName && (
                        <span className="flex items-center gap-1">
                          · <FileText className="size-3.5" />{" "}{tr("common.blink_screen.fayl")}
                        </span>
                      )}
                      {r.submission?.answer && (
                        <span className="flex items-center gap-1">
                          · <MessageSquareText className="size-3.5" />{" "}{tr("teacher.assignment_roster_modal.tekst")}
                        </span>
                      )}
                    </>
                  ) : (
                    <span>{tr("teacher.assignment_roster_modal.rabota_ne_sdana")}</span>
                  )}
                </div>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${STATE_STYLE[r.state]}`}
              >
                {r.state === "graded" && r.submission?.grade !== null
                  ? `${STATE_LABEL.graded} · ${r.submission?.grade}/${assignment.maxScore}`
                  : STATE_LABEL[r.state]}
              </span>
              {r.submission && (
                <button
                  type="button"
                  onClick={() => onReview(r.submission!.id)}
                  aria-label={tr("teacher.assignment_roster_modal.rabotu", { value: valueLabel(r.state === "submitted" ? tr("common.verify_view.proverit") : tr("teacher.tests_section.otkryt")), name: r.name })}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    r.state === "submitted"
                      ? "bg-blk-accent text-(--blk-on-accent) hover:bg-(--blk-accent-hover)"
                      : "border border-blk-border text-[#c9c9cf] hover:border-blk-accent/40 hover:text-blk-accent"
                  }`}
                >
                  <ClipboardCheck className="size-3.5" />
                  {valueLabel(r.state === "submitted" ? tr("common.verify_view.proverit") : tr("teacher.tests_section.otkryt"))}
                </button>
              )}
            </li>
          ))}
          {rows.length === 0 && (
            <li className="rounded-xl border border-dashed border-blk-border px-4 py-8 text-center text-sm text-blk-muted">
              {tr("teacher.assignment_roster_modal.v_gruppe_net_aktivnyh_studentov")}
            </li>
          )}
        </ul>
      </div>
    </Modal>
  );
}
