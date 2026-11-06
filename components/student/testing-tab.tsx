"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  ListChecks,
  Play,
  Timer,
} from "lucide-react";
import { useState } from "react";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useDatabase } from "@/lib/data/provider";
import {
  ALL_SUBJECTS,
  studentTestResults,
  useStudentId,
  type ActiveTest,
} from "./data";
import { PassedTestReview, PassedTests, TestResults } from "./passed-tests";
import { formatTimer, type TestSession } from "./use-test-session";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

function Intro({
  test,
  resuming,
  onStart,
}: {
  test: ActiveTest;
  resuming: boolean;
  onStart: () => void;
}) {
  return (
    <section className="mx-auto w-full max-w-2xl rounded-2xl border border-blk-border bg-blk-card p-7 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
        <ListChecks className="size-7" />
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-blk-muted">
        {test.subject} · {test.teacher}
        <TestKindBadge kind={test.kind} />
      </div>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">
        {test.title}
      </h2>
      <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl border border-blk-border bg-(--blk-surface) p-3">
          <div className="text-xs text-blk-muted">{tr("student.testing_tab.voprosov")}</div>
          <div className="text-lg font-semibold">{test.questions.length}</div>
        </div>
        <div className="rounded-xl border border-blk-border bg-(--blk-surface) p-3">
          <div className="text-xs text-blk-muted">{tr("student.testing_tab.vremya")}</div>
          <div className="text-lg font-semibold">{tr("student.testing_tab.min", { minutes: test.minutes })}</div>
        </div>
      </div>
      <ul className="mx-auto mt-5 max-w-md list-disc space-y-1 pl-5 text-left text-sm text-[#c9c9cf] marker:text-blk-accent">
        <li>{tr("student.testing_tab.odin_pravilnyy_otvet_v_kazhdom")}</li>
        <li>{tr("student.testing_tab.mezhdu_voprosami_mozhno_svobodno_perehod")}</li>
        <li>{tr("student.testing_tab.po_istechenii_vremeni_test_zavershitsya")}</li>
      </ul>
      <button
        type="button"
        onClick={onStart}
        disabled={resuming}
        className={`${primaryButtonClass} mx-auto mt-6`}
      >
        <Play className="size-4" />
        {tr("student.testing_tab.nachat_test")}
      </button>
    </section>
  );
}

function NoTest() {
  return (
    <section className="mx-auto w-full max-w-2xl rounded-2xl border border-blk-border bg-blk-card p-7 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
        <ListChecks className="size-7" />
      </div>
      <h2 className="mt-4 text-xl font-semibold tracking-tight">
        {tr("student.testing_tab.aktivnyh_testov_net")}
      </h2>
      <p className="mt-2 text-sm text-blk-muted">
        {tr("student.testing_tab.kogda_prepodavatel_zapustit_testovuyu_se")}
      </p>
    </section>
  );
}

/** Открыть разбор теста (уведомление); testId = null или нет результата — список. */
export type TestingOpen = { testId: string | null; at: number };

export function TestingTab({
  session,
  open,
}: {
  session: TestSession;
  open: TestingOpen | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const db = useDatabase();
  const studentId = useStudentId();
  const passed = studentTestResults(db, studentId);
  /** Открытый разбор из «Пройденных тестов» */
  const [opened, setOpened] = useState<string | null>(null);
  const [filter, setFilter] = useState(ALL_SUBJECTS);
  /** Вернулись из разбора — список прокручивается к себе */
  const [returned, setReturned] = useState(false);
  /** Тест сдан в этой сессии: его результат вместо списка, пока не нажали «К списку тестов» */
  const [justSubmitted, setJustSubmitted] = useState(false);
  // Уведомление: свой разбор по testId, нет результата — список «Пройденные тесты»
  const [openedAt, setOpenedAt] = useState(0);
  if (open && open.at !== openedAt) {
    setOpenedAt(open.at);
    const mine = passed.some((g) =>
      g.tests.some((t) => t.testId === open.testId),
    );
    setOpened(mine ? open.testId : null);
    setReturned(!mine);
  }

  // Идёт тест — только он: ни списка, ни разборов прошлых тестов
  const running = !!session.test && session.status === "running";
  // Тест начался (или продолжился после перезагрузки) — после сдачи вкладка
  // показывает его результат, а не открытый раньше разбор
  if (running && (opened || returned)) {
    setOpened(null);
    setReturned(false);
  }
  if (running && !justSubmitted) setJustSubmitted(true);
  if (!running) {
    if (opened)
      return (
        <PassedTestReview
          testId={opened}
          groups={passed}
          filter={filter}
          onList={(f) => {
            setFilter(f);
            setOpened(null);
            setReturned(true);
          }}
        />
      );
    // Ширина списка — по блоку над ним: карточка теста, результат или ничего
    const list = (className?: string) =>
      passed.length > 0 && (
        <PassedTests
          groups={passed}
          filter={filter}
          onFilter={setFilter}
          onOpen={(id) => {
            setOpened(id);
            setReturned(false);
          }}
          scrollOnMount={returned}
          className={className}
        />
      );
    // Активных нет: сданные — вместо «Активных тестов нет»
    if (!session.test) return list() || <NoTest />;
    return (
      <div className="flex flex-col gap-6">
        {session.status === "idle" ? (
          <>
            <Intro
              test={session.test}
              resuming={session.resuming}
              onStart={session.start}
            />
            {list("max-w-[900px]")}
          </>
        ) : justSubmitted ? (
          <TestResults
            testId={session.test.id}
            onList={() => {
              setJustSubmitted(false);
              setReturned(true);
            }}
          />
        ) : (
          list("max-w-[900px]")
        )}
      </div>
    );
  }
  const test = session.test!;

  const { current, answers, remainingSec } = session;
  const q = test.questions[current];
  const total = test.questions.length;
  const answered = Object.keys(answers).length;
  const unanswered = total - answered;
  const critical = remainingSec <= 60;

  function requestFinish() {
    if (unanswered > 0) setConfirming(true);
    else session.finish();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      {/* Question */}
      <section className="rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex items-center justify-between border-b border-blk-border px-6 py-4 text-sm">
          <span className="text-blk-muted">
            {tr("student.testing_tab.vopros")}{" "}
            <span className="font-medium text-blk-text">{current + 1}</span>{" "}{tr("student.testing_tab.iz", { total })}
          </span>
          <span className="text-xs text-blk-muted">{test.subject}</span>
        </div>
        <div className="h-1 bg-(--blk-track)">
          <div
            className="h-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-300"
            style={{ width: `${((current + 1) / total) * 100}%` }}
          />
        </div>

        <div className="px-6 py-6">
          <h2 className="text-xl leading-snug font-medium [overflow-wrap:anywhere]">{q.text}</h2>
          <div
            role="radiogroup"
            aria-label={tr("student.testing_tab.varianty_otveta_na_vopros", { value: current + 1 })}
            className="mt-5 flex flex-col gap-2.5"
          >
            {q.options.map((opt, i) => {
              const selected = answers[q.id] === i;
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => session.answer(q.id, i)}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left text-sm [overflow-wrap:anywhere] transition-colors ${
                    selected
                      ? "border-blk-accent/60 bg-blk-accent/10 text-blk-text"
                      : "border-blk-border bg-(--blk-surface) text-[#e4e4e9] hover:border-[#3a3a42]"
                  }`}
                >
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
                      selected
                        ? "bg-blk-accent text-[#1a1014]"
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

        <div className="flex justify-between gap-3 border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={() => session.goTo(current - 1)}
            disabled={current === 0}
            className={`${secondaryButtonClass} disabled:pointer-events-none disabled:opacity-40`}
          >
            <ChevronLeft className="size-4" />
            {tr("student.testing_tab.nazad")}
          </button>
          {current < total - 1 ? (
            <button
              type="button"
              onClick={() => session.goTo(current + 1)}
              className={secondaryButtonClass}
            >
              {tr("student.testing_tab.dalee")}
              <ChevronRight className="size-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={requestFinish}
              disabled={session.submitting}
              className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
            >
              <Flag className="size-4" />
              {tr("student.testing_tab.zavershit_test")}
            </button>
          )}
        </div>
      </section>

      {/* Sidebar */}
      <aside className="flex flex-col gap-4 self-start lg:sticky lg:top-6">
        <section
          className={`rounded-2xl border p-5 text-center transition-colors ${
            critical
              ? "border-[#ff5c8a]/50 bg-[#ff5c8a]/10"
              : "border-blk-border bg-blk-card"
          }`}
          aria-live="off"
        >
          <div className="flex items-center justify-center gap-1.5 text-xs text-blk-muted">
            <Timer
              className={`size-4 ${critical ? "text-[#ff8fae]" : "text-blk-accent"}`}
            />
            {tr("student.testing_tab.ostalos_vremeni")}
          </div>
          <div
            className={`mt-1 text-4xl font-semibold tabular-nums ${
              critical ? "animate-pulse text-[#ff8fae]" : ""
            }`}
          >
            {formatTimer(remainingSec)}
          </div>
        </section>

        <section className="rounded-2xl border border-blk-border bg-blk-card p-5">
          <div className="flex justify-between text-xs text-blk-muted">
            <span>{tr("student.testing_tab.navigaciya")}</span>
            <span>
              {tr("student.testing_tab.otvecheno", { answered, total })}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-6 gap-2">
            {test.questions.map((x, i) => {
              const done = answers[x.id] !== undefined;
              return (
                <button
                  key={x.id}
                  type="button"
                  onClick={() => session.goTo(i)}
                  aria-label={tr("student.testing_tab.vopros_2", { value: i + 1, value2: valueLabel(done ? tr("student.testing_tab.otvechen") : "") })}
                  aria-current={i === current ? "step" : undefined}
                  className={`flex aspect-square items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                    done
                      ? "bg-blk-accent/80 text-[#1a1014]"
                      : "bg-(--blk-surface-2) text-[#c9c9cf] hover:bg-(--blk-track)"
                  } ${i === current ? "ring-2 ring-blk-accent ring-offset-2 ring-offset-blk-card" : ""}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>

          {confirming ? (
            <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200">
              {tr("student.testing_tab.bez_otveta_zavershit_test_vse", { unanswered })}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="flex-1 rounded-lg border border-blk-border py-1.5 text-[#c9c9cf] hover:text-blk-text"
                >
                  {tr("student.testing_tab.vernutsya")}
                </button>
                <button
                  type="button"
                  onClick={session.finish}
                  disabled={session.submitting}
                  className="flex-1 rounded-lg bg-blk-accent py-1.5 font-medium text-[#1a1014] hover:bg-(--blk-accent-hover) disabled:cursor-wait disabled:opacity-80"
                >
                  {valueLabel(session.submitting ? tr("student.testing_tab.otpravka") : tr("student.testing_tab.zavershit"))}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={requestFinish}
              disabled={session.submitting}
              className={`${primaryButtonClass} mt-4 w-full justify-center disabled:cursor-wait disabled:opacity-80`}
            >
              <Flag className="size-4" />
              {tr("student.testing_tab.zavershit_test")}
            </button>
          )}
        </section>
      </aside>
    </div>
  );
}
