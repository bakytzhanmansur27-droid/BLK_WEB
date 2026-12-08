"use client";

import { ChevronDown, ClipboardPaste, Gauge, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, GlassSkeleton } from "@/components/glass/glass";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { compareGroupCodes } from "@/lib/data/groups";
import { useDatabase } from "@/lib/data/provider";
import { examsApi } from "@/lib/exams/client";
import { isPastExam, type Exam } from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";
import { BankEditor } from "./bank-editor";
import { BankStatusLine, MaterialsButton, useBankStats } from "./bank-status";
import { ExamCard } from "./exam-card";
import { ExamBulkModal } from "./exam-bulk-modal";
import { ExamDays } from "./exams-list";
import { ExamModal } from "./exam-modal";
import { GroupReadinessModal } from "./group-readiness-modal";
import { useExams } from "./use-exams";

const ALL = "";

/**
 * Экзамены админа (/exams): список по датам с фильтром группы, «Добавить
 * экзамен» (с преподавателем), «Массовое добавление», изменить, удалить с
 * подтверждением, материалы для подготовки (загрузить, проверить и
 * опубликовать вместо преподавателя) и готовность группы. Создаёт и меняет
 * экзамены только админ (RLS); преподаватель — «Мои экзамены».
 */
export function ExamsManager() {
  const db = useDatabase();
  const now = useNow();
  const groups = useMemo(
    () => [...new Set(db.groups.map((g) => g.id))].sort(compareGroupCodes),
    [db.groups],
  );
  const { state, exams, reload } = useExams();
  const { stats, reload: reloadStats } = useBankStats(exams.map((e) => e.id));
  const [materials, setMaterials] = useState<Exam | null>(null);
  const [group, setGroup] = useState(ALL);
  const [editing, setEditing] = useState<Exam | "new" | null>(null);
  const [bulk, setBulk] = useState(false);
  const [deleting, setDeleting] = useState<Exam | null>(null);
  const [readiness, setReadiness] = useState<Exam | null>(null);
  const [pending, submit] = usePendingSubmit();

  const shown = exams.filter((e) => group === ALL || e.group === group);
  const upcoming = now ? shown.filter((e) => !isPastExam(e, now)) : shown;
  const past = now ? shown.filter((e) => isPastExam(e, now)) : [];
  const editableGroups = group === ALL ? groups : [group, ...groups.filter((g) => g !== group)];

  function remove(exam: Exam) {
    void submit(async () => {
      try {
        await examsApi.remove(db, exam.id);
        toast.success(tr("common.exams.deleted"));
        setDeleting(null);
        reload();
      } catch (e) {
        toastDataError(e);
      }
    });
  }

  const card = (exam: Exam, muted: boolean) => (
    <div className="flex flex-col gap-2">
    <ExamCard
      exam={exam}
      now={now}
      muted={muted}
      action={
        <>
        <MaterialsButton subject={exam.subject} onClick={() => setMaterials(exam)} />
        <button
          type="button"
          onClick={() => setReadiness(exam)}
          className="flex min-h-9 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 text-sm font-medium text-blk-accent hover:bg-blk-accent/25"
        >
          <Gauge aria-hidden className="size-4" />
          {tr("common.exams.group_readiness")}
        </button>
        </>
      }
      onEdit={() => setEditing(exam)}
      onDelete={() => setDeleting(exam)}
    />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-3">
        <BankStatusLine stats={stats.get(exam.id)} />
        {!exam.teacherId && (
          <span data-no-teacher className="text-sm text-amber-300">
            {exam.teacherName
              ? tr("common.exam_bank.teacher_outside")
              : tr("common.exam_bank.teacher_none")}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="exams-group-filter">
          {tr("common.exams.f_group")}
        </label>
        <select
          id="exams-group-filter"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          className={selectClass}
        >
          <option value={ALL}>{tr("common.exams.all_groups")}</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!groups.length}
            onClick={() => setBulk(true)}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <ClipboardPaste aria-hidden className="size-4" />
            {tr("common.exams.bulk_title")}
          </button>
          <button
            type="button"
            disabled={!groups.length}
            onClick={() => setEditing("new")}
            className={`${primaryButtonClass} disabled:opacity-50`}
          >
            <Plus aria-hidden className="size-4" />
            {tr("common.exams.add_title")}
          </button>
        </div>
      </div>

      {state.status === "loading" ? (
        <div aria-busy className="flex flex-col gap-3">
          <GlassSkeleton className="h-32 rounded-2xl" />
          <GlassSkeleton className="h-32 rounded-2xl" />
        </div>
      ) : state.status === "error" ? (
        <EmptyState text={state.message} />
      ) : !shown.length ? (
        <EmptyState text={tr("common.exams.empty")} />
      ) : (
        <>
          {upcoming.length ? (
            <ExamDays exams={upcoming} render={(e) => card(e, false)} />
          ) : (
            <EmptyState text={tr("common.exams.empty_upcoming")} />
          )}
          {past.length > 0 && (
            <details className="group rounded-2xl border border-blk-border">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm text-[#c9c9cf] [&::-webkit-details-marker]:hidden">
                {tr("common.exams.past", { count: past.length })}
                <ChevronDown
                  aria-hidden
                  className="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="px-3 pb-3">
                <ExamDays exams={[...past].reverse()} render={(e) => card(e, true)} />
              </div>
            </details>
          )}
        </>
      )}

      {editing && (
        <ExamModal
          exam={editing === "new" ? null : editing}
          groups={editing === "new" ? editableGroups : groups}
          exams={exams}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
      {bulk && (
        <ExamBulkModal
          groups={editableGroups}
          exams={exams}
          onClose={() => setBulk(false)}
          onSaved={reload}
        />
      )}
      {materials && (
        <BankEditor
          exam={materials}
          onClose={() => setMaterials(null)}
          onChanged={reloadStats}
        />
      )}
      {readiness && (
        <GroupReadinessModal exam={readiness} onClose={() => setReadiness(null)} />
      )}
      {deleting && (
        <Modal title={tr("common.exams.delete_title")} onClose={() => setDeleting(null)}>
          <div className="flex flex-col gap-4 px-6 py-5">
            <p className="text-sm [overflow-wrap:anywhere]">
              {tr("common.exams.delete_confirm", {
                subject: deleting.subject,
                group: deleting.group,
                date: deleting.date,
              })}
            </p>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setDeleting(null)} className={secondaryButtonClass}>
                {tr("common.modal.otmena")}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => remove(deleting)}
                className="flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-(--blk-on-accent) disabled:opacity-60"
              >
                {tr("common.exams.delete")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
