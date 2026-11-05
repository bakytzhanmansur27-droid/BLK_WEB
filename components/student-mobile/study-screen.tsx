"use client";

import {
  BookOpen,
  ChevronRight,
  ClipboardList,
  FolderOpen,
  Layers,
} from "lucide-react";
import { useState } from "react";
import {
  isOverdue,
  studentCourse,
  useStudentId,
  type Assignment,
} from "@/components/student/data";
import { AttachedFiles } from "@/components/student/attached-files";
import {
  assignmentAnchor,
  CourseModuleView,
} from "@/components/student/course-module";
import type { SubmitSolution } from "@/components/student/use-solution-upload";
import { useDatabase } from "@/lib/data/provider";
import { pendingByUrgency, timeLeft } from "./pending";
import { tr } from "@/lib/i18n";

export { pendingByUrgency, timeLeft };

/**
 * «Учёба»: сверху «Скоро сдавать», ниже предметы → модули по порядку →
 * задания (сдача файлом и/или текстом), файлы и видео; «Общее» — материалы
 * для всех групп. Скрытые модули и чужие группы не видны. Внизу — вход
 * в ИУП (учебный план на год).
 */
export function StudyScreen({
  assignments,
  now,
  onSubmit,
  onPlan,
}: {
  assignments: Assignment[];
  now: Date | null;
  onSubmit: SubmitSolution;
  /** Экран «Учебный план» (ИУП) */
  onPlan: () => void;
}) {
  const db = useDatabase();
  const studentId = useStudentId();
  const course = studentCourse(db, studentId, assignments);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const urgent = pendingByUrgency(assignments, now);

  function toggle(subjectId: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(subjectId)) next.delete(subjectId);
      else next.add(subjectId);
      return next;
    });
  }

  /** Из «Скоро сдавать» — раскрыть предмет и прокрутить к заданию. */
  function reveal(a: Assignment) {
    setOpen((prev) => new Set(prev).add(a.subjectId));
    requestAnimationFrame(() =>
      document
        .getElementById(assignmentAnchor(a.id))
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <section>
        <h3 className="px-1 text-sm font-medium text-blk-muted">
          {tr("student.study_screen.skoro_sdavat")}
        </h3>
        <div className="mt-2 flex flex-col gap-2">
          {urgent.map((a) => {
            const late = isOverdue(a, now);
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => reveal(a)}
                className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left ${
                  late
                    ? "border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06]"
                    : "border-blk-border bg-blk-card"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{a.title}</div>
                  <div className="truncate text-sm text-blk-muted">
                    {a.subject}
                  </div>
                </div>
                <span
                  className={`shrink-0 text-sm font-medium ${late ? "text-[#ff8fae]" : "text-blk-accent"}`}
                >
                  {now ? timeLeft(a.deadlineAt, now) : a.deadline}
                </span>
                <ChevronRight className="size-4 shrink-0 text-blk-muted" />
              </button>
            );
          })}
          {now && urgent.length === 0 && (
            <p className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
              {tr("student.study_screen.vse_sdano_nesdannyh_zadaniy_net")}
            </p>
          )}
        </div>
      </section>

      {course.map((s) => {
        const expanded = open.has(s.subjectId);
        return (
          <section key={s.subjectId} className="rounded-2xl bg-blk-card/40">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => toggle(s.subjectId)}
              className="flex w-full items-center gap-2 px-1 py-2 text-left"
            >
              <ChevronRight
                className={`size-4 shrink-0 text-blk-muted transition-transform ${expanded ? "rotate-90" : ""}`}
              />
              <BookOpen className="size-4 shrink-0 text-blk-accent" />
              <span className="flex-1 truncate text-sm font-medium">
                {s.subject}
              </span>
              {s.pending > 0 && (
                <span className="rounded-full bg-blk-accent/15 px-2 py-0.5 text-sm font-medium text-blk-accent">
                  {tr("common.blink_screen.ne_sdano", { pending: s.pending })}
                </span>
              )}
              <span className="flex items-center gap-1 text-sm text-blk-muted tabular-nums">
                <Layers className="size-3.5" />
                {s.modules.length}
              </span>
            </button>
            {/* Смонтированы и в свёрнутом блоке: загрузка и черновик ответа не теряются */}
            <div hidden={!expanded} className="flex flex-col gap-2.5 pb-2">
              {s.modules.map((item) => (
                <CourseModuleView
                  key={item.module.id}
                  item={item}
                  now={now}
                  onSubmit={onSubmit}
                  compact
                />
              ))}
              {s.common.length > 0 && (
                <section
                  aria-label={tr("student.study_screen.obschee")}
                  className="rounded-2xl border border-blk-border bg-(--blk-surface-soft) p-3"
                >
                  <div className="flex items-center gap-2 text-sm">
                    <FolderOpen className="size-4 text-blk-accent" />
                    <span className="font-medium">{tr("student.study_screen.obschee")}</span>
                    <span className="text-blk-muted">{tr("student.study_screen.dlya_vseh_grupp")}</span>
                  </div>
                  <AttachedFiles files={s.common} compact kind={null} />
                </section>
              )}
            </div>
          </section>
        );
      })}

      <button
        type="button"
        onClick={onPlan}
        className="flex items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left active:bg-(--blk-surface)"
      >
        <ClipboardList className="size-4 shrink-0 text-blk-accent" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">
            {tr("student.study_screen.individualnyy_uchebnyy_plan")}
          </span>
          <span className="block text-sm text-blk-muted">
            {tr("student.study_screen.discipliny_i_kredity_na_uchebnyy")}
          </span>
        </span>
        <ChevronRight className="size-4 text-blk-muted" />
      </button>

      {course.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-12 text-center">
          <Layers className="size-7 text-[#3a3a42]" />
          <p className="text-sm text-blk-muted">
            {tr("student.study_screen.prepodavateli_esche_ne_dobavili_moduli")}
          </p>
        </div>
      )}
    </div>
  );
}
