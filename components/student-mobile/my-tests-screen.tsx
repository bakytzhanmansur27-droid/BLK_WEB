"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import { ChevronRight, Clock, ListChecks, Lock } from "lucide-react";
import { selectClass } from "@/components/ui/modal";
import {
  ALL_SUBJECTS,
  filterPassedTests,
  KEYS_PENDING,
  keysPending,
  passedTestGroupKey,
  passedTestGroupLabel,
  type PassedTestGroup,
} from "@/components/student/data";

/** Выбор дисциплины: «Все дисциплины», дисциплины списка, прежняя группа. */
export function SubjectFilter({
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
      value={filterPassedTests(groups, value).filter}
      onChange={(e) => onChange(e.target.value)}
      className={`${selectClass} w-full text-sm`}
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

/**
 * «Мои тесты»: все сданные тесты по дисциплинам, свежие сверху, с фильтром;
 * нажатие — разбор. Пока идёт тест (`running`), списка и разборов нет.
 */
export function MyTestsScreen({
  groups,
  filter,
  running,
  onFilter,
  onOpen,
}: {
  groups: PassedTestGroup[];
  filter: string;
  running: boolean;
  onFilter: (filter: string) => void;
  onOpen: (testId: string) => void;
}) {
  if (running)
    return (
      <p className="flex items-start gap-2.5 rounded-2xl bg-blk-card px-4 py-3 text-sm text-[#c9c9cf]">
        <Lock className="mt-0.5 size-4 shrink-0 text-blk-accent" />
        Идёт тест. Сданные тесты и разборы откроются после завершения.
      </p>
    );
  if (groups.length === 0)
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-blk-card px-4 py-8 text-center text-sm text-blk-muted">
        <ListChecks className="size-6 text-blk-accent" />
        Сданных тестов пока нет
      </div>
    );
  const shown = filterPassedTests(groups, filter);

  return (
    <div className="flex flex-col gap-4">
      <SubjectFilter groups={groups} value={filter} onChange={onFilter} />
      {shown.groups.map((g) => (
        <section key={passedTestGroupKey(g)} className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-medium tracking-wide text-blk-muted uppercase">
            {passedTestGroupLabel(g)}
          </h2>
          <ul className="flex flex-col gap-2">
            {g.tests.map((t) => (
              <li key={t.testId}>
                <button
                  type="button"
                  onClick={() => onOpen(t.testId)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left active:bg-[#17171b]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-sm break-words text-[#e4e4e9]">
                      {t.title}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-blk-muted">
                      <TestKindBadge kind={t.kind} className="text-sm" />
                      <span>{t.date}</span>
                      <span>
                        верно {t.correct} из {t.total}
                      </span>
                      {t.timedOut && (
                        <span className="flex items-center gap-1 text-amber-300">
                          <Clock className="size-3.5" />
                          время вышло
                        </span>
                      )}
                    </span>
                    {keysPending(t) && (
                      <span className="mt-0.5 flex items-center gap-1 text-sm text-[#c9c9cf]">
                        <Lock className="size-3.5" />
                        {KEYS_PENDING}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-lg font-semibold tabular-nums">
                    {t.score}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-blk-muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
