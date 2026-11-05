"use client";

import { ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import {
  maxGpa,
  averageScore,
  sameTerm,
  semesterLabel,
  termKey,
  type Term,
  finalFormulaLabel,
  gradeScale,
  letter,
} from "@/lib/data";
import { selectClass } from "@/components/ui/modal";
import { useCurrentStudent } from "./data";
import { GPA_PENDING, letterColor, ScoreDetails } from "./subject-progress";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Верх шкалы для подсказки — из шкалы учреждения (gradeScale()). */
const scaleRows = () =>
  gradeScale()
    .slice(0, 6)
    .map((row, i, all) => {
      const max = i === 0 ? 100 : all[i - 1].min - 1;
      return [row.letter, `${row.min}–${max}`, row.points.toFixed(2)];
    });

export function GradesTab() {
  const [picked, setPicked] = useState<Term | undefined>();
  const { results, gpa, credits, term, terms } = useCurrentStudent(picked);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const finals = results.flatMap((g) => (g.final === null ? [] : [g.final]));
  const avgFinal = finals.length
    ? Math.round(finals.reduce((a, f) => a + f, 0) / finals.length)
    : null;
  // Итогов нет — текущий средний по всем баллам за занятия, задания и тесты
  const avgCurrent = averageScore(results.flatMap((g) => g.items));

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-medium">{tr("student.grades_tab.uspevaemost")}</h2>
            {terms.length > 1 ? (
              <select
                aria-label={valueLabel("Семестр")}
                value={termKey(term)}
                onChange={(e) =>
                  setPicked(terms.find((t) => termKey(t) === e.target.value))
                }
                className={selectClass}
              >
                {terms.map((t) => (
                  <option key={termKey(t)} value={termKey(t)}>
                    {semesterLabel(t)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm text-blk-muted">
                · {semesterLabel(term)}
              </span>
            )}
          </div>
          <span className="text-xs text-blk-muted">{finalFormulaLabel()}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3 pr-4 pl-6 font-medium">{tr("common.value.1xeg585")}</th>
                <th className="py-3 pr-4 text-center font-medium">{tr("common.value.575955")}</th>
                <th className="py-3 pr-4 text-center font-medium">{tr("common.value.124blfu")}</th>
                <th className="py-3 pr-4 text-center font-medium">{tr("common.value.11ubzqv")}</th>
                <th className="py-3 pr-4 text-center font-medium">{tr("common.value.1hqt9m1")}</th>
                <th className="py-3 pr-4 text-center font-medium">{tr("student.subject_screen.itog")}</th>
                <th className="py-3 pr-6 text-center font-medium">{tr("student.transcript_tab.ocenka")}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((g) => {
                const l = g.final === null ? null : letter(g.final);
                const expanded = open.has(g.subjectId);
                return (
                  <Fragment key={g.subjectId}>
                    <tr className="border-b border-blk-border/70 last:border-0 hover:bg-(--blk-surface)">
                      <td className="py-3 pr-4 pl-6">
                        <button
                          type="button"
                          onClick={() => toggle(g.subjectId)}
                          aria-expanded={expanded}
                          className="flex items-start gap-1.5 text-left"
                        >
                          <ChevronRight
                            className={`mt-0.5 size-4 shrink-0 text-blk-muted transition-transform ${expanded ? "rotate-90" : ""}`}
                          />
                          <span>
                            <span className="block font-medium">
                              {g.subject}
                            </span>
                            <span className="block text-xs text-blk-muted">
                              {tr("student.grades_tab.ballov", { teacher: g.teacher, count: g.items.length })}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="py-3 pr-4 text-center text-[#c9c9cf]">
                        {g.credits}
                      </td>
                      <td className="py-3 pr-4 text-center tabular-nums">
                        {g.rk1 ?? "—"}
                      </td>
                      <td className="py-3 pr-4 text-center tabular-nums">
                        {g.rk2 ?? "—"}
                      </td>
                      <td className="py-3 pr-4 text-center tabular-nums">
                        {g.exam ?? "—"}
                      </td>
                      <td className="py-3 pr-4 text-center font-semibold tabular-nums">
                        {g.final ?? (
                          <span
                            title={tr("common.student_subject_progress.tekuschiy_sredniy_ball_za_zanyatiya")}
                            className="font-normal"
                          >
                            {g.current ?? "—"}
                            {g.current !== null && (
                              <span className="block text-[10px] text-blk-muted">
                                {tr("common.student_subject_progress.tekuschiy_sredniy")}
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-6 text-center">
                        {l ? (
                          <span
                            className={`inline-flex min-w-12 justify-center rounded-full border px-2 py-0.5 text-xs font-semibold ${letterColor(l.letter)}`}
                          >
                            {l.letter} · {l.points.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-xs text-blk-muted">
                            {tr("student.grades_tab.posle_ekzamena")}
                          </span>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="border-b border-blk-border/70 bg-(--blk-surface)/60">
                        <td colSpan={7} className="py-3 pr-6 pl-12">
                          <ScoreDetails result={g} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {results.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {valueLabel(sameTerm(terms[0], term)
                      ? tr("student.grades_screen.v_raspisanii_gruppy_poka_net")
                      : tr("student.grades_screen.za_etot_semestr_ocenok_net"))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex flex-col gap-6">
        <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
          <div className="text-sm text-blk-muted">{tr("student.student_header.gpa_za_semestr")}</div>
          <div className="mt-2 text-5xl font-bold tracking-tight">
            {gpa === null ? "—" : gpa.toFixed(2)}
            <span className="text-lg font-normal text-blk-muted">
              {" "}
              / {maxGpa().toFixed(2)}
            </span>
          </div>
          {gpa === null && (
            <p className="mt-1 text-xs text-blk-muted">GPA {valueLabel(GPA_PENDING())}</p>
          )}
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-(--blk-track)">
            <div
              className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
              style={{ width: `${((gpa ?? 0) / maxGpa()) * 100}%` }}
            />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-blk-muted">{tr("student.screens.kreditov")}</dt>
              <dd className="font-medium">{credits}</dd>
            </div>
            <div>
              <dt className="text-xs text-blk-muted">
                {valueLabel(avgFinal === null && avgCurrent !== null
                  ? tr("student.grades_tab.tekuschiy_sredniy")
                  : tr("student.grades_tab.sredniy_itog"))}
              </dt>
              <dd className="font-medium">{avgFinal ?? avgCurrent ?? "—"}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-blk-muted">
            {tr("student.grades_tab.gpa_srednee_ballov_po_bukvennym")}
          </p>
        </section>

        <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
          <div className="text-sm text-blk-muted">{tr("student.grades_tab.shkala_ocenivaniya")}</div>
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">
            {scaleRows().map(([l, range, pts]) => (
              <li key={l} className="flex items-center justify-between">
                <span
                  className={`inline-flex min-w-9 justify-center rounded-md border px-1.5 text-xs font-semibold ${letterColor(l)}`}
                >
                  {l}
                </span>
                <span className="text-blk-muted tabular-nums">{range}</span>
                <span className="tabular-nums">{pts}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
