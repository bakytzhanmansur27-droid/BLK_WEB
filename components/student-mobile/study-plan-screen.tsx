"use client";

import {
  EmptySemester,
  semesterTitle,
  studyPlanLine,
  studySemesterNote,
  useStudyPlan,
} from "@/components/student/study-plan-tab";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * ИУП в мобилке (из «Учёбы»): два семестра текущего учебного года —
 * дисциплины, форма контроля (если указана), кредиты и итоги.
 */
export function StudyPlanScreen() {
  const plan = useStudyPlan();
  if (!plan) return null;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl bg-blk-card px-4 py-3">
        <div className="text-sm text-blk-muted">{studyPlanLine(plan)}</div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-sm">{tr("student.study_plan_screen.kreditov_za_god")}</span>
          <span className="text-2xl font-semibold tabular-nums">
            {plan.credits}
          </span>
        </div>
      </div>

      {plan.semesters.map((s) => (
        <section
          key={s.semester}
          aria-label={semesterTitle(s)}
          className="overflow-hidden rounded-2xl bg-blk-card"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-blk-border px-4 py-3">
            <h3 className="text-base font-medium">{semesterTitle(s)}</h3>
            <span className="text-sm text-blk-muted">
              {studySemesterNote(s)}
            </span>
          </div>
          {s.rows.length ? (
            <>
              <ul className="divide-y divide-blk-border/70">
                {s.rows.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{r.subject}</div>
                      {r.control && (
                        <div className="text-sm text-blk-muted">
                          {valueLabel(r.control)}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 text-sm text-[#c9c9cf] tabular-nums">
                      {tr("student.study_plan_tab.kr", { credits: r.credits })}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between border-t border-blk-border bg-(--blk-surface) px-4 py-3 text-sm">
                <span className="text-blk-muted">{tr("student.study_plan_screen.itogo_za_semestr")}</span>
                <span className="font-semibold tabular-nums">
                  {tr("student.study_plan_tab.kr", { credits: s.credits })}
                </span>
              </div>
            </>
          ) : (
            <EmptySemester />
          )}
        </section>
      ))}

      <p className="px-1 text-sm text-blk-muted">
        {tr("student.study_plan_screen.plan_sostavlyaet_uchebnaya_chast_netochn")}
      </p>
    </div>
  );
}
