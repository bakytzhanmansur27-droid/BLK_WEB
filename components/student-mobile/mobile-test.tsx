"use client";

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Flag,
  Timer,
} from "lucide-react";
import { useState } from "react";

import {
  correctText,
  formatTimer,
  isRight,
  type TestSession,
} from "@/components/student/use-test-session";

const LETTERS = ["A", "B", "C", "D"];

/** Полноэкранное прохождение теста; «свернуть» не останавливает таймер. */
export function MobileTest({
  session,
  onClose,
}: {
  session: TestSession;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const test = session.test;
  if (!test) return null;
  const total = test.questions.length;

  if (session.status === "finished" && session.result) {
    const r = session.result;
    return (
      <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-blk-bg px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mt-6 text-center">
          <div className="text-sm text-blk-muted">{test.subject}</div>
          <div className="mt-2 text-7xl font-bold tabular-nums">{r.score}</div>
          <div className="text-sm text-blk-muted">
            из 100 · верно {r.correct} из {r.total}
          </div>
        </div>
        {session.reviewLocked && (
          <p className="mt-6 text-center text-sm text-blk-muted">
            Правильные ответы откроются, когда преподаватель завершит тест
          </p>
        )}
        <ul className="mt-8 flex flex-col gap-2">
          {test.questions.map((q, i) => {
            // null — разбор ещё загружается
            const ok = isRight(session, q);
            return (
              <li
                key={q.id}
                className="flex items-start gap-2.5 rounded-2xl bg-blk-card px-4 py-3 text-sm"
              >
                {ok === null ? (
                  <span className="mt-0.5 size-4 shrink-0" />
                ) : ok ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                ) : (
                  <CircleX className="mt-0.5 size-4 shrink-0 text-[#ff8fae]" />
                )}
                <div>
                  <div>
                    {i + 1}. {q.text}
                  </div>
                  {ok === false && (
                    <div className="mt-1 text-sm text-emerald-300">
                      {correctText(session, q)}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 rounded-2xl bg-blk-accent py-4 text-sm font-semibold text-[#1a1014]"
        >
          Готово
        </button>
      </div>
    );
  }

  const { current, answers, remainingSec } = session;
  const q = test.questions[current];
  const answered = Object.keys(answers).length;
  const critical = remainingSec <= 60;
  const isLast = current === total - 1;

  function requestFinish() {
    if (answered < total) setConfirming(true);
    else session.finish();
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-blk-bg">
      <div className="flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Свернуть тест"
          className="rounded-full bg-blk-card p-2.5"
        >
          <ChevronDown className="size-5" />
        </button>
        <div className="text-center">
          <div className="text-sm text-blk-muted">{test.subject}</div>
          <div className="text-sm font-medium">
            {current + 1} / {total}
          </div>
        </div>
        <span
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold tabular-nums ${
            critical
              ? "animate-pulse bg-[#ff5c8a]/15 text-[#ff8fae]"
              : "bg-blk-accent/10 text-blk-accent"
          }`}
        >
          <Timer className="size-4" />
          {formatTimer(remainingSec)}
        </span>
      </div>

      <div className="flex gap-1 px-4">
        {test.questions.map((x, i) => (
          <button
            key={x.id}
            type="button"
            aria-label={`Вопрос ${i + 1}`}
            onClick={() => session.goTo(i)}
            className={`h-1.5 flex-1 rounded-full ${
              i === current
                ? "bg-blk-accent"
                : answers[x.id] !== undefined
                  ? "bg-blk-accent/45"
                  : "bg-[#26262c]"
            }`}
          />
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-5 pt-7">
        <h2 className="text-xl leading-snug font-semibold">{q.text}</h2>
        <div role="radiogroup" className="mt-6 flex flex-col gap-3">
          {q.options.map((opt, i) => {
            const selected = answers[q.id] === i;
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => session.answer(q.id, i)}
                className={`flex items-center gap-3.5 rounded-2xl border px-4 py-4 text-left text-base transition-colors active:scale-[0.99] ${
                  selected
                    ? "border-blk-accent/60 bg-blk-accent/10"
                    : "border-blk-border bg-blk-card"
                }`}
              >
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-xl text-sm font-semibold ${
                    selected
                      ? "bg-blk-accent text-[#1a1014]"
                      : "bg-[#1f1f24] text-blk-muted"
                  }`}
                >
                  {LETTERS[i]}
                </span>
                {opt}
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {confirming ? (
          <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-200">
            Без ответа: {total - answered}. Завершить тест?
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-xl border border-blk-border py-3 text-[#c9c9cf]"
              >
                Вернуться
              </button>
              <button
                type="button"
                onClick={session.finish}
                className="rounded-xl bg-blk-accent py-3 font-semibold text-[#1a1014]"
              >
                Завершить
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button
              type="button"
              aria-label="Предыдущий вопрос"
              onClick={() => session.goTo(current - 1)}
              disabled={current === 0}
              className="rounded-2xl border border-blk-border px-5 py-4 disabled:opacity-40"
            >
              <ChevronLeft className="size-5" />
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={requestFinish}
                className="flex items-center justify-center gap-2 rounded-2xl bg-blk-accent py-4 text-sm font-semibold text-[#1a1014]"
              >
                <Flag className="size-4" />
                Завершить тест
              </button>
            ) : (
              <button
                type="button"
                onClick={() => session.goTo(current + 1)}
                className="flex items-center justify-center gap-2 rounded-2xl bg-blk-card py-4 text-sm font-medium"
              >
                Далее
                <ChevronRight className="size-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
