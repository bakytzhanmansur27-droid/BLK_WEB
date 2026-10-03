"use client";

import { Calculator, Lock, Target } from "lucide-react";
import { useState } from "react";
import { useCurrentStudent } from "@/components/student/data";
import {
  computeGpa,
  finalScore,
  GRADE_PART_LABEL,
  GRADE_PARTS,
  GRADE_SCALE,
  letter,
  type GradePart,
  type SubjectResult,
} from "@/lib/data";

type Mode = "forecast" | "goal";
type Inputs = Record<string, Partial<Record<GradePart, string>>>;

/** Буквы для цели — без F */
const GOAL_LETTERS = GRADE_SCALE.filter((r) => r.points > 0);

const parse = (v: string | undefined) =>
  v === undefined || v === "" ? null : Math.min(100, Number(v));

/**
 * Минимальный балл за экзамен для буквы — перебором через finalScore и
 * letter (формулы не дублируются). null — даже 100 не хватит.
 */
function examForLetter(rk1: number, rk2: number, points: number) {
  for (let exam = 0; exam <= 100; exam++)
    if (letter(finalScore({ rk1, rk2, exam })).points >= points) return exam;
  return null;
}

/**
 * Калькулятор GPA: реальные РК1/РК2/экзамен подставлены и не меняются,
 * недостающие можно ввести («а если я получу…»). Ничего не сохраняет.
 */
export function GpaCalculator() {
  const { results } = useCurrentStudent();
  const [mode, setMode] = useState<Mode>("forecast");
  const [inputs, setInputs] = useState<Inputs>({});
  const [goal, setGoal] = useState<string>(GOAL_LETTERS[0].letter);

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
  const goalPoints = GOAL_LETTERS.find((l) => l.letter === goal)?.points ?? 4;

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="flex rounded-2xl bg-blk-card p-1 text-sm">
        {(
          [
            ["forecast", "Прогноз", Calculator],
            ["goal", "Цель", Target],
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
            {label}
          </button>
        ))}
      </div>

      {mode === "forecast" ? (
        <section className="rounded-2xl border border-blk-accent/30 bg-blk-accent/10 p-4 text-center">
          <div className="text-xs text-blk-muted">Прогноз GPA за семестр</div>
          <div className="mt-1 text-4xl font-bold tabular-nums">
            {gpa === null ? "—" : gpa.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-blk-muted">
            {complete.length
              ? `по ${complete.length} из ${rows.length} предметов`
              : "Введите недостающие оценки — появится прогноз"}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl bg-blk-card p-4">
          <div className="text-xs text-blk-muted">
            Хочу получить по предмету букву
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {GOAL_LETTERS.map((l) => (
              <button
                key={l.letter}
                type="button"
                aria-pressed={goal === l.letter}
                onClick={() => setGoal(l.letter)}
                className={`min-w-10 rounded-lg px-2 py-1 text-sm font-semibold ${
                  goal === l.letter
                    ? "bg-blk-accent text-[#1a1014]"
                    : "bg-[#17171b] text-[#c9c9cf]"
                }`}
              >
                {l.letter}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-blk-muted">
            Ниже — минимум на экзамене при ваших РК1 и РК2.
          </p>
        </section>
      )}

      <ul className="flex flex-col gap-2">
        {rows.map(({ r, rk1, rk2, final }) => {
          const l = final === null ? null : letter(final);
          const need =
            mode === "goal" && rk1 !== null && rk2 !== null && r.exam === null
              ? examForLetter(rk1, rk2, goalPoints)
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
                    <span className="text-xs text-blk-muted">
                      {r.credits} кр.
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {GRADE_PARTS.map((p) => {
                  const real = r[p];
                  return (
                    <label key={p} className="text-[10px] text-blk-muted">
                      {GRADE_PART_LABEL[p]}
                      {real !== null ? (
                        <span
                          title="Выставлено преподавателем"
                          className="mt-0.5 flex items-center justify-center gap-1 rounded-lg bg-[#17171b] py-1.5 text-sm font-semibold text-blk-text tabular-nums"
                        >
                          {real}
                          <Lock className="size-3 text-blk-muted" />
                        </span>
                      ) : (
                        <input
                          inputMode="numeric"
                          placeholder="если…"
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
                <p className="mt-2 text-xs">
                  {r.exam !== null ? (
                    <span className="text-blk-muted">
                      Итог уже выставлен{l ? `: ${l.letter}` : ""}
                    </span>
                  ) : need === undefined ? (
                    <span className="text-blk-muted">
                      Введите РК1 и РК2 — посчитаем нужный экзамен
                    </span>
                  ) : need === null ? (
                    <span className="text-[#ff8fae]">
                      {goal} уже недостижимо — даже 100 на экзамене не хватит
                    </span>
                  ) : (
                    <span className="text-emerald-300">
                      Для {goal} нужно на экзамене минимум{" "}
                      <span className="font-semibold tabular-nums">{need}</span>
                      {need === 0 ? " — уже гарантировано" : ""}
                    </span>
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="px-1 text-center text-[11px] text-blk-muted">
        Расчёт только на этом экране — в ведомость ничего не сохраняется. Итог =
        30% РК1 + 30% РК2 + 40% экзамен.
      </p>
    </div>
  );
}
