"use client";

import { CircleCheck, CircleX, Clock, Lock } from "lucide-react";
import {
  correctText,
  isRight,
  type TestSession,
} from "@/components/student/use-test-session";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

/**
 * Разбор сданного теста: балл и ответы студента. Правильные ответы сервер
 * отдаёт только после того, как преподаватель завершил тест (`reviewLocked`).
 */
export function TestReviewScreen({ session }: { session: TestSession }) {
  const { test, result } = session;
  if (!test || !result) return null;
  const loading = !session.review && !session.reviewLocked;

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-[#141417] px-5 py-5">
        <div className="text-sm text-blk-accent">
          {test.subject} · {test.teacher}
        </div>
        <div className="mt-1 text-lg leading-snug font-semibold">
          {test.title}
        </div>
        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <span className="text-5xl font-bold tabular-nums">
              {result.score}
            </span>
            <span className="text-base text-blk-muted"> / 100</span>
          </div>
          <div className="text-right text-sm text-blk-muted">
            верно {result.correct} из {result.total}
            {result.timedOut && (
              <div className="mt-0.5 flex items-center justify-end gap-1 text-amber-300">
                <Clock className="size-3.5" />
                время вышло
              </div>
            )}
          </div>
        </div>
      </section>

      {session.reviewLocked && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-blk-border bg-blk-card px-4 py-3 text-sm text-[#c9c9cf]">
          <Lock className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          Правильные ответы откроются, когда преподаватель завершит тест
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {test.questions.map((q, i) => {
          // null — ключей нет (тест не завершён) или разбор ещё загружается
          const ok = isRight(session, q);
          const chosen = session.answers[q.id];
          return (
            <li
              key={q.id}
              className={`rounded-2xl border px-4 py-3.5 text-sm ${
                ok === false
                  ? "border-[#ff5c8a]/25 bg-[#ff5c8a]/[0.05]"
                  : "border-blk-border bg-blk-card"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {loading ? (
                  <span className="mt-0.5 size-4 shrink-0 animate-pulse rounded-full bg-[#26262c]" />
                ) : ok === null ? (
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-blk-muted tabular-nums">
                    {i + 1}
                  </span>
                ) : ok ? (
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                ) : (
                  <CircleX className="mt-0.5 size-4 shrink-0 text-[#ff8fae]" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {ok !== null && `${i + 1}. `}
                    {q.text}
                  </div>
                  <div className="mt-1.5 text-blk-muted">
                    Ваш ответ:{" "}
                    {chosen === undefined ? (
                      <span className="text-amber-300">без ответа</span>
                    ) : (
                      <span className="text-blk-text">
                        {LETTERS[chosen]} · {q.options[chosen]}
                      </span>
                    )}
                  </div>
                  {ok === false && (
                    <div className="mt-1 text-emerald-300">
                      Правильно: {correctText(session, q)}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
