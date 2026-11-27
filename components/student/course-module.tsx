"use client";

import { CirclePlay } from "lucide-react";
import { YoutubePlayer } from "@/components/ui/youtube-player";
import type { SolutionInput } from "@/lib/data";
import { AssignmentCard } from "./assignment-card";
import { AttachedFiles } from "./attached-files";
import type { Assignment, CourseModule } from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** id элемента задания — для прокрутки из «Скоро сдавать» и уведомлений. */
export const assignmentAnchor = (id: string) => `assignment-${id}`;

/**
 * Модуль курса у студента: название, контрольная точка, описание; внутри —
 * задания (сдача — AssignmentCard), файлы (скачать) и видео YouTube.
 */
export function CourseModuleView({
  item,
  now,
  onSubmit,
  compact = false,
  preview = false,
  draft = false,
}: {
  item: CourseModule;
  now: Date | null;
  onSubmit: (a: Assignment, input: SolutionInput) => Promise<boolean>;
  compact?: boolean;
  /** Предпросмотр преподавателя («Как видит студент»): сдача неактивна */
  preview?: boolean;
  /** Скрыт от студентов — бейдж «Черновик» (только в предпросмотре) */
  draft?: boolean;
}) {
  const { module: m, files, videos, assignments } = item;
  const empty = !files.length && !videos.length && !assignments.length;
  return (
    <section
      aria-label={m.title}
      className={`rounded-2xl border border-blk-border bg-(--blk-surface-soft) ${compact ? "p-3" : "p-4"}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 font-medium break-words">{m.title}</h3>
        {m.checkpoint && (
          <span className="rounded-full border border-blk-accent/30 bg-blk-accent/10 px-2 py-0.5 text-xs text-blk-accent">
            {valueLabel(m.checkpoint)}
          </span>
        )}
        {draft && (
          <span
            data-preview-draft
            className="rounded-full border border-dashed border-(--blk-border-strong) px-2 py-0.5 text-xs text-blk-muted"
          >
            {valueLabel("Черновик")}
          </span>
        )}
      </div>
      {m.description && (
        <p className="mt-1 text-sm whitespace-pre-line text-blk-muted">
          {m.description}
        </p>
      )}

      <div className="mt-3 flex flex-col gap-2.5">
        {assignments.map((a) => (
          <AssignmentCard
            key={a.id}
            id={assignmentAnchor(a.id)}
            a={a}
            now={now}
            onSubmit={onSubmit}
            compact={compact}
            preview={preview}
          />
        ))}
        {files.length > 0 && (
          <AttachedFiles files={files} compact={compact} kind={null} />
        )}
        {videos.map((v) => (
          <div key={v.id} className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm">
              <CirclePlay className="size-4 shrink-0 text-blk-accent" />
              <span className="min-w-0 truncate">{v.title}</span>
            </div>
            <div className={compact ? "" : "max-w-2xl"}>
              <YoutubePlayer youtubeId={v.youtubeId} title={v.title} />
            </div>
          </div>
        ))}
        {empty && (
          <p className="text-sm text-blk-muted">{tr("common.course_course_module.v_module_poka_nichego_net")}</p>
        )}
      </div>
    </section>
  );
}
