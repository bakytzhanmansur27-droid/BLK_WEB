"use client";

import {
  Check,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Timer,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useDatabase } from "@/lib/data/provider";
import { examsApi, type PracticeResult } from "@/lib/exams/client";
import type { Exam } from "@/lib/exams/exams";
import {
  examModeSeconds,
  isCorrect,
  needsSizeChoice,
  pickQuestions,
  PRACTICE_SIZES,
  type PoolQuestion,
  type PracticeMode,
} from "@/lib/exams/readiness";
import { tr } from "@/lib/i18n";

export const clock = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Буква варианта: A, B, C… (после Z — номер) */
const letter = (i: number) =>
  i < 26 ? String.fromCharCode(65 + i) : String(i + 1);

/** Стрелки внутри группы вариантов переводят фокус (радиогруппа с клавиатуры). */
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const step =
    e.key === "ArrowDown" || e.key === "ArrowRight"
      ? 1
      : e.key === "ArrowUp" || e.key === "ArrowLeft"
        ? -1
        : 0;
  if (!step) return;
  const items = [
    ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button:not(:disabled)",
    ),
  ];
  if (!items.length) return;
  e.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  items[(at + step + items.length) % items.length].focus();
}

/** Полоса прогресса (ответов из всех) + чип «14 / 62». */
function Progress({
  index,
  total,
  answered,
}: {
  index: number;
  total: number;
  answered: number;
}) {
  const percent = total ? Math.round((answered * 100) / total) : 0;
  return (
    <div className="flex items-center gap-3">
      <div
        role="progressbar"
        aria-label={tr("common.exams.answered_label", { n: answered, total })}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={answered}
        className="g-bar flex-1"
      >
        <i style={{ width: `${percent}%` }} />
      </div>
      <span
        aria-label={tr("common.exams.question_of", { n: index + 1, total })}
        className="g-chip shrink-0 tabular-nums"
      >
        {index + 1} / {total}
      </span>
    </div>
  );
}

/** Перед стартом: 10 / 20 / все — только выбор подмножества. */
function SizeChoice({
  total,
  onStart,
}: {
  total: number;
  onStart: (n: number) => void;
}) {
  const sizes = [
    ...PRACTICE_SIZES.filter((n) => n < total).map((n) => ({
      n,
      label: tr("common.exams.size_n", { n }),
    })),
    { n: total, label: tr("common.exams.size_all", { n: total }) },
  ];
  const [picked, setPicked] = useState<number>(sizes[0].n);
  return (
    <>
      <div className="flex flex-col gap-4 px-5 py-6">
        <div className="flex flex-col gap-1">
          <h3 id="practice-size" className="text-xl font-semibold">
            {tr("common.exams.size_title")}
          </h3>
          <p className="text-sm text-[#c9c9cf]">
            {tr("common.exams.size_hint", { n: total })}
          </p>
        </div>
        <div
          role="radiogroup"
          aria-labelledby="practice-size"
          onKeyDown={moveFocus}
          className="flex flex-col gap-2.5"
        >
          {sizes.map((s, i) => (
            <button
              key={s.n}
              type="button"
              role="radio"
              aria-checked={picked === s.n}
              onClick={() => setPicked(s.n)}
              className="g-option font-medium"
            >
              <span aria-hidden className="g-option-badge">
                {picked === s.n ? <Check className="size-4" /> : letter(i)}
              </span>
              <span className="min-w-0 flex-1">{s.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="g-dock">
        <button
          type="button"
          onClick={() => onStart(picked)}
          className={`${primaryButtonClass} min-h-12 w-full justify-center`}
        >
          {tr("common.exams.start")}
        </button>
      </div>
    </>
  );
}

/**
 * Тренажёр: «Тренировка» и «Работа над ошибками» — после ответа верно /
 * неверно и правильный вариант; «Экзамен» — таймер, без подсказок, балл в
 * конце. Ответы проверяет и сохраняет база (submit_exam_practice). Больше 10
 * вопросов — сначала выбор объёма (только подмножество, балл — по отвеченным).
 */
export function PracticeRunner({
  exam,
  mode,
  questions: pool,
  studentId,
  onClose,
  onSaved,
}: {
  exam: Exam;
  mode: PracticeMode;
  questions: PoolQuestion[];
  studentId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useDatabase();
  const choose = needsSizeChoice(mode, pool.length);
  const [size, setSize] = useState<number | null>(choose ? null : pool.length);
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());
  const questions = useMemo(
    () => (size === null ? [] : pickQuestions(pool, size)),
    [pool, size],
  );
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<PracticeResult | null>(null);
  const timed = mode === "exam";
  const [left, setLeft] = useState(() => examModeSeconds(pool.length));
  const submitRef = useRef<() => void>(() => {});
  const topRef = useRef<HTMLDivElement>(null);

  const q = questions[index];
  const chosen = q ? (answers[q.id] ?? []) : [];
  const multi = (q?.correct.length ?? 0) > 1;
  const revealed = !timed && !!q && checked[q.id];
  const answeredCount = Object.values(answers).filter((a) => a.length).length;
  const last = index === questions.length - 1;

  async function submit() {
    if (saving || result) return;
    const given = Object.fromEntries(
      Object.entries(answers).filter(([, a]) => a.length),
    );
    if (!Object.keys(given).length) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      const saved = await examsApi.submit(
        db,
        exam,
        mode,
        given,
        startedAt,
        studentId,
      );
      setResult(saved);
      onSaved();
    } catch (e) {
      toastDataError(e);
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    submitRef.current = () => void submit();
  });

  useEffect(() => {
    if (!timed || result) return;
    const id = window.setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          window.clearInterval(id);
          submitRef.current();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timed, result]);

  /** Новый вопрос — с начала экрана (длинный вопрос прокручен вниз). */
  function go(next: number) {
    setIndex(next);
    topRef.current?.scrollIntoView({ block: "start" });
  }

  function pick(option: number) {
    if (!q || revealed) return;
    setAnswers((a) => {
      const prev = a[q.id] ?? [];
      const next = multi
        ? prev.includes(option)
          ? prev.filter((x) => x !== option)
          : [...prev, option]
        : [option];
      return { ...a, [q.id]: next };
    });
  }

  const title = tr(`common.exams.mode_${mode}`);

  if (result) {
    const wrong = questions.filter((x) =>
      result.results.some((r) => r.q === x.id && !r.ok),
    );
    return (
      <Modal title={title} onClose={onClose} screen closeOnBackdrop={false}>
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
          <div className="flex flex-col gap-5 px-5 py-6">
            <div className="flex flex-col items-center gap-1 text-center">
              <span className="text-5xl font-semibold tabular-nums">
                {result.score}
              </span>
              <span className="text-sm text-blk-muted">
                {tr("common.exams.result_line", {
                  correct: result.correct,
                  total: result.total,
                })}
              </span>
            </div>
            {wrong.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-[#c9c9cf]">
                  {tr("common.exams.result_wrong")}
                </h3>
                {wrong.map((x) => (
                  <div
                    key={x.id}
                    className="rounded-xl border border-blk-border bg-(--blk-surface) p-3 text-sm"
                  >
                    <p className="[overflow-wrap:anywhere]">{x.text}</p>
                    <p className="mt-1 text-emerald-300 [overflow-wrap:anywhere]">
                      {tr("common.exams.correct_answer", {
                        answer: x.correct.map((i) => x.options[i]).join(", "),
                      })}
                    </p>
                  </div>
                ))}
              </section>
            )}
          </div>
          <div className="g-dock">
            <button
              type="button"
              onClick={onClose}
              className={`${primaryButtonClass} min-h-12 w-full justify-center`}
            >
              {tr("common.exams.done")}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  if (size === null)
    return (
      <Modal title={title} onClose={onClose} screen closeOnBackdrop={false}>
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
          <SizeChoice
            total={pool.length}
            onStart={(n) => {
              setStartedAt(new Date().toISOString());
              setSize(n);
            }}
          />
        </div>
      </Modal>
    );

  if (!q)
    return (
      <Modal title={title} onClose={onClose}>
        <p className="px-6 py-6 text-sm text-blk-muted">
          {tr("common.exams.no_questions")}
        </p>
      </Modal>
    );

  const ok = revealed ? isCorrect(chosen, q.correct) : null;
  const timerChip = (
    <span
      role="timer"
      aria-label={tr("common.exams.time_left")}
      className="g-chip tabular-nums"
      style={left <= 60 ? { color: "var(--g-danger)" } : undefined}
    >
      <Timer aria-hidden className="size-4" />
      {clock(left)}
    </span>
  );
  const finishLabel = (
    <>
      {saving && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {tr("common.exams.finish")}
    </>
  );

  return (
    <Modal
      title={title}
      onClose={onClose}
      screen
      closeOnBackdrop={false}
      headerExtra={timed ? timerChip : null}
    >
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <div
          ref={topRef}
          className="flex scroll-mt-24 flex-col gap-5 px-5 pt-5 pb-4"
        >
          <Progress
            index={index}
            total={questions.length}
            answered={answeredCount}
          />
          <p className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
            {q.text}
          </p>
          {multi && (
            <p className="-mt-2 text-sm text-[#c9c9cf]">
              {tr("common.exams.multi_hint")}
            </p>
          )}
          <div
            role={multi ? "group" : "radiogroup"}
            aria-label={q.text}
            onKeyDown={moveFocus}
            className="flex flex-col gap-2.5"
          >
            {q.options.map((option, i) => {
              const on = chosen.includes(i);
              const right = revealed && q.correct.includes(i);
              const bad = revealed && on && !q.correct.includes(i);
              const state = !revealed
                ? undefined
                : right
                  ? "right"
                  : bad
                    ? "wrong"
                    : "dim";
              return (
                <button
                  key={i}
                  type="button"
                  role={multi ? "checkbox" : "radio"}
                  aria-checked={on}
                  disabled={revealed}
                  data-state={state}
                  onClick={() => pick(i)}
                  className="g-option disabled:cursor-default"
                >
                  <span
                    aria-hidden
                    data-shape={multi ? "square" : undefined}
                    className="g-option-badge"
                  >
                    {right ? (
                      <Check className="size-4" strokeWidth={2.5} />
                    ) : bad ? (
                      <X className="size-4" strokeWidth={2.5} />
                    ) : (
                      letter(i)
                    )}
                  </span>
                  <span className="min-w-0 flex-1">{option}</span>
                </button>
              );
            })}
          </div>
          {revealed && (
            <p
              role="status"
              className={`flex items-start gap-2 text-sm font-medium ${ok ? "text-(--g-online)" : "text-(--g-danger)"}`}
            >
              {ok ? (
                <CircleCheck
                  aria-hidden
                  className="mt-px size-[18px] shrink-0"
                />
              ) : (
                <CircleX aria-hidden className="mt-px size-[18px] shrink-0" />
              )}
              {ok
                ? tr("common.exams.answer_right")
                : tr("common.exams.answer_wrong")}
            </p>
          )}
        </div>
        <div className="g-dock flex flex-col gap-1">
          <div className="flex gap-2">
            {index > 0 && (
              <button
                type="button"
                onClick={() => go(index - 1)}
                className={`${secondaryButtonClass} min-h-12 justify-center`}
              >
                {tr("common.exams.prev")}
              </button>
            )}
            {!timed && !revealed ? (
              <button
                type="button"
                disabled={!chosen.length}
                onClick={() => setChecked((c) => ({ ...c, [q.id]: true }))}
                className={`${primaryButtonClass} min-h-12 flex-1 justify-center disabled:opacity-50`}
              >
                {tr("common.exams.check")}
              </button>
            ) : !last ? (
              <button
                type="button"
                onClick={() => go(index + 1)}
                className={`${primaryButtonClass} min-h-12 flex-1 justify-center`}
              >
                {tr("common.exams.next")}
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit()}
                className={`${primaryButtonClass} min-h-12 flex-1 justify-center`}
              >
                {finishLabel}
              </button>
            )}
          </div>
          {!(last && (timed || revealed)) && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit()}
              className="mx-auto flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium text-[#c9c9cf] transition-colors hover:text-blk-text focus-visible:outline-2 focus-visible:outline-blk-accent"
            >
              {finishLabel}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
