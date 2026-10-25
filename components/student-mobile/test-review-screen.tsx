"use client";

import { CircleCheck, CircleX, Clock, ListChecks, Lock } from "lucide-react";
import { secondaryButtonClass } from "@/components/ui/modal";
import type { PassedTestGroup } from "@/components/student/data";
import { SubjectFilter } from "./my-tests-screen";
import {
  correctText,
  isRight,
  useTestReview,
} from "@/components/student/use-test-review";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

/**
 * Разбор сданного теста по id: балл и ответы студента. Правильные ответы
 * сервер отдаёт только после того, как преподаватель завершил тест (`locked`).
 * Без своего результата — ничего.
 */
export function TestReviewScreen({
  testId,
  groups,
  filter,
  onList,
}: {
  testId: string | null;
  groups: PassedTestGroup[];
  filter: string;
  /** «К списку тестов» и выбор дисциплины: список с этим фильтром */
  onList: (filter: string) => void;
}) {
  const review = useTestReview(testId);
  if (!review) return null;
  const loading = !review.keys;
  // У теста прежней группы дисциплины и преподавателя нет
  const caption = [review.subject, review.teacher].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onList(filter)}
          className={`${secondaryButtonClass} w-full`}
        >
          <ListChecks className="size-4" />К списку тестов
        </button>
        <SubjectFilter groups={groups} value={filter} onChange={onList} />
      </div>
      <section className="rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-[#141417] px-5 py-5">
        {caption && <div className="text-sm text-blk-accent">{caption}</div>}
        <div className="mt-1 text-lg leading-snug font-semibold">
          {review.title}
        </div>
        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <span className="text-5xl font-bold tabular-nums">
              {review.score}
            </span>
            <span className="text-base text-blk-muted"> / 100</span>
          </div>
          <div className="text-right text-sm text-blk-muted">
            верно {review.correct} из {review.total}
            {review.timedOut && (
              <div className="mt-0.5 flex items-center justify-end gap-1 text-amber-300">
                <Clock className="size-3.5" />
                время вышло
              </div>
            )}
          </div>
        </div>
      </section>

      {review.locked && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-blk-border bg-blk-card px-4 py-3 text-sm text-[#c9c9cf]">
          <Lock className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          Правильные ответы откроются, когда преподаватель завершит тест
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {review.questions.map((q, i) => {
          // null — ключей нет (тест не завершён) или разбор ещё загружается
          const ok = isRight(review, q);
          const chosen = review.answers[q.id];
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
                      Правильно: {correctText(review, q)}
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
