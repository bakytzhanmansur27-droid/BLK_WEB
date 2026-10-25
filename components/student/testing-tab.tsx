"use client";

import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Flag,
  ListChecks,
  Play,
  Timer,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import type { ActiveTest } from "./data";
import { correctText, isRight, useTestReview } from "./use-test-review";
import { formatTimer, type TestSession } from "./use-test-session";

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
      <div className="mt-4 text-xs text-blk-muted">
        {test.subject} · {test.teacher}
      </div>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">
        {test.title}
      </h2>
      <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl border border-blk-border bg-[#17171b] p-3">
          <div className="text-xs text-blk-muted">Вопросов</div>
          <div className="text-lg font-semibold">{test.questions.length}</div>
        </div>
        <div className="rounded-xl border border-blk-border bg-[#17171b] p-3">
          <div className="text-xs text-blk-muted">Время</div>
          <div className="text-lg font-semibold">{test.minutes} мин</div>
        </div>
      </div>
      <ul className="mx-auto mt-5 max-w-md list-disc space-y-1 pl-5 text-left text-sm text-[#c9c9cf] marker:text-blk-accent">
        <li>Один правильный ответ в каждом вопросе</li>
        <li>Между вопросами можно свободно переходить</li>
        <li>По истечении времени тест завершится автоматически</li>
      </ul>
      <button
        type="button"
        onClick={onStart}
        disabled={resuming}
        className={`${primaryButtonClass} mx-auto mt-6`}
      >
        <Play className="size-4" />
        Начать тест
      </button>
    </section>
  );
}

/** Разбор сданного теста по id (`useTestReview`); без своего результата — ничего. */
function Results({ testId }: { testId: string }) {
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

function NoTest() {
  return (
    <section className="mx-auto w-full max-w-2xl rounded-2xl border border-blk-border bg-blk-card p-7 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
        <ListChecks className="size-7" />
      </div>
      <h2 className="mt-4 text-xl font-semibold tracking-tight">
        Активных тестов нет
      </h2>
      <p className="mt-2 text-sm text-blk-muted">
        Когда преподаватель запустит тестовую сессию для вашей группы, она
        появится здесь.
      </p>
    </section>
  );
}

export function TestingTab({ session }: { session: TestSession }) {
  const [confirming, setConfirming] = useState(false);

  if (!session.test) return <NoTest />;
  if (session.status === "idle")
    return (
      <Intro
        test={session.test}
        resuming={session.resuming}
        onStart={session.start}
      />
    );
  if (session.status === "finished")
    return <Results testId={session.test.id} />;
  const test = session.test;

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
            Вопрос{" "}
            <span className="font-medium text-blk-text">{current + 1}</span> из{" "}
            {total}
          </span>
          <span className="text-xs text-blk-muted">{test.subject}</span>
        </div>
        <div className="h-1 bg-[#26262c]">
          <div
            className="h-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-300"
            style={{ width: `${((current + 1) / total) * 100}%` }}
          />
        </div>

        <div className="px-6 py-6">
          <h2 className="text-xl leading-snug font-medium">{q.text}</h2>
          <div
            role="radiogroup"
            aria-label={`Варианты ответа на вопрос ${current + 1}`}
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
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left text-sm transition-colors ${
                    selected
                      ? "border-blk-accent/60 bg-blk-accent/10 text-blk-text"
                      : "border-blk-border bg-[#17171b] text-[#e4e4e9] hover:border-[#3a3a42]"
                  }`}
                >
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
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

        <div className="flex justify-between gap-3 border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={() => session.goTo(current - 1)}
            disabled={current === 0}
            className={`${secondaryButtonClass} disabled:pointer-events-none disabled:opacity-40`}
          >
            <ChevronLeft className="size-4" />
            Назад
          </button>
          {current < total - 1 ? (
            <button
              type="button"
              onClick={() => session.goTo(current + 1)}
              className={secondaryButtonClass}
            >
              Далее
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
              Завершить тест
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
            Осталось времени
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
            <span>Навигация</span>
            <span>
              Отвечено {answered}/{total}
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
                  aria-label={`Вопрос ${i + 1}${done ? ", отвечен" : ""}`}
                  aria-current={i === current ? "step" : undefined}
                  className={`flex aspect-square items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                    done
                      ? "bg-blk-accent/80 text-[#1a1014]"
                      : "bg-[#1f1f24] text-[#c9c9cf] hover:bg-[#26262c]"
                  } ${i === current ? "ring-2 ring-blk-accent ring-offset-2 ring-offset-blk-card" : ""}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>

          {confirming ? (
            <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200">
              Без ответа: {unanswered}. Завершить тест всё равно?
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="flex-1 rounded-lg border border-blk-border py-1.5 text-[#c9c9cf] hover:text-blk-text"
                >
                  Вернуться
                </button>
                <button
                  type="button"
                  onClick={session.finish}
                  disabled={session.submitting}
                  className="flex-1 rounded-lg bg-blk-accent py-1.5 font-medium text-[#1a1014] hover:bg-(--blk-accent-hover) disabled:cursor-wait disabled:opacity-80"
                >
                  {session.submitting ? "Отправка..." : "Завершить"}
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
              Завершить тест
            </button>
          )}
        </section>
      </aside>
    </div>
  );
}
