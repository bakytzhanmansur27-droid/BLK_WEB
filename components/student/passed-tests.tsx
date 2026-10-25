"use client";

import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  History,
  Lock,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { secondaryButtonClass, selectClass } from "@/components/ui/modal";
import {
  ALL_SUBJECTS,
  filterPassedTests,
  KEYS_PENDING,
  keysPending,
  passedTestGroupKey,
  passedTestGroupLabel,
  type PassedTest,
  type PassedTestGroup,
} from "./data";
import { correctText, isRight, useTestReview } from "./use-test-review";

/** Разбор сданного теста по id (`useTestReview`); без своего результата — ничего. */
export function TestResults({ testId }: { testId: string }) {
  const r = useTestReview(testId);
  if (!r) return null;
  return (
    <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section className="self-start rounded-2xl border border-blk-border bg-blk-card p-6 text-center">
        <div className="text-sm text-blk-muted">Ваш результат</div>
        <div className="mt-2 text-6xl font-bold tracking-tight tabular-nums">
          {r.score}
        </div>
        <div className="text-sm text-blk-muted">из 100 баллов</div>
        <div className="mt-4 text-sm">
          Верно {r.correct} из {r.total}
        </div>
        {r.timedOut && (
          <div className="mt-4 flex items-center justify-center gap-1.5 rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-300">
            <TriangleAlert className="size-3.5" />
            Завершен по истечении времени
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-blk-border bg-blk-card">
        <h2 className="border-b border-blk-border px-6 py-4 text-lg font-medium">
          Разбор ответов
        </h2>
        {r.locked && (
          <p className="px-6 pt-4 text-sm text-blk-muted">
            Правильные ответы откроются, когда преподаватель завершит тест
          </p>
        )}
        <ol className="flex flex-col gap-3 p-4">
          {r.questions.map((q, i) => {
            const chosen = r.answers[q.id];
            // null — разбор ещё загружается
            const ok = isRight(r, q);
            return (
              <li
                key={q.id}
                className="rounded-xl border border-blk-border bg-[#17171b] p-4"
              >
                <div className="flex items-start gap-2">
                  {ok === null ? (
                    <span className="mt-0.5 size-4 shrink-0" />
                  ) : ok ? (
                    <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                  ) : (
                    <CircleX className="mt-0.5 size-4 shrink-0 text-[#ff8fae]" />
                  )}
                  <span className="text-sm font-medium">
                    {i + 1}. {q.text}
                  </span>
                </div>
                <div className="mt-2 pl-6 text-xs">
                  <div className="text-blk-muted">
                    Ваш ответ:{" "}
                    <span
                      className={
                        ok === null
                          ? "text-[#e4e4e9]"
                          : ok
                            ? "text-emerald-300"
                            : "text-[#ff8fae]"
                      }
                    >
                      {chosen === undefined ? "нет ответа" : q.options[chosen]}
                    </span>
                  </div>
                  {ok === false && (
                    <div className="mt-0.5 text-blk-muted">
                      Правильно:{" "}
                      <span className="text-emerald-300">
                        {correctText(r, q)}
                      </span>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

/** Выбор дисциплины: «Все дисциплины», дисциплины списка, прежняя группа. */
function SubjectSelect({
  groups,
  value,
  onChange,
}: {
  groups: PassedTestGroup[];
  value: string;
  onChange: (filter: string) => void;
}) {
  return (
    <select
      aria-label="Дисциплина"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${selectClass} max-w-full`}
    >
      <option value={ALL_SUBJECTS}>Все дисциплины</option>
      {groups.map((g) => (
        <option key={passedTestGroupKey(g)} value={passedTestGroupKey(g)}>
          {passedTestGroupLabel(g)}
        </option>
      ))}
    </select>
  );
}

function PassedTestRow({
  test,
  onOpen,
}: {
  test: PassedTest;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition-colors hover:bg-[#17171b]"
      >
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-sm font-medium break-words">
            {test.title}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-blk-muted">
            <span>сдан {test.date}</span>
            {test.timedOut && (
              <span className="text-amber-300">время вышло</span>
            )}
            {keysPending(test) && (
              <span className="flex items-center gap-1 text-[#c9c9cf]">
                <Lock className="size-3" />
                {KEYS_PENDING}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <span className="text-lg font-semibold tabular-nums">
            {test.score}
          </span>
          <span className="text-xs text-blk-muted"> / 100</span>
        </div>
        <ChevronRight className="size-4 shrink-0 text-blk-muted" />
      </button>
    </li>
  );
}

/**
 * «Пройденные тесты»: все сданные тесты студента по дисциплинам с фильтром.
 * `scrollOnMount` — вернулись из разбора: прокрутить к списку; `className` —
 * ширина по блоку над списком (карточка теста, результат).
 */
export function PassedTests({
  groups,
  filter,
  onFilter,
  onOpen,
  scrollOnMount,
  className = "max-w-3xl",
}: {
  groups: PassedTestGroup[];
  filter: string;
  onFilter: (filter: string) => void;
  onOpen: (testId: string) => void;
  scrollOnMount: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const shown = filterPassedTests(groups, filter);
  const count = groups.reduce((n, g) => n + g.tests.length, 0);

  useEffect(() => {
    if (scrollOnMount) ref.current?.scrollIntoView({ block: "start" });
  }, [scrollOnMount]);

  return (
    <section
      ref={ref}
      aria-labelledby="passed-tests-title"
      className={`mx-auto w-full rounded-2xl border border-blk-border bg-blk-card ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <h2
          id="passed-tests-title"
          className="flex items-center gap-2 text-lg font-medium"
        >
          <History className="size-5 text-blk-accent" />
          Пройденные тесты
          <span className="text-sm font-normal text-blk-muted">{count}</span>
        </h2>
        <SubjectSelect
          groups={groups}
          value={shown.filter}
          onChange={onFilter}
        />
      </div>
      <div className="flex flex-col gap-4 p-3">
        {shown.groups.map((g) => (
          <div key={passedTestGroupKey(g)}>
            <h3 className="px-3 pt-1 pb-1 text-xs font-medium tracking-wide text-blk-muted uppercase">
              {passedTestGroupLabel(g)}
            </h3>
            <ul className="flex flex-col">
              {g.tests.map((t) => (
                <PassedTestRow
                  key={t.testId}
                  test={t}
                  onOpen={() => onOpen(t.testId)}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Разбор теста из «Пройденных тестов»: «К списку тестов» и выбор дисциплины
 * (ведёт к списку с этим фильтром) — `onList(filter)`.
 */
export function PassedTestReview({
  testId,
  groups,
  filter,
  onList,
}: {
  testId: string;
  groups: PassedTestGroup[];
  filter: string;
  onList: (filter: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const test = groups.flatMap((g) => g.tests).find((t) => t.testId === testId);
  const caption = test
    ? [test.subject, test.teacher, `сдан ${test.date}`]
        .filter(Boolean)
        .join(" · ")
    : "";

  useEffect(() => {
    ref.current?.scrollIntoView({ block: "start" });
  }, [testId]);

  return (
    <div ref={ref} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onList(filter)}
          className={secondaryButtonClass}
        >
          <ArrowLeft className="size-4" />К списку тестов
        </button>
        <SubjectSelect
          groups={groups}
          value={filterPassedTests(groups, filter).filter}
          onChange={onList}
        />
      </div>
      {test ? (
        <>
          <div>
            <div className="text-xs text-blk-muted">{caption}</div>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">
              {test.title}
            </h2>
          </div>
          <TestResults testId={testId} />
        </>
      ) : (
        <p className="rounded-2xl border border-blk-border bg-blk-card p-6 text-sm text-blk-muted">
          Разбор этого теста недоступен.
        </p>
      )}
    </div>
  );
}
