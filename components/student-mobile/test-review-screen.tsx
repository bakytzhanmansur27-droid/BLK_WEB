"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import { CircleCheck, CircleX, Clock, Lock } from "lucide-react";
import { secondaryButtonClass } from "@/components/ui/modal";
import {
  correctText,
  isRight,
  useTestReview,
} from "@/components/student/use-test-review";
import { tr } from "@/lib/i18n";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

/**
 * Разбор сданного теста по id: балл и ответы студента. Правильные ответы
 * сервер отдаёт только после того, как преподаватель завершил тест (`locked`).
 * Без своего результата — ничего.
 */
export function TestReviewScreen({
  testId,
  filter,
  onList,
}: {
  testId: string | null;
  filter: string;
  /** «Все мои тесты»: список с этим фильтром */
  onList: (filter: string) => void;
}) {
  const review = useTestReview(testId);
  if (!review) return null;
  const loading = !review.keys;
  // У теста прежней группы дисциплины и преподавателя нет
  const caption = [review.subject, review.teacher].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-(--blk-surface-soft) px-5 py-5 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2">
          {caption && (
            <span className="text-sm text-blk-accent">{caption}</span>
          )}
          <TestKindBadge kind={review.kind} className="text-sm" />
        </div>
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
            {tr("student.passed_tests.verno_iz", { correct: review.correct, total: review.total })}
            {review.timedOut && (
              <div className="mt-0.5 flex items-center justify-end gap-1 text-amber-300">
                <Clock className="size-3.5" />
                {tr("student.passed_tests.vremya_vyshlo")}
              </div>
            )}
          </div>
        </div>
      </section>

      {review.locked && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-blk-border bg-blk-card px-4 py-3 text-sm text-[#c9c9cf]">
          <Lock className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          {tr("student.passed_tests.pravilnye_otvety_otkroyutsya_kogda_prepo")}
        </div>
      )}

      <ul className="flex flex-col gap-2 [overflow-wrap:anywhere]">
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
                  <span className="mt-0.5 size-4 shrink-0 animate-pulse rounded-full bg-(--blk-track)" />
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
                    {tr("student.passed_tests.vash_otvet")}{" "}
                    {chosen === undefined ? (
                      <span className="text-amber-300">{tr("student.passed_tests.bez_otveta")}</span>
                    ) : (
                      <span className="text-blk-text">
                        {LETTERS[chosen]} · {q.options[chosen]}
                      </span>
                    )}
                  </div>
                  {ok === false && (
                    <div className="mt-1 text-emerald-300">
                      {tr("student.passed_tests.pravilno", { correctText: correctText(review, q) })}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => onList(filter)}
        className={`${secondaryButtonClass} w-full`}
      >
        {tr("student.test_review_screen.vse_moi_testy")}
      </button>
    </div>
  );
}
