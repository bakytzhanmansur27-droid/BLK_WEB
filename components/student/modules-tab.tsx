"use client";

import { FolderOpen, Layers } from "lucide-react";
import { useEffect, useState } from "react";
import { useNow } from "@/components/ui/use-now";
import { useDatabase } from "@/lib/data/provider";
import { AttachedFiles } from "./attached-files";
import { assignmentAnchor, CourseModuleView } from "./course-module";
import { studentCourse, useStudentId, type Assignment } from "./data";
import type { SubmitSolution } from "./use-solution-upload";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * «Модули» (веб): дисциплины студента → модули по порядку (нескрытые, своей
 * группы) → задания, файлы, видео; «Общее» дисциплины. focus — открыть
 * дисциплину задания и прокрутить к нему («Ближайшие дедлайны», уведомление).
 */
export function ModulesTab({
  assignments,
  onSubmit,
  focus,
}: {
  assignments: Assignment[];
  onSubmit: SubmitSolution;
  focus: { assignmentId: string; at: number } | null;
}) {
  const db = useDatabase();
  const studentId = useStudentId();
  const now = useNow();
  const course = studentCourse(db, studentId, assignments);
  const [picked, setPicked] = useState<string | null>(null);
  const focused = focus
    ? assignments.find((a) => a.id === focus.assignmentId)
    : undefined;
  const [focusAt, setFocusAt] = useState<number | null>(null);
  // Новый focus — открыть его дисциплину (как сброс состояния по props)
  if (focus && focused && focus.at !== focusAt) {
    setFocusAt(focus.at);
    setPicked(focused.subjectId);
  }
  const current =
    course.find((s) => s.subjectId === picked) ?? course[0] ?? null;

  useEffect(() => {
    if (!focus) return;
    requestAnimationFrame(() =>
      document
        .getElementById(assignmentAnchor(focus.assignmentId))
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }, [focus]);

  if (!current)
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-14 text-center">
        <Layers className="size-7 text-[#3a3a42]" />
        <p className="text-sm text-blk-muted">
          {tr("common.course_study_screen.prepodavateli_esche_ne_dobavili_moduli")}
        </p>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label={valueLabel("Дисциплины")}
        className="flex flex-wrap gap-2"
      >
        {course.map((s) => (
          <button
            key={s.subjectId}
            type="button"
            aria-pressed={s.subjectId === current.subjectId}
            onClick={() => setPicked(s.subjectId)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${
              s.subjectId === current.subjectId
                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
            }`}
          >
            {s.subject}
            {s.pending > 0 && (
              <span className="rounded-full bg-blk-accent/15 px-1.5 text-[11px] font-medium text-blk-accent">
                {s.pending}
              </span>
            )}
          </button>
        ))}
      </div>

      {current.modules.map((item) => (
        <CourseModuleView
          key={item.module.id}
          item={item}
          now={now}
          onSubmit={onSubmit}
        />
      ))}

      {current.common.length > 0 && (
        <section
          aria-label={tr("common.course_study_screen.obschee")}
          className="rounded-2xl border border-blk-border bg-(--blk-surface-soft) p-4"
        >
          <div className="flex items-center gap-2">
            <FolderOpen className="size-4 text-blk-accent" />
            <h3 className="font-medium">{tr("common.course_study_screen.obschee")}</h3>
            <span className="text-xs text-blk-muted">{tr("common.course_study_screen.dlya_vseh_grupp")}</span>
          </div>
          <AttachedFiles files={current.common} kind={null} />
        </section>
      )}
    </div>
  );
}
