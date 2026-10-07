"use client";

import {
  CalendarClock,
  CircleCheck,
  FileText,
  Hourglass,
  MessageSquare,
  Upload,
} from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useNow } from "@/components/ui/use-now";
import {
  ACCEPTED_SOLUTIONS,
  isOverdue,
  MAX_SOLUTION_MB,
  type Assignment,
} from "./data";
import { AttachedFiles } from "./attached-files";
import type { SubmitSolution } from "./use-solution-upload";

function StatusBadge({ a }: { a: Assignment }) {
  if (a.status === "Оценено")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
        <CircleCheck className="size-3.5" />
        Оценено {a.grade}/{a.maxScore}
      </span>
    );
  if (a.status === "На проверке")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/20 bg-amber-400/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
        <Hourglass className="size-3.5" />
        На проверке
      </span>
    );
  if (a.status === "Загрузка")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-blk-accent/30 bg-blk-accent/10 px-2.5 py-0.5 text-xs font-medium text-blk-accent">
        Загрузка…
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-blk-border bg-[#1f1f24] px-2.5 py-0.5 text-xs font-medium text-[#c9c9cf]">
      Не сдано
    </span>
  );
}

function Dropzone({ onFile }: { onFile: (file: File) => void }) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      inputRef.current?.click();
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_SOLUTIONS.join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
      <div
        role="button"
        tabIndex={0}
        aria-label="Прикрепить файл решения"
        onClick={() => inputRef.current?.click()}
        onKeyDown={handleKeyDown}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setDragging(false);
        }}
        onDrop={handleDrop}
        className={`flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-4 text-sm transition-all outline-none focus-visible:border-blk-accent ${
          dragging
            ? "border-blk-accent bg-blk-accent/5 text-blk-accent"
            : "border-[#3a3a42] text-[#c9c9cf] hover:border-blk-accent/60 hover:text-blk-text"
        }`}
      >
        <Upload className="size-4 text-blk-accent" />
        <span>
          {dragging
            ? "Отпустите файл"
            : "Перетащите решение или нажмите, чтобы выбрать"}
        </span>
        <span className="hidden text-xs text-blk-muted sm:inline">
          до {MAX_SOLUTION_MB} МБ
        </span>
      </div>
    </>
  );
}

export function AssignmentsTab({
  assignments,
  onSubmit: submit,
}: {
  assignments: Assignment[];
  onSubmit: SubmitSolution;
}) {
  const now = useNow();
  const counts = {
    todo: assignments.filter((a) => a.status === "Не сдано").length,
    review: assignments.filter((a) => a.status === "На проверке").length,
    graded: assignments.filter((a) => a.status === "Оценено").length,
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-full border border-blk-border px-3 py-1.5 text-[#c9c9cf]">
          Не сдано: {counts.todo}
        </span>
        <span className="rounded-full border border-amber-400/20 px-3 py-1.5 text-amber-300">
          На проверке: {counts.review}
        </span>
        <span className="rounded-full border border-emerald-400/20 px-3 py-1.5 text-emerald-300">
          Оценено: {counts.graded}
        </span>
      </div>

      <ul className="flex flex-col gap-3">
        {assignments.map((a) => (
          <li
            key={a.id}
            className="rounded-2xl border border-blk-border bg-blk-card p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-blk-muted">{a.subject}</div>
                <h3 className="mt-0.5 font-medium">{a.title}</h3>
                <div
                  className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                    isOverdue(a, now) ? "text-[#ff8fae]" : "text-blk-muted"
                  }`}
                >
                  <CalendarClock className="size-3.5" />
                  Дедлайн: {a.deadline}
                  {isOverdue(a, now) && (
                    <span className="rounded-full bg-[#ff5c8a]/15 px-2 py-0.5 text-[11px] font-medium text-[#ff8fae]">
                      Просрочено
                    </span>
                  )}
                </div>
              </div>
              <StatusBadge a={a} />
            </div>

            {a.description && (
              <p className="mt-3 text-sm whitespace-pre-line text-[#c9c9cf]">
                {a.description}
              </p>
            )}

            <AttachedFiles files={a.files} />

            {a.status === "Не сдано" && (
              <div className="mt-4">
                <Dropzone onFile={(file) => submit(a, file)} />
              </div>
            )}

            {a.status === "Загрузка" && (
              <div className="mt-4 rounded-xl border border-blk-border bg-[#17171b] px-4 py-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText className="size-4 shrink-0 text-blk-accent" />
                    <span className="truncate">{a.file}</span>
                  </span>
                  <span className="text-xs text-blk-muted tabular-nums">
                    {Math.round(a.progress ?? 0)}%
                  </span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#26262c]">
                  <div
                    className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-150"
                    style={{ width: `${a.progress ?? 0}%` }}
                  />
                </div>
              </div>
            )}

            {(a.status === "На проверке" || a.status === "Оценено") &&
              a.file && (
                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[#c9c9cf]">
                  <FileText className="size-4 text-blk-accent" />
                  {a.file}
                </div>
              )}

            {a.status === "Оценено" && a.feedback && (
              <div className="mt-3 flex gap-2 rounded-xl border border-blk-border bg-[#17171b] px-4 py-3 text-sm">
                <MessageSquare className="mt-0.5 size-4 shrink-0 text-blk-accent" />
                <span className="text-[#c9c9cf]">{a.feedback}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
