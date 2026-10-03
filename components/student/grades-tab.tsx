"use client";

import { GRADE_SCALE, letter } from "@/lib/data";
import { useCurrentStudent } from "./data";

function letterColor(l: string) {
  if (l.startsWith("A"))
    return "text-emerald-300 bg-emerald-400/10 border-emerald-400/20";
  if (l.startsWith("B"))
    return "text-blk-accent bg-blk-accent/10 border-blk-accent/25";
  if (l.startsWith("C"))
    return "text-amber-300 bg-amber-400/10 border-amber-400/20";
  return "text-[#ff8fae] bg-[#ff5c8a]/10 border-[#ff5c8a]/20";
}

/** Верх шкалы для подсказки — из единой GRADE_SCALE. */
const SCALE = GRADE_SCALE.slice(0, 6).map((row, i) => {
  const max = i === 0 ? 100 : GRADE_SCALE[i - 1].min - 1;
  return [row.letter, `${row.min}–${max}`, row.points.toFixed(2)];
});

export function GradesTab() {
  const { results, gpa, credits } = useCurrentStudent();
  const avgScore = results.length
    ? Math.round(results.reduce((a, g) => a + g.final, 0) / results.length)
    : 0;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
          <h2 className="text-lg font-medium">Успеваемость · 1 семестр</h2>
          <span className="text-xs text-blk-muted">
            Итог = 30% РК1 + 30% РК2 + 40% экзамен
          </span>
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
                const score = g.final;
                const l = letter(score);
                return (
                  <tr
                    key={g.subject}
                    className="border-b border-blk-border/70 last:border-0 hover:bg-[#17171b]"
                  >
                    <td className="py-3 pr-4 pl-6">
                      <div className="font-medium">{g.subject}</div>
                      <div className="text-xs text-blk-muted">{g.teacher}</div>
                    </td>
                    <td className="py-3 pr-4 text-center text-[#c9c9cf]">
                      {g.credits}
                    </td>
                    <td className="py-3 pr-4 text-center tabular-nums">
                      {g.rk1}
                    </td>
                    <td className="py-3 pr-4 text-center tabular-nums">
                      {g.rk2}
                    </td>
                    <td className="py-3 pr-4 text-center tabular-nums">
                      {g.exam}
                    </td>
                    <td className="py-3 pr-4 text-center font-semibold tabular-nums">
                      {score}
                    </td>
                    <td className="py-3 pr-6 text-center">
                      <span
                        className={`inline-flex min-w-12 justify-center rounded-full border px-2 py-0.5 text-xs font-semibold ${letterColor(l.letter)}`}
                      >
                        {l.letter} · {l.points.toFixed(2)}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {results.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    Пока нет оценок — они появятся после первого рубежного
                    контроля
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
            <span className="text-lg font-normal text-blk-muted"> / 4.00</span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#26262c]">
            <div
              className="h-full rounded-full bg-linear-to-r from-[#9c7c88] to-blk-accent"
              style={{ width: `${((gpa ?? 0) / 4) * 100}%` }}
            />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-blk-muted">Кредитов</dt>
              <dd className="font-medium">{credits}</dd>
            </div>
            <div>
              <dt className="text-xs text-blk-muted">Средний балл</dt>
              <dd className="font-medium">{results.length ? avgScore : "—"}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-blk-muted">
            GPA — среднее баллов по буквенным оценкам, взвешенное по кредитам.
          </p>
        </section>

        <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
          <div className="text-sm text-blk-muted">Шкала оценивания</div>
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">
            {SCALE.map(([l, range, pts]) => (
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
