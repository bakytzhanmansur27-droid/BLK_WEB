"use client";

import { Aurora } from "@/components/glass/glass";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flag,
  LoaderCircle,
  Timer,
} from "lucide-react";
import { useState } from "react";

import {
  formatTimer,
  type TestSession,
} from "@/components/student/use-test-session";
import { tr } from "@/lib/i18n";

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

  // Сдан — разбор открывается отдельным экраном (test-review-screen.tsx)
  if (session.status === "finished") return null;

  // До ответа start_test вопросы не показываем: порядок у студента свой
  // (перестановка приходит с сервера), иначе на медленной сети вопросы
  // перемешивались бы под пальцем
  if (session.status !== "running")
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-blk-bg">
        <Aurora />
        <div className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("student.mobile_test.svernut_test")}
            className="rounded-full bg-blk-card p-2.5"
          >
            <ChevronDown className="size-5" />
          </button>
        </div>
        <div
          role="status"
          className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
        >
          <LoaderCircle className="size-6 animate-spin text-blk-accent motion-reduce:animate-none" />
          <div className="text-base font-medium">{tr("student.mobile_test.nachinaem_test")}</div>
          <div className="text-sm text-blk-muted">{test.title}</div>
        </div>
      </div>
    );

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
      <Aurora />
      <div className="flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label={tr("student.mobile_test.svernut_test")}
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
              ? "animate-pulse bg-[#ff5c6c]/15 text-[#ff8a94]"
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
            aria-label={tr("student.mobile_test.vopros", { value: i + 1 })}
            onClick={() => session.goTo(i)}
            className={`h-1.5 flex-1 rounded-full ${
              i === current
                ? "bg-blk-accent"
                : answers[x.id] !== undefined
                  ? "bg-blk-accent/45"
                  : "bg-(--blk-track)"
            }`}
          />
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-5 pt-7">
        <h2 className="text-xl leading-snug font-semibold [overflow-wrap:anywhere]">{q.text}</h2>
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
                className={`flex items-center gap-3.5 rounded-2xl border px-4 py-4 text-left text-base [overflow-wrap:anywhere] transition-colors active:scale-[0.99] ${
                  selected
                    ? "border-blk-accent/60 bg-blk-accent/10"
                    : "border-blk-border bg-blk-card"
                }`}
              >
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-xl text-sm font-semibold ${
                    selected
                      ? "bg-blk-accent text-(--blk-on-accent)"
                      : "bg-(--blk-surface-2) text-blk-muted"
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
            {tr("student.mobile_test.bez_otveta_zavershit_test", { value: total - answered })}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-xl border border-blk-border py-3 text-[#c9c9cf]"
              >
                {tr("student.testing_tab.vernutsya")}
              </button>
              <button
                type="button"
                onClick={session.finish}
                className="rounded-xl bg-blk-accent py-3 font-semibold text-(--blk-on-accent)"
              >
                {tr("student.testing_tab.zavershit")}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button
              type="button"
              aria-label={tr("student.mobile_test.predyduschiy_vopros")}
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
                className="flex items-center justify-center gap-2 rounded-2xl bg-blk-accent py-4 text-sm font-semibold text-(--blk-on-accent)"
              >
                <Flag className="size-4" />
                {tr("student.testing_tab.zavershit_test")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => session.goTo(current + 1)}
                className="flex items-center justify-center gap-2 rounded-2xl bg-blk-card py-4 text-sm font-medium"
              >
                {tr("student.testing_tab.dalee")}
                <ChevronRight className="size-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
