"use client";

import { ClipboardCheck, FileText, MessageSquareText } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import type { Assignment } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { assignmentRoster, type RosterState } from "./modules-data";

const STATE_LABEL: Record<RosterState, string> = {
  submitted: "Сдал",
  returned: "На доработке",
  missing: "Не сдал",
  graded: "Оценено",
};

const STATE_STYLE: Record<RosterState, string> = {
  submitted: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  returned: "border-[#ff5c8a]/20 bg-[#ff5c8a]/10 text-[#ff8fae]",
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
          Сдали <span className="font-semibold tabular-nums">{submitted}</span>
          <span className="text-blk-muted"> из {total}</span>
          <span className="text-blk-muted"> · {assignment.group}</span>
        </p>
        <ul className="flex flex-col gap-1.5" aria-label="Студенты группы">
          {rows.map((r) => (
            <li
              key={r.studentId}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5"
            >
              <Avatar seed={r.studentId} name={r.name} />
              <div className="min-w-0 flex-1 basis-40">
                <div className="truncate text-sm font-medium">{r.name}</div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-blk-muted">
                  {r.submittedAt ? (
                    <>
                      <span className="tabular-nums">{r.submittedAt}</span>
                      {r.late && (
                        <span className="text-amber-300">· с опозданием</span>
                      )}
                      {r.submission?.fileName && (
                        <span className="flex items-center gap-1">
                          · <FileText className="size-3.5" /> файл
                        </span>
                      )}
                      {r.submission?.answer && (
                        <span className="flex items-center gap-1">
                          · <MessageSquareText className="size-3.5" /> текст
                        </span>
                      )}
                    </>
                  ) : (
                    <span>работа не сдана</span>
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
                  aria-label={`${r.state === "submitted" ? "Проверить" : "Открыть"} работу: ${r.name}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    r.state === "submitted"
                      ? "bg-blk-accent text-[#1a1014] hover:bg-(--blk-accent-hover)"
                      : "border border-blk-border text-[#c9c9cf] hover:border-blk-accent/40 hover:text-blk-accent"
                  }`}
                >
                  <ClipboardCheck className="size-3.5" />
                  {r.state === "submitted" ? "Проверить" : "Открыть"}
                </button>
              )}
            </li>
          ))}
          {rows.length === 0 && (
            <li className="rounded-xl border border-dashed border-blk-border px-4 py-8 text-center text-sm text-blk-muted">
              В группе нет активных студентов
            </li>
          )}
        </ul>
      </div>
    </Modal>
  );
}
