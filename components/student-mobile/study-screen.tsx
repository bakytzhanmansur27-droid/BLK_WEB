"use client";

import {
  BookOpen,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Download,
  FileText,
  FolderOpen,
  Hourglass,
  Paperclip,
  RefreshCw,
} from "lucide-react";
import { createElement, useRef, useState } from "react";
import {
  ACCEPTED_SOLUTIONS,
  isOverdue,
  useStudentMaterials,
  type Assignment,
  type StudentMaterial,
} from "@/components/student/data";
import { AttachedFiles } from "@/components/student/attached-files";
import type { SubmitSolution } from "@/components/student/use-solution-upload";
import { fileIcon } from "@/components/ui/file-icon";
import { useOpenFile } from "@/components/ui/use-open-file";
import { formatSize } from "@/lib/data";

type Filter = "all" | "assignments" | "materials";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "assignments", label: "Задания" },
  { id: "materials", label: "Материалы" },
];

/** «осталось 2 дн.», «осталось 5 ч», «просрочено на 3 дн.» */
export function timeLeft(deadlineAt: string, now: Date) {
  const ms = Date.parse(deadlineAt) - now.getTime();
  const abs = Math.abs(ms);
  const value =
    abs < 3_600_000
      ? `${Math.max(1, Math.round(abs / 60_000))} мин`
      : abs < 86_400_000
        ? `${Math.round(abs / 3_600_000)} ч`
        : `${Math.floor(abs / 86_400_000)} дн.`;
  return ms >= 0 ? `осталось ${value}` : `просрочено на ${value}`;
}

/** Несданные задания: сначала просроченные, затем по ближайшему сроку. */
export function pendingByUrgency(assignments: Assignment[], now: Date | null) {
  return assignments
    .filter((a) => a.status === "Не сдано" || a.status === "Загрузка")
    .sort((a, b) => {
      const lateA = isOverdue(a, now) ? 0 : 1;
      const lateB = isOverdue(b, now) ? 0 : 1;
      return (
        lateA - lateB || Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt)
      );
    });
}

const anchor = (id: string) => `study-${id}`;

function StatusChip({ a }: { a: Assignment }) {
  if (a.status === "Оценено")
    return (
      <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
        <CircleCheck className="size-3" />
        Проверено · {a.grade}/{a.maxScore}
      </span>
    );
  if (a.status === "На проверке")
    return (
      <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
        <Hourglass className="size-3" />
        Сдано
      </span>
    );
  return (
    <span className="shrink-0 rounded-full bg-[#26262c] px-2 py-0.5 text-[11px] text-[#c9c9cf]">
      Не сдано
    </span>
  );
}

/** Задание: срок, статус, ТЗ внутри, сдача до дедлайна (логика — useAssignments). */
function AssignmentItem({
  a,
  now,
  onFile,
}: {
  a: Assignment;
  now: Date | null;
  onFile: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const overdue = isOverdue(a, now);
  const beforeDeadline =
    now !== null && Date.parse(a.deadlineAt) > now.getTime();
  const canSubmit =
    beforeDeadline && (a.status === "Не сдано" || a.status === "На проверке");

  return (
    <div
      id={anchor(a.id)}
      className="scroll-mt-24 rounded-2xl border border-blk-border bg-blk-card p-3.5"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
          <ClipboardList className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="text-sm font-medium">{a.title}</div>
            <StatusChip a={a} />
          </div>
          <div
            className={`mt-1 flex items-center gap-1 text-xs ${overdue ? "text-[#ff8fae]" : "text-blk-muted"}`}
          >
            <CalendarClock className="size-3.5" />
            до {a.deadline}
            {now && a.status === "Не сдано" && (
              <span>· {timeLeft(a.deadlineAt, now)}</span>
            )}
          </div>
        </div>
      </div>

      {a.description && (
        <p className="mt-2 text-xs whitespace-pre-line text-[#c9c9cf]">
          {a.description}
        </p>
      )}

      <AttachedFiles files={a.files} compact />

      {a.status === "Оценено" && a.feedback && (
        <p className="mt-2 rounded-xl bg-[#17171b] px-3 py-2 text-xs text-[#c9c9cf]">
          {a.feedback}
        </p>
      )}

      {a.status === "На проверке" && a.file && (
        <div className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-[#c9c9cf]">
          <FileText className="size-3.5 shrink-0 text-blk-accent" />
          <span className="truncate">{a.file}</span>
        </div>
      )}

      {a.status === "Загрузка" && (
        <div className="mt-3">
          <div className="flex justify-between text-xs text-[#c9c9cf]">
            <span className="truncate">{a.file}</span>
            <span className="tabular-nums">{Math.round(a.progress ?? 0)}%</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#26262c]">
            <div
              className="h-full rounded-full bg-blk-accent transition-[width] duration-150"
              style={{ width: `${a.progress ?? 0}%` }}
            />
          </div>
        </div>
      )}

      {canSubmit && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_SOLUTIONS.join(",")}
            aria-label={`Решение: ${a.title}`}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-blk-accent/40 py-2.5 text-sm text-blk-accent active:bg-blk-accent/5"
          >
            {a.status === "На проверке" ? (
              <>
                <RefreshCw className="size-4" />
                Заменить файл
              </>
            ) : (
              <>
                <Paperclip className="size-4" />
                Прикрепить решение
              </>
            )}
          </button>
        </>
      )}

      {a.status === "Не сдано" && !beforeDeadline && now && (
        <p className="mt-2 text-xs text-[#ff8fae]">
          Срок сдачи прошёл — обратитесь к преподавателю
        </p>
      )}
    </div>
  );
}

function MaterialItem({ m }: { m: StudentMaterial }) {
  const openFile = useOpenFile();
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#1f1f24] text-[#c9c9cf]">
        {createElement(fileIcon(m.name), { className: "size-4" })}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{m.name}</div>
        <div className="truncate text-[11px] text-blk-muted">
          <span className="text-blk-accent/90">{m.category}</span> ·{" "}
          {formatSize(m.size)} · {m.date}
        </div>
      </div>
      <button
        type="button"
        aria-label={`Открыть ${m.name}`}
        onClick={() => openFile("material", m.storagePath, m.name)}
        className="shrink-0 rounded-xl border border-blk-border p-2.5 text-[#c9c9cf] active:bg-blk-accent/5 active:text-blk-accent"
      >
        <Download className="size-4" />
      </button>
    </div>
  );
}

type Item =
  | { kind: "assignment"; at: string; a: Assignment }
  | { kind: "material"; at: string; m: StudentMaterial };

/**
 * «Учёба»: сверху «Скоро сдавать», ниже предметы — материалы и задания
 * вперемешку, новые сверху. ТЗ (materials.assignment_id) — внутри задания.
 */
export function StudyScreen({
  assignments,
  now,
  onSubmit,
}: {
  assignments: Assignment[];
  now: Date | null;
  onSubmit: SubmitSolution;
}) {
  const materials = useStudentMaterials();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Set<string>>(new Set());

  const urgent = pendingByUrgency(assignments, now);
  const items: (Item & { subject: string })[] = [
    ...assignments.map((a) => ({
      kind: "assignment" as const,
      at: a.deadlineAt,
      a,
      subject: a.subject,
    })),
    // ТЗ к заданию показывается внутри задания, а не отдельным материалом
    ...materials
      .filter((m) => !m.assignmentId)
      .map((m) => ({
        kind: "material" as const,
        at: m.createdAt,
        m,
        subject: m.subject,
      })),
  ].filter(
    (i) =>
      filter === "all" ||
      (filter === "assignments"
        ? i.kind === "assignment"
        : i.kind === "material"),
  );
  const subjects = [...new Set(items.map((i) => i.subject))].sort((a, b) =>
    a.localeCompare(b, "ru"),
  );
  const counts = {
    all: assignments.length + materials.filter((m) => !m.assignmentId).length,
    assignments: assignments.length,
    materials: materials.filter((m) => !m.assignmentId).length,
  };

  function toggle(subject: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(subject)) next.delete(subject);
      else next.add(subject);
      return next;
    });
  }

  /** Из «Скоро сдавать» — раскрыть предмет и прокрутить к заданию. */
  function reveal(a: Assignment) {
    setFilter((f) => (f === "materials" ? "all" : f));
    setOpen((prev) => new Set(prev).add(a.subject));
    requestAnimationFrame(() =>
      document
        .getElementById(anchor(a.id))
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <section>
        <h3 className="px-1 text-xs font-medium text-blk-muted">
          Скоро сдавать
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
                  <div className="truncate text-xs text-blk-muted">
                    {a.subject}
                  </div>
                </div>
                <span
                  className={`shrink-0 text-xs font-medium ${late ? "text-[#ff8fae]" : "text-blk-accent"}`}
                >
                  {now ? timeLeft(a.deadlineAt, now) : a.deadline}
                </span>
                <ChevronRight className="size-4 shrink-0 text-blk-muted" />
              </button>
            );
          })}
          {now && urgent.length === 0 && (
            <p className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
              Всё сдано — несданных заданий нет
            </p>
          )}
        </div>
      </section>

      <div
        data-no-swipe
        className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
              filter === f.id
                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border text-[#c9c9cf]"
            }`}
          >
            {f.label}
            <span className="text-blk-muted tabular-nums">{counts[f.id]}</span>
          </button>
        ))}
      </div>

      {subjects.map((subject) => {
        const list = items
          .filter((i) => i.subject === subject)
          .sort((x, y) => y.at.localeCompare(x.at));
        const pending = list.filter(
          (i) => i.kind === "assignment" && i.a.status === "Не сдано",
        ).length;
        const expanded = open.has(subject);
        return (
          <section key={subject} className="rounded-2xl bg-blk-card/40">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => toggle(subject)}
              className="flex w-full items-center gap-2 px-1 py-2 text-left"
            >
              <ChevronRight
                className={`size-4 shrink-0 text-blk-muted transition-transform ${expanded ? "rotate-90" : ""}`}
              />
              <BookOpen className="size-4 shrink-0 text-blk-accent" />
              <span className="flex-1 truncate text-sm font-medium">
                {subject}
              </span>
              {pending > 0 && (
                <span className="rounded-full bg-blk-accent/15 px-2 py-0.5 text-[10px] font-medium text-blk-accent">
                  не сдано {pending}
                </span>
              )}
              <span className="text-xs text-blk-muted tabular-nums">
                {list.length}
              </span>
            </button>
            {/* Задания смонтированы и в свёрнутом блоке: загрузка не теряется */}
            <div hidden={!expanded} className="flex flex-col gap-2 pb-2">
              {list.map((i) =>
                i.kind === "assignment" ? (
                  <AssignmentItem
                    key={i.a.id}
                    a={i.a}
                    now={now}
                    onFile={(file) => onSubmit(i.a, file)}
                  />
                ) : (
                  <MaterialItem key={i.m.id} m={i.m} />
                ),
              )}
            </div>
          </section>
        );
      })}

      {subjects.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-12 text-center">
          <FolderOpen className="size-7 text-[#3a3a42]" />
          <p className="text-sm text-blk-muted">
            {filter === "materials"
              ? "Материалов пока нет"
              : filter === "assignments"
                ? "Заданий пока нет"
                : "Заданий и материалов пока нет"}
          </p>
        </div>
      )}
    </div>
  );
}
