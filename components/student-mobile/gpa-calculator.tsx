"use client";

import { Calculator, Lock, Target } from "lucide-react";
import { useState } from "react";
import { useCurrentStudent } from "@/components/student/data";
import {
  computeGpa,
  finalFormulaLabel,
  finalScore,
  GRADE_PART_LABEL,
  GRADE_PARTS,
  gradeScale,
  letter,
  minScoreForLetter,
  type GradePart,
  type SubjectResult,
} from "@/lib/data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Mode = "forecast" | "goal";
type Inputs = Record<string, Partial<Record<GradePart, string>>>;

/** Буквы для цели — без F */
/** Буквы для цели — шкала учреждения без F. */
const goalLetters = () => gradeScale().filter((r) => r.points > 0);

const parse = (v: string | undefined) =>
  v === undefined || v === "" ? null : Math.min(100, Number(v));

/**
 * Калькулятор GPA: реальные РК1/РК2/экзамен подставлены и не меняются,
 * недостающие можно ввести («а если я получу…»). Ничего не сохраняет.
 */
export function GpaCalculator() {
  const { results } = useCurrentStudent();
  const [mode, setMode] = useState<Mode>("forecast");
  const [inputs, setInputs] = useState<Inputs>({});
  const [goal, setGoal] = useState<string>(goalLetters()[0].letter);

  const value = (r: SubjectResult, p: GradePart) =>
    r[p] ?? parse(inputs[r.subjectId]?.[p]);

  function setInput(subjectId: string, part: GradePart, v: string) {
    setInputs((prev) => ({
      ...prev,
      [subjectId]: {
        ...prev[subjectId],
        [part]: v.replace(/[^\d]/g, "").slice(0, 3),
      },
    }));
  }

  const rows = results.map((r) => {
    const [rk1, rk2, exam] = GRADE_PARTS.map((p) => value(r, p));
    const final =
      rk1 !== null && rk2 !== null && exam !== null
        ? finalScore({ rk1, rk2, exam })
        : null;
    return { r, rk1, rk2, exam, final };
  });
  const complete = rows.flatMap((x) =>
    x.final === null ? [] : [{ credits: x.r.credits, final: x.final }],
  );
  const gpa = complete.length ? computeGpa(complete) : null;
  const goalPoints = goalLetters().find((l) => l.letter === goal)?.points ?? 4;

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="flex rounded-2xl bg-blk-card p-1 text-sm">
        {(
          [
            ["forecast", valueLabel("Прогноз"), Calculator],
            ["goal", valueLabel("Цель"), Target],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => setMode(id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 ${
              mode === id
                ? "bg-blk-accent/15 font-medium text-blk-accent"
                : "text-blk-muted"
            }`}
          >
            <Icon className="size-4" />
            {valueLabel(label)}
          </button>
        ))}
      </div>

      {mode === "forecast" ? (
        <section className="rounded-2xl border border-blk-accent/30 bg-blk-accent/10 p-4 text-center">
          <div className="text-sm text-blk-muted">{tr("student.gpa_calculator.prognoz_gpa_za_semestr")}</div>
          <div className="mt-1 text-4xl font-bold tabular-nums">
            {gpa === null ? "—" : gpa.toFixed(2)}
          </div>
          <div className="mt-1 text-sm text-blk-muted">
            {complete.length
              ? tr("student.gpa_calculator.po_iz_predmetov", { count: complete.length, count2: rows.length })
              : tr("student.gpa_calculator.vvedite_nedostayuschie_ocenki_poyavitsya")}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl bg-blk-card p-4">
          <div className="text-sm text-blk-muted">
            {tr("student.gpa_calculator.hochu_poluchit_po_predmetu_bukvu")}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {goalLetters().map((l) => (
              <button
                key={l.letter}
                type="button"
                aria-pressed={goal === l.letter}
                onClick={() => setGoal(l.letter)}
                className={`min-w-10 rounded-lg px-2 py-1 text-sm font-semibold ${
                  goal === l.letter
                    ? "bg-blk-accent text-(--blk-on-accent)"
                    : "bg-(--blk-surface) text-[#c9c9cf]"
                }`}
              >
                {l.letter}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-blk-muted">
            {tr("student.gpa_calculator.nizhe_minimum_na_ekzamene_pri")}
          </p>
        </section>
      )}

      <ul className="flex flex-col gap-2">
        {rows.map(({ r, rk1, rk2, final }) => {
          const l = final === null ? null : letter(final);
          const need =
            mode === "goal" && rk1 !== null && rk2 !== null && r.exam === null
              ? minScoreForLetter({ rk1, rk2, exam: null }, goalPoints)
              : undefined;
          return (
            <li key={r.subjectId} className="rounded-2xl bg-blk-card p-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-sm font-medium">
                  {r.subject}
                </span>
                <span className="shrink-0 text-sm tabular-nums">
                  {l ? (
                    <>
                      <span className="text-blk-muted">{final}</span>{" "}
                      <span className="font-semibold text-blk-accent">
                        {l.letter}
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-blk-muted">
                      {tr("student.study_plan_tab.kr", { credits: r.credits })}
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {GRADE_PARTS.map((p) => {
                  const real = r[p];
                  return (
                    <label key={p} className="text-sm text-blk-muted">
                      {GRADE_PART_LABEL[p]}
                      {real !== null ? (
                        <span
                          title={tr("student.gpa_calculator.vystavleno_prepodavatelem")}
                          className="mt-0.5 flex items-center justify-center gap-1 rounded-lg bg-(--blk-surface) py-1.5 text-sm font-semibold text-blk-text tabular-nums"
                        >
                          {real}
                          <Lock className="size-3 text-blk-muted" />
                        </span>
                      ) : (
                        <input
                          inputMode="numeric"
                          placeholder={tr("student.gpa_calculator.esli")}
                          value={inputs[r.subjectId]?.[p] ?? ""}
                          onChange={(e) =>
                            setInput(r.subjectId, p, e.target.value)
                          }
                          className="mt-0.5 w-full rounded-lg border border-dashed border-blk-border bg-transparent py-1.5 text-center text-sm text-blk-text tabular-nums outline-none placeholder:text-blk-muted focus:border-blk-accent/60"
                        />
                      )}
                    </label>
                  );
                })}
              </div>
              {mode === "goal" && (
                <p className="mt-2 text-sm">
                  {r.exam !== null ? (
                    <span className="text-blk-muted">
                      {tr("student.gpa_calculator.itog_uzhe_vystavlen", { value: l ? `: ${l.letter}` : "" })}
                    </span>
                  ) : need === undefined ? (
                    <span className="text-blk-muted">
                      {tr("student.gpa_calculator.vvedite_rk1_i_rk2_poschitaem")}
                    </span>
                  ) : need === null ? (
                    <span className="text-[#ff8a94]">
                      {tr("student.gpa_calculator.uzhe_nedostizhimo_dazhe_100_na", { goal })}
                    </span>
                  ) : (
                    <span className="text-emerald-300">
                      {tr("student.gpa_calculator.dlya_nuzhno_na_ekzamene_minimum", { goal })}{" "}
                      <span className="font-semibold tabular-nums">{need}</span>
                      {valueLabel(need === 0 ? tr("student.gpa_calculator.uzhe_garantirovano") : "")}
                    </span>
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="px-1 text-center text-sm text-blk-muted">
        {tr("student.gpa_calculator.raschet_tolko_na_etom_ekrane", { finalFormulaLabel: finalFormulaLabel() })}
      </p>
    </div>
  );
}
