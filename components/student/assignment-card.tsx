"use client";

import {
  CalendarClock,
  CircleCheck,
  ClipboardList,
  FileText,
  Hourglass,
  MessageSquare,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { useState } from "react";
import type { SolutionInput } from "@/lib/data";
import { AttachedFiles } from "./attached-files";
import { isOverdue, type Assignment } from "./data";
import { SolutionForm } from "./solution-form";
import { timeLeft } from "@/components/student-mobile/pending";

function StatusChip({ a }: { a: Assignment }) {
  const base =
    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium";
  if (a.status === "Оценено")
    return (
      <span
        className={`${base} border-emerald-400/20 bg-emerald-400/10 text-emerald-300`}
      >
        <CircleCheck className="size-3.5" />
        Оценено {a.grade}/{a.maxScore}
      </span>
    );
  if (a.status === "На проверке")
    return (
      <span
        className={`${base} border-amber-400/20 bg-amber-400/10 text-amber-300`}
      >
        <Hourglass className="size-3.5" />
        На проверке
      </span>
    );
  if (a.status === "Загрузка")
    return (
      <span
        className={`${base} border-blk-accent/30 bg-blk-accent/10 text-blk-accent`}
      >
        Отправка…
      </span>
    );
  if (a.returned)
    return (
      <span
        className={`${base} border-[#ff5c8a]/20 bg-[#ff5c8a]/10 text-[#ff8fae]`}
      >
        <RotateCcw className="size-3.5" />
        На доработке
      </span>
    );
  return (
    <span className={`${base} border-blk-border bg-[#1f1f24] text-[#c9c9cf]`}>
      Не сдано
    </span>
  );
}

/**
 * Задание в модуле глазами студента: срок, статус, условие и ТЗ, что сдано
 * (файл и/или текст), оценка и комментарий; сдача — SolutionForm.
 * compact — мобилка (сдать можно только до срока, как раньше в «Учёбе»).
 */
export function AssignmentCard({
  a,
  now,
  onSubmit,
  compact = false,
  id,
}: {
  a: Assignment;
  now: Date | null;
  onSubmit: (a: Assignment, input: SolutionInput) => Promise<boolean>;
  compact?: boolean;
  /** id элемента — прокрутка к заданию из «Скоро сдавать» / уведомления */
  id?: string;
}) {
  const [editing, setEditing] = useState(false);
  const overdue = isOverdue(a, now);
  const beforeDeadline =
    now !== null && Date.parse(a.deadlineAt) > now.getTime();
  // Мобилка — только до срока; веб — и после (у преподавателя «с опозданием»)
  const open = compact ? beforeDeadline : now !== null;
  const canSubmit = open && a.status === "Не сдано";
  const canResubmit = open && a.status === "На проверке";
  const submit = (input: SolutionInput) => onSubmit(a, input);

  return (
    <div
      id={id}
      className={`scroll-mt-24 rounded-2xl border border-blk-border bg-blk-card ${compact ? "p-3.5" : "p-5"}`}
    >
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
          <ClipboardList className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h4 className="min-w-0 text-sm font-medium break-words">
              {a.title}
            </h4>
            <StatusChip a={a} />
          </div>
          <div
            className={`mt-1 flex flex-wrap items-center gap-1.5 text-sm ${overdue ? "text-[#ff8fae]" : "text-blk-muted"}`}
          >
            <CalendarClock className="size-3.5" />
            до {a.deadline}
            {now && a.status === "Не сдано" && (
              <span>· {timeLeft(a.deadlineAt, now)}</span>
            )}
            {!compact && <span>· макс. {a.maxScore}</span>}
          </div>
        </div>
      </div>

      {a.description && (
        <p className="mt-3 text-sm whitespace-pre-line text-[#c9c9cf]">
          {a.description}
        </p>
      )}

      <AttachedFiles files={a.files} compact={compact} />

      {a.feedback && (a.status === "Оценено" || a.returned) && (
        <div className="mt-3 flex gap-2 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm">
          <MessageSquare className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          <span className="whitespace-pre-line text-[#c9c9cf]">
            {a.feedback}
          </span>
        </div>
      )}

      {(a.status === "На проверке" || a.status === "Оценено") && !editing && (
        <div className="mt-3 flex flex-col gap-2 text-sm text-[#c9c9cf]">
          {a.file && (
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0 text-blk-accent" />
              <span className="truncate">{a.file}</span>
            </div>
          )}
          {a.answer && (
            <p className="max-h-40 overflow-y-auto rounded-xl bg-[#17171b] px-3.5 py-2.5 whitespace-pre-wrap">
              {a.answer}
            </p>
          )}
        </div>
      )}

      {a.status === "Загрузка" && (
        <div className="mt-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5">
          <div className="flex justify-between gap-3 text-sm text-[#c9c9cf]">
            <span className="truncate">{a.file}</span>
            <span className="tabular-nums">{Math.round(a.progress ?? 0)}%</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#26262c]">
            <div
              className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-150"
              style={{ width: `${a.progress ?? 0}%` }}
            />
          </div>
        </div>
      )}

      {canSubmit && <SolutionForm a={a} onSubmit={submit} compact={compact} />}

      {canResubmit &&
        (editing ? (
          <SolutionForm
            a={a}
            onSubmit={submit}
            onCancel={() => setEditing(false)}
            compact={compact}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="mt-3 flex items-center gap-1.5 text-sm text-blk-accent hover:underline"
          >
            <Pencil className="size-3.5" />
            Изменить сдачу
          </button>
        ))}

      {compact && a.status === "Не сдано" && !beforeDeadline && now && (
        <p className="mt-2 text-sm text-[#ff8fae]">
          Срок сдачи прошёл — обратитесь к преподавателю
        </p>
      )}
    </div>
  );
}
