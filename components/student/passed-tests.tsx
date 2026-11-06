"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  History,
  Lock,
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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

/**
 * Разбор сданного теста по id (`useTestReview`): шапка с баллом и вопросы
 * одной колонкой, как в мобильном «Разборе теста». `onList` — «К списку
 * тестов». Без своего результата — ничего.
 */
export function TestResults({
  testId,
  onList,
}: {
  testId: string;
  onList: () => void;
}) {
  const r = useTestReview(testId);
  if (!r) return null;
  const loading = !r.keys;
  // У теста прежней группы дисциплины и преподавателя нет
  const caption = [r.subject, r.teacher].filter(Boolean).join(" · ");
  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onList} className={secondaryButtonClass}>
          <ArrowLeft className="size-4" />{tr("student.passed_tests.k_spisku_testov")}
        </button>
      </div>
      <section className="rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#241a1e] to-(--blk-surface-soft) px-6 py-5 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2">
          {caption && (
            <span className="text-sm text-blk-accent">{caption}</span>
          )}
          <TestKindBadge kind={r.kind} />
        </div>
        <h2 className="mt-1 text-xl leading-snug font-semibold">{r.title}</h2>
        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <span className="text-5xl font-bold tabular-nums">{r.score}</span>
            <span className="text-base text-blk-muted"> / 100</span>
          </div>
          <div className="text-right text-sm text-blk-muted">
            {tr("student.passed_tests.verno_iz", { correct: r.correct, total: r.total })}
            {r.timedOut && (
              <div className="mt-0.5 flex items-center justify-end gap-1 text-amber-300">
                <Clock className="size-3.5" />
                {tr("student.passed_tests.vremya_vyshlo")}
              </div>
            )}
          </div>
        </div>
      </section>

      {r.locked && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-blk-border bg-blk-card px-4 py-3 text-sm text-[#c9c9cf]">
          <Lock className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          {tr("student.passed_tests.pravilnye_otvety_otkroyutsya_kogda_prepo")}
        </div>
      )}

      <ol className="flex flex-col gap-2 [overflow-wrap:anywhere]">
        {r.questions.map((q, i) => {
          // null — ключей нет (тест не завершён) или разбор ещё загружается
          const ok = isRight(r, q);
          const chosen = r.answers[q.id];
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
                      {tr("student.passed_tests.pravilno", { correctText: correctText(r, q) })}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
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
      aria-label={valueLabel("Дисциплина")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${selectClass} max-w-full`}
    >
      <option value={ALL_SUBJECTS}>{tr("student.passed_tests.vse_discipliny")}</option>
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
        className="flex w-full items-center gap-4 rounded-2xl border border-blk-border bg-blk-card px-5 py-3.5 text-left transition-colors hover:bg-(--blk-surface)"
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 block text-sm break-words text-[#e4e4e9]">
            {test.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-blk-muted">
            <TestKindBadge kind={test.kind} />
            <span>{test.date}</span>
            <span>
              {tr("student.passed_tests.verno_iz", { correct: test.correct, total: test.total })}
            </span>
            {test.timedOut && (
              <span className="flex items-center gap-1 text-amber-300">
                <Clock className="size-3.5" />
                {tr("student.passed_tests.vremya_vyshlo")}
              </span>
            )}
            {keysPending(test) && (
              <span className="flex items-center gap-1 text-[#c9c9cf]">
                <Lock className="size-3.5" />
                {valueLabel(KEYS_PENDING())}
              </span>
            )}
          </span>
        </span>
        <span className="shrink-0 text-lg font-semibold tabular-nums">
          {test.score}
        </span>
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
  className = "max-w-[900px]",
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
      className={`mx-auto flex w-full flex-col gap-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="passed-tests-title"
          className="flex items-center gap-2 text-lg font-medium"
        >
          <History className="size-5 text-blk-accent" />
          {tr("student.passed_tests.proydennye_testy")}
          <span className="text-sm font-normal text-blk-muted">{count}</span>
        </h2>
        <SubjectSelect
          groups={groups}
          value={shown.filter}
          onChange={onFilter}
        />
      </div>
      {shown.groups.map((g) => (
        <div key={passedTestGroupKey(g)} className="flex flex-col gap-2">
          <h3 className="px-1 text-sm font-medium tracking-wide text-blk-muted uppercase">
            {passedTestGroupLabel(g)}
          </h3>
          <ul className="flex flex-col gap-2">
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
  const exists = groups.some((g) => g.tests.some((t) => t.testId === testId));

  useEffect(() => {
    ref.current?.scrollIntoView({ block: "start" });
  }, [testId]);

  return (
    <div ref={ref}>
      {exists ? (
        <TestResults testId={testId} onList={() => onList(filter)} />
      ) : (
        <p className="mx-auto max-w-[900px] rounded-2xl border border-blk-border bg-blk-card p-6 text-sm text-blk-muted">
          {tr("student.passed_tests.razbor_etogo_testa_nedostupen")}
        </p>
      )}
    </div>
  );
}
