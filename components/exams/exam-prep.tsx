"use client";

import {
  ArrowLeft,
  CalendarClock,
  Dumbbell,
  FileText,
  ListChecks,
  MapPin,
  RotateCcw,
  Sparkles,
  Timer,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Glass, GlassLabel, GlassSkeleton } from "@/components/glass/glass";
import { useDatabase } from "@/lib/data/provider";
import { examsApi, isSchemaPending } from "@/lib/exams/client";
import {
  examCountdown,
  examDayTitle,
  formatLabel,
  kindLabel,
  placeLine,
  type Exam,
} from "@/lib/exams/exams";
import {
  EMPTY_POOL,
  examReadiness,
  poolQuestions,
  questionsFor,
  type ExamPool,
  type PoolQuestion,
  type PracticeAttempt,
  type PracticeMode,
} from "@/lib/exams/readiness";
import { tr } from "@/lib/i18n";
import { CountdownChip } from "./exam-card";
import { PracticeRunner } from "./practice-runner";

type Loaded =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; pool: ExamPool; attempts: PracticeAttempt[] };

/** Вопросы для Blink-чипов — на языке интерфейса, с названием и датой экзамена. */
export function blinkPrompts(exam: Exam) {
  const date = examDayTitle(exam.date);
  return [
    {
      id: "plan",
      label: tr("common.exams.chip_plan"),
      question: tr("common.exams.ask_plan", { subject: exam.subject, date }),
    },
    {
      id: "mistakes",
      label: tr("common.exams.chip_mistakes"),
      question: tr("common.exams.ask_mistakes", { subject: exam.subject }),
    },
    {
      id: "quiz",
      label: tr("common.exams.chip_quiz"),
      question: tr("common.exams.ask_quiz", { subject: exam.subject }),
    },
  ];
}

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="h-1.5 overflow-hidden rounded-full bg-(--blk-track)"
    >
      <div className="h-full rounded-full bg-blk-accent" style={{ width: `${value}%` }} />
    </div>
  );
}

/**
 * Экран экзамена («Сессия»): дата и отсчёт, готовность, темы (тесты модуля),
 * слабые темы, режимы тренировки и вопросы Blink. Без пула и попыток —
 * «Пока нет данных», без выдуманных процентов.
 */
export function ExamPrep({
  exam,
  now,
  studentId,
  onBack,
  onBlink,
}: {
  exam: Exam;
  now: Date | null;
  studentId: string;
  /** Веб: «К экзаменам»; мобилка — «Назад» в шапке */
  onBack?: () => void;
  /** Открыть Blink с вопросом */
  onBlink?: (question: string) => void;
}) {
  const db = useDatabase();
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [run, setRun] = useState<{
    mode: PracticeMode;
    questions: PoolQuestion[];
    key: number;
  } | null>(null);
  const runs = useRef(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([
      examsApi.pool(db, exam),
      examsApi.attempts(db, [exam.id], studentId),
    ])
      .then(([pool, attempts]) => {
        if (alive) setLoaded({ status: "ready", pool, attempts });
      })
      .catch((e) => {
        if (alive)
          setLoaded({
            status: "error",
            message: isSchemaPending(e)
              ? (e as Error).message
              : tr("common.exams.prep_load_error"),
          });
      });
    return () => {
      alive = false;
    };
    // db — снимок; пул и попытки перечитываются по version
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam.id, studentId, version]);

  const pool = loaded.status === "ready" ? loaded.pool : EMPTY_POOL;
  const readiness = useMemo(
    () =>
      loaded.status === "ready"
        ? examReadiness(loaded.pool, loaded.attempts)
        : examReadiness(EMPTY_POOL, []),
    [loaded],
  );
  const start = useCallback(
    (m: PracticeMode, ids?: string[]) => {
      const only = ids && new Set(ids);
      setRun({
        mode: m,
        // «Повторить ошибки» с экрана результата — ровно ошибки этой попытки
        questions: only
          ? poolQuestions(pool).filter((q) => only.has(q.id))
          : questionsFor(m, pool, readiness),
        key: ++runs.current,
      });
    },
    [pool, readiness],
  );

  const hasPool = readiness.total > 0;
  const place = placeLine(exam);
  const past = now ? examCountdown(exam, now).kind === "past" : false;

  return (
    <div className="flex flex-col gap-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="flex min-h-10 w-fit items-center gap-1.5 rounded-xl px-2 text-sm text-[#c9c9cf] hover:bg-(--blk-surface-2)"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {tr("common.exams.back_to_list")}
        </button>
      )}

      <Glass neon className="relative flex flex-col gap-2 rounded-[var(--g-radius-card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
            {exam.subject}
          </h2>
          <CountdownChip exam={exam} now={now} />
        </div>
        <div className="text-sm text-[#c9c9cf]">
          {kindLabel(exam.kind)} · {formatLabel(exam.format)}
        </div>
        <div className="flex items-center gap-1.5 text-sm text-blk-muted">
          <CalendarClock aria-hidden className="size-4 shrink-0" />
          {examDayTitle(exam.date)}, {exam.startsAt}–{exam.endsAt}
        </div>
        {place && (
          <div className="flex items-start gap-1.5 text-sm text-blk-muted">
            <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{place}</span>
          </div>
        )}
      </Glass>

      {loaded.status === "loading" ? (
        <div aria-busy className="flex flex-col gap-3">
          <GlassSkeleton className="h-28 rounded-2xl" />
          <GlassSkeleton className="h-40 rounded-2xl" />
        </div>
      ) : loaded.status === "error" ? (
        <Glass className="rounded-[var(--g-radius-card)] p-4 text-sm text-blk-muted">
          {loaded.message}
        </Glass>
      ) : (
        <>
          <Glass className="flex flex-col gap-3 rounded-[var(--g-radius-card)] p-4">
            <GlassLabel>{tr("common.exams.readiness")}</GlassLabel>
            {readiness.percent === null ? (
              <p data-readiness="none" className="text-base font-medium">
                {tr("common.exams.no_data")}
              </p>
            ) : (
              <div data-readiness={readiness.percent} className="flex flex-col gap-2">
                <span className="text-3xl font-semibold tabular-nums">
                  {readiness.percent}%
                </span>
                <Bar value={readiness.percent} label={tr("common.exams.readiness")} />
              </div>
            )}
            <p className="text-sm text-blk-muted">
              {hasPool
                ? tr("common.exams.readiness_hint", {
                    correct: readiness.topics.reduce((n, t) => n + t.correct, 0),
                    total: readiness.total,
                    attempts: readiness.attempts,
                  })
                : tr("common.exams.no_pool")}
            </p>
          </Glass>

          {hasPool && !past && (
            <div className="grid gap-2 sm:grid-cols-3">
              <ModeButton
                icon={Dumbbell}
                title={tr("common.exams.mode_training")}
                hint={tr("common.exams.mode_training_hint")}
                onClick={() => start("training")}
              />
              <ModeButton
                icon={Timer}
                title={tr("common.exams.mode_exam")}
                hint={tr("common.exams.mode_exam_hint")}
                onClick={() => start("exam")}
              />
              <ModeButton
                icon={RotateCcw}
                title={tr("common.exams.mode_mistakes")}
                hint={
                  readiness.mistakes.length
                    ? tr("common.exams.mode_mistakes_hint", { n: readiness.mistakes.length })
                    : tr("common.exams.mode_mistakes_none")
                }
                disabled={!readiness.mistakes.length}
                onClick={() => start("mistakes")}
              />
            </div>
          )}

          {readiness.weak.length > 0 && (
            <Glass className="flex flex-col gap-2 rounded-[var(--g-radius-card)] p-4">
              <GlassLabel className="flex items-center gap-1.5">
                <TriangleAlert aria-hidden className="size-3.5 text-amber-300" />
                {tr("common.exams.weak_topics")}
              </GlassLabel>
              <ul className="flex flex-col gap-1.5">
                {readiness.weak.map((t) => (
                  <li key={t.testId} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{t.title}</span>
                    <span className="shrink-0 text-amber-300 tabular-nums">{t.accuracy}%</span>
                  </li>
                ))}
              </ul>
            </Glass>
          )}

          {hasPool && (
            <Glass className="flex flex-col gap-3 rounded-[var(--g-radius-card)] p-4">
              <GlassLabel className="flex items-center gap-1.5">
                <ListChecks aria-hidden className="size-3.5" />
                {tr("common.exams.topics")}
              </GlassLabel>
              <ul className="flex flex-col gap-3">
                {readiness.topics.map((t) => (
                  <li key={t.testId} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{t.title}</span>
                      <span className="shrink-0 text-blk-muted tabular-nums">
                        {t.accuracy === null
                          ? tr("common.exams.topic_not_started", { total: t.total })
                          : tr("common.exams.topic_stats", { answered: t.answered, total: t.total, accuracy: t.accuracy })}
                      </span>
                    </div>
                    <Bar value={t.coverage} label={t.title} />
                  </li>
                ))}
              </ul>
            </Glass>
          )}

          {pool.modules.length > 0 && (
            <Glass className="flex flex-col gap-2 rounded-[var(--g-radius-card)] p-4">
              <GlassLabel className="flex items-center gap-1.5">
                <FileText aria-hidden className="size-3.5" />
                {tr("common.exams.modules")}
              </GlassLabel>
              <ul className="flex flex-col gap-1.5 text-sm">
                {pool.modules.map((m) => (
                  <li key={m.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{m.title}</span>
                    <span className="shrink-0 text-blk-muted">
                      {tr("common.exams.module_files", { n: m.materials.length })}
                    </span>
                  </li>
                ))}
              </ul>
            </Glass>
          )}
        </>
      )}

      {onBlink && (
        <div className="flex flex-col gap-2">
          <GlassLabel className="flex items-center gap-1.5">
            <Sparkles aria-hidden className="size-3.5" />
            {tr("common.exams.blink_title")}
          </GlassLabel>
          <div className="flex flex-wrap gap-2">
            {blinkPrompts(exam).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onBlink(p.question)}
                className="g-chip min-h-10 px-3.5 text-sm"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {run && (
        <PracticeRunner
          key={run.key}
          exam={exam}
          mode={run.mode}
          questions={run.questions}
          studentId={studentId}
          onClose={() => setRun(null)}
          onSaved={() => setVersion((v) => v + 1)}
          onRestart={start}
          onBlink={
            onBlink
              ? () => {
                  const ask = blinkPrompts(exam).find((p) => p.id === "mistakes");
                  setRun(null);
                  if (ask) onBlink(ask.question);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function ModeButton({
  icon: Icon,
  title,
  hint,
  disabled = false,
  onClick,
}: {
  icon: typeof Dumbbell;
  title: string;
  hint: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-16 items-start gap-3 rounded-2xl border border-blk-border bg-(--blk-surface) p-3.5 text-left transition-colors hover:bg-(--blk-surface-2) disabled:opacity-50"
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-blk-accent" />
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm text-blk-muted">{hint}</span>
      </span>
    </button>
  );
}
