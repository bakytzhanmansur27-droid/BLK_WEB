"use client";

import { PartyPopper, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useId, useState, type CSSProperties } from "react";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import type { PracticeResult } from "@/lib/exams/client";
import type { PoolQuestion, PracticeMode } from "@/lib/exams/readiness";
import { tr } from "@/lib/i18n";

export const clock = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Порог цвета и вердикта: ≥ 80 — отлично, 50–79 — хорошо, ниже — повторить. */
export function resultTone(score: number) {
  return score >= 80 ? "great" : score >= 50 ? "good" : "low";
}

/** Цвета дуги — только существующие токены (семантика от акцента не зависит). */
const RING: Record<ReturnType<typeof resultTone>, [string, string]> = {
  great: ["var(--g-online)", "var(--g-online)"],
  good: ["var(--color-amber-300)", "var(--g-neon)"],
  low: ["var(--g-danger)", "#ff5c8a"],
};

const TEXT: Record<ReturnType<typeof resultTone>, string> = {
  great: "var(--g-online)",
  good: "var(--color-amber-300)",
  low: "var(--g-danger)",
};

const R = 70;
const STROKE = 12;
const C = 2 * Math.PI * R;

/** Кольцо с процентом: дуга дорисовывается один раз (без анимации — сразу). */
function ScoreRing({ score }: { score: number }) {
  const id = useId();
  const tone = resultTone(score);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const size = (R + STROKE) * 2;
  return (
    <div
      role="img"
      aria-label={tr("common.exams.result_aria", { score })}
      className="relative grid size-[164px] place-items-center"
    >
      <svg
        aria-hidden
        viewBox={`0 0 ${size} ${size}`}
        className="absolute inset-0 size-full -rotate-90"
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: RING[tone][0] }} />
            <stop offset="100%" style={{ stopColor: RING[tone][1] }} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={R}
          fill="none"
          strokeWidth={STROKE}
          style={{ stroke: "var(--blk-track)" }}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={R}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          stroke={`url(#${id})`}
          strokeDasharray={C}
          strokeDashoffset={
            drawn ? C * (1 - Math.min(100, Math.max(0, score)) / 100) : C
          }
          className="g-ring-arc"
          style={{
            filter: `drop-shadow(0 0 6px color-mix(in srgb, ${TEXT[tone]} 45%, transparent))`,
          }}
        />
      </svg>
      <span className="text-[40px] leading-none font-semibold tabular-nums">
        {score}%
      </span>
    </div>
  );
}

/**
 * Итог попытки: кольцо, вердикт, «Верно N из M», время (режим «Экзамен»),
 * ошибки с ответом студента (он хранится в результате) и правильным, панель
 * действий внизу.
 */
export function PracticeResultView({
  mode,
  result,
  questions,
  elapsedSec,
  onDone,
  onBlink,
  onRetryMistakes,
  onRetry,
}: {
  mode: PracticeMode;
  result: PracticeResult;
  questions: PoolQuestion[];
  /** Режим «Экзамен»: сколько заняло, секунды */
  elapsedSec: number | null;
  onDone: () => void;
  /** «Разобрать с Blink» — нет, если Blink недоступен */
  onBlink?: () => void;
  onRetryMistakes: (ids: string[]) => void;
  onRetry: () => void;
}) {
  const tone = resultTone(result.score);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const wrong = result.results
    .filter((r) => !r.ok && byId.has(r.q))
    .map((r) => ({ r, q: byId.get(r.q)! }));
  const names = (q: PoolQuestion, idx: number[]) =>
    idx
      .map((i) => q.options[i])
      .filter((x) => x !== undefined)
      .join(", ");

  return (
    <>
      <div className="flex flex-col gap-6 px-5 pt-6 pb-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <ScoreRing score={result.score} />
          <div className="flex flex-col items-center gap-1">
            <p className="text-xl font-semibold" style={{ color: TEXT[tone] }}>
              {tr(`common.exams.verdict_${tone}`)}
            </p>
            <p className="text-[15px] text-[#d6d7de]">
              {tr("common.exams.result_line", {
                correct: result.correct,
                total: result.total,
              })}
            </p>
            {mode === "exam" && elapsedSec !== null && (
              <p className="text-sm text-[#c9c9cf] tabular-nums">
                {tr("common.exams.result_time", { time: clock(elapsedSec) })}
              </p>
            )}
          </div>
        </div>

        {wrong.length > 0 ? (
          <section
            className="flex flex-col gap-2.5"
            aria-labelledby="practice-wrong"
          >
            <h3 id="practice-wrong" className="g-label tabular-nums">
              {tr("common.exams.result_wrong")} · {wrong.length}
            </h3>
            <ol className="flex flex-col gap-2.5">
              {wrong.map(({ r, q }, i) => {
                const given = names(q, r.a);
                const right = names(
                  q,
                  r.correct.length ? r.correct : q.correct,
                );
                return (
                  <li
                    key={q.id}
                    style={{ "--i": i } as CSSProperties}
                    className="g-surface g-rise flex gap-3 rounded-[var(--g-radius-tile)] p-4"
                  >
                    <span aria-hidden className="g-option-badge tabular-nums">
                      {i + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-[15px] leading-snug [overflow-wrap:anywhere]">
                      <p className="font-medium">{q.text}</p>
                      {given && (
                        <p style={{ color: "var(--g-danger)" }}>
                          {tr("common.exams.your_answer", { answer: given })}
                        </p>
                      )}
                      <p style={{ color: "var(--g-online)" }}>
                        {tr("common.exams.correct_answer", { answer: right })}
                      </p>
                      {r.explanation && (
                        <p data-explanation className="text-sm text-[#c9c9cf]">
                          {r.explanation}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : (
          <div className="g-surface g-rise flex items-center gap-3 rounded-[var(--g-radius-tile)] p-4">
            <PartyPopper
              aria-hidden
              className="size-6 shrink-0"
              style={{ color: "var(--g-online)" }}
            />
            <div className="flex flex-col gap-0.5">
              <p className="font-semibold">
                {tr("common.exams.no_mistakes_title")}
              </p>
              <p className="text-sm text-[#d6d7de]">
                {tr("common.exams.no_mistakes_text")}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="g-dock flex flex-col gap-2">
        {wrong.length > 0 ? (
          <>
            {onBlink && (
              <button
                type="button"
                onClick={onBlink}
                className={`${primaryButtonClass} min-h-12 w-full justify-center`}
              >
                <Sparkles aria-hidden className="size-4" />
                {tr("common.exams.review_blink")}
              </button>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onRetryMistakes(wrong.map((w) => w.q.id))}
                className={`${onBlink ? secondaryButtonClass : primaryButtonClass} min-h-12 min-w-0 flex-1 justify-center px-3 text-center`}
              >
                <RotateCcw aria-hidden className="size-4 shrink-0" />
                {tr("common.exams.retry_mistakes")}
              </button>
              <button
                type="button"
                onClick={onDone}
                className={`${secondaryButtonClass} min-h-12 shrink-0 justify-center px-5`}
              >
                {tr("common.exams.done")}
              </button>
            </div>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onDone}
              className={`${secondaryButtonClass} min-h-12 justify-center`}
            >
              {tr("common.exams.done")}
            </button>
            <button
              type="button"
              onClick={onRetry}
              className={`${primaryButtonClass} min-h-12 justify-center`}
            >
              <RotateCcw aria-hidden className="size-4" />
              {tr("common.exams.retry")}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
