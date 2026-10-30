"use client";

import { ClipboardList } from "lucide-react";
import {
  academicYearLabel,
  studentStudyPlan,
  type StudyPlan,
  type StudyPlanSemester,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { useStudentId } from "./data";

/** ИУП текущего учебного года (только просмотр); null — студента нет. */
export function useStudyPlan(): StudyPlan | null {
  const db = useDatabase();
  const studentId = useStudentId();
  return studentStudyPlan(db, studentId);
}

/** «2026–2027 учебный год · CS-2401 · 1 курс». */
export const studyPlanLine = (plan: StudyPlan) =>
  `${academicYearLabel(plan.year)} учебный год · ${plan.group} · ${plan.course} курс`;

export const STUDY_PLAN_EMPTY =
  "Дисциплины этого семестра ещё не внесены в учебный план";

/** «1 семестр · 3-й по плану» — номер в году и семестр обучения. */
export const semesterTitle = (s: StudyPlanSemester) => `${s.semester} семестр`;
export const studySemesterNote = (s: StudyPlanSemester) =>
  `${s.studySemester}-й семестр обучения`;

/**
 * Вкладка «ИУП» (каз. ЖОЖ): дисциплины учебного плана группы на 1-й и
 * 2-й семестр текущего учебного года — кредиты, форма контроля (если
 * указана), итоги по семестрам и за год.
 */
export function StudyPlanTab() {
  const plan = useStudyPlan();
  if (!plan) return null;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-blk-border bg-blk-card px-6 py-5">
        <div>
          <h2 className="text-lg font-medium">Индивидуальный учебный план</h2>
          <p className="mt-1 text-sm text-blk-muted">{studyPlanLine(plan)}</p>
        </div>
        <dl className="flex gap-8 text-sm">
          {plan.semesters.map((s) => (
            <div key={s.semester}>
              <dt className="text-xs text-blk-muted">{semesterTitle(s)}</dt>
              <dd className="mt-0.5 font-medium tabular-nums">
                {s.credits} кр.
              </dd>
            </div>
          ))}
          <div>
            <dt className="text-xs text-blk-muted">За год</dt>
            <dd className="mt-0.5 text-lg leading-tight font-semibold tabular-nums">
              {plan.credits} кр.
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        {plan.semesters.map((s) => (
          <section
            key={s.semester}
            aria-label={semesterTitle(s)}
            className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card"
          >
            <div className="flex items-baseline justify-between gap-3 border-b border-blk-border px-6 py-4">
              <h3 className="font-medium">{semesterTitle(s)}</h3>
              <span className="text-xs text-blk-muted">
                {studySemesterNote(s)}
              </span>
            </div>
            {s.rows.length ? (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-blk-border text-xs text-blk-muted">
                    <th className="py-3 pr-4 pl-6 font-medium">Дисциплина</th>
                    {plan.hasControl && (
                      <th className="py-3 pr-4 font-medium">Форма контроля</th>
                    )}
                    <th className="py-3 pr-6 text-right font-medium">
                      Кредиты
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((r) => (
                    <tr
                      key={r.id}
                      className="border-b border-blk-border/70 last:border-0"
                    >
                      <td className="py-3 pr-4 pl-6 font-medium">
                        {r.subject}
                      </td>
                      {plan.hasControl && (
                        <td className="py-3 pr-4 text-[#c9c9cf]">
                          {r.control ?? (
                            <span className="text-blk-muted">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-3 pr-6 text-right tabular-nums">
                        {r.credits}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-blk-border bg-[#17171b] text-sm">
                    <td
                      colSpan={plan.hasControl ? 2 : 1}
                      className="py-3 pr-4 pl-6 text-blk-muted"
                    >
                      Итого за семестр · дисциплин: {s.rows.length}
                    </td>
                    <td className="py-3 pr-6 text-right font-semibold tabular-nums">
                      {s.credits}
                    </td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <EmptySemester />
            )}
          </section>
        ))}
      </div>

      <p className="text-xs text-blk-muted">
        План составляет учебная часть. Если дисциплина или кредиты указаны
        неверно — обратитесь к куратору или в деканат.
      </p>
    </div>
  );
}

export function EmptySemester() {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <ClipboardList className="size-6 text-[#3a3a42]" />
      <p className="text-sm text-blk-muted">{STUDY_PLAN_EMPTY}</p>
    </div>
  );
}
