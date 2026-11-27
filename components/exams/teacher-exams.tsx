"use client";

import { ChevronDown, Gauge } from "lucide-react";
import { EmptyState, GlassSkeleton } from "@/components/glass/glass";
import { useNow } from "@/components/ui/use-now";
import { isPastExam, type Exam } from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";
import { useState } from "react";
import { BankEditor } from "./bank-editor";
import { BankStatusLine, MaterialsButton, useBankStats } from "./bank-status";
import { ExamCard } from "./exam-card";
import { ExamDays } from "./exams-list";
import { GroupReadinessModal } from "./group-readiness-modal";
import { useExams } from "./use-exams";

/**
 * «Мои экзамены» преподавателя (/teacher → «Расписание → Экзамены»): только
 * экзамены, где он назначен (exams.teacher_id). Создаёт и меняет экзамены
 * администрация; здесь — «Материалы для подготовки» и «Готовность группы».
 */
export function TeacherExams({ teacherId }: { teacherId: string }) {
  const now = useNow();
  const { state, exams } = useExams((e) => e.teacherId === teacherId);
  const { stats, reload } = useBankStats(exams.map((e) => e.id));
  const [open, setOpen] = useState<Exam | null>(null);
  const [readiness, setReadiness] = useState<Exam | null>(null);

  const upcoming = now ? exams.filter((e) => !isPastExam(e, now)) : exams;
  const past = now ? exams.filter((e) => isPastExam(e, now)) : [];

  const card = (exam: Exam, muted: boolean) => (
    <div className="flex flex-col gap-2">
      <ExamCard
        exam={exam}
        now={now}
        muted={muted}
        action={
          <>
            <MaterialsButton subject={exam.subject} onClick={() => setOpen(exam)} />
            <button
              type="button"
              onClick={() => setReadiness(exam)}
              className="flex min-h-9 items-center gap-1.5 rounded-xl border border-blk-border px-3 text-sm text-[#c9c9cf] hover:bg-(--blk-surface-2)"
            >
              <Gauge aria-hidden className="size-4" />
              {tr("common.exams.group_readiness")}
            </button>
          </>
        }
      />
      <div className="pl-3">
        <BankStatusLine stats={stats.get(exam.id)} />
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold">{tr("common.exam_bank.my_exams")}</h3>
        <p className="text-sm text-blk-muted">{tr("common.exam_bank.my_exams_hint")}</p>
      </div>
      {state.status === "loading" ? (
        <div aria-busy className="flex flex-col gap-3">
          <GlassSkeleton className="h-32 rounded-2xl" />
          <GlassSkeleton className="h-32 rounded-2xl" />
        </div>
      ) : state.status === "error" ? (
        <EmptyState text={state.message} />
      ) : !exams.length ? (
        <EmptyState text={tr("common.exam_bank.my_exams_empty")} />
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
      {open && <BankEditor exam={open} onClose={() => setOpen(null)} onChanged={reload} />}
      {readiness && (
        <GroupReadinessModal exam={readiness} onClose={() => setReadiness(null)} />
      )}
    </div>
  );
}
