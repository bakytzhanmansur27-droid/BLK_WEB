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
            <h2 className="text-lg font-medium">Успеваемость</h2>
            {terms.length > 1 ? (
              <select
                aria-label="Семестр"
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
                <th className="py-3 pr-4 pl-6 font-medium">Дисциплина</th>
                <th className="py-3 pr-4 text-center font-medium">Кредиты</th>
                <th className="py-3 pr-4 text-center font-medium">РК1</th>
                <th className="py-3 pr-4 text-center font-medium">РК2</th>
                <th className="py-3 pr-4 text-center font-medium">Экзамен</th>
                <th className="py-3 pr-4 text-center font-medium">Итог</th>
                <th className="py-3 pr-6 text-center font-medium">Оценка</th>
              </tr>
            </thead>
            <tbody>
              {results.map((g) => {
                const l = g.final === null ? null : letter(g.final);
                const expanded = open.has(g.subjectId);
                return (
                  <Fragment key={g.subjectId}>
                    <tr className="border-b border-blk-border/70 last:border-0 hover:bg-[#17171b]">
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
                              {g.teacher} · баллов: {g.items.length}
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
                            title="Текущий средний балл за занятия, задания и тесты"
                            className="font-normal"
                          >
                            {g.current ?? "—"}
                            {g.current !== null && (
                              <span className="block text-[10px] text-blk-muted">
                                текущий средний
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
                            после экзамена
                          </span>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="border-b border-blk-border/70 bg-[#17171b]/60">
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
                    {sameTerm(terms[0], term)
                      ? "В расписании группы пока нет дисциплин"
                      : "За этот семестр оценок нет"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex flex-col gap-6">
        <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
          <div className="text-sm text-blk-muted">GPA за семестр</div>
          <div className="mt-2 text-5xl font-bold tracking-tight">
            {gpa === null ? "—" : gpa.toFixed(2)}
            <span className="text-lg font-normal text-blk-muted">
              {" "}
              / {maxGpa().toFixed(2)}
            </span>
          </div>
          {gpa === null && (
            <p className="mt-1 text-xs text-blk-muted">GPA {GPA_PENDING}</p>
          )}
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#26262c]">
            <div
              className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
              style={{ width: `${((gpa ?? 0) / maxGpa()) * 100}%` }}
            />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-blk-muted">Кредитов</dt>
              <dd className="font-medium">{credits}</dd>
            </div>
            <div>
              <dt className="text-xs text-blk-muted">
                {avgFinal === null && avgCurrent !== null
                  ? "Текущий средний"
                  : "Средний итог"}
              </dt>
              <dd className="font-medium">{avgFinal ?? avgCurrent ?? "—"}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-blk-muted">
            GPA — среднее баллов по буквенным оценкам итогов, взвешенное по
            кредитам. Текущие баллы за занятия, задания и тесты в GPA не входят.
          </p>
        </section>

        <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
          <div className="text-sm text-blk-muted">Шкала оценивания</div>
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
