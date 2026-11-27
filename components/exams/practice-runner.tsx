"use client";

import { CircleCheck, CircleX, LoaderCircle, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
  type PoolQuestion,
  type PracticeMode,
} from "@/lib/exams/readiness";
import { tr } from "@/lib/i18n";

const clock = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/**
 * Тренажёр: «Тренировка» и «Работа над ошибками» — после ответа верно /
 * неверно и правильный вариант; «Экзамен» — таймер, без подсказок, балл в
 * конце. Ответы проверяет и сохраняет база (submit_exam_practice).
 */
export function PracticeRunner({
  exam,
  mode,
  questions,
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
  const [startedAt] = useState(() => new Date().toISOString());
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<PracticeResult | null>(null);
  const timed = mode === "exam";
  const [left, setLeft] = useState(() => examModeSeconds(questions.length));
  const submitRef = useRef<() => void>(() => {});

  const q = questions[index];
  const chosen = q ? (answers[q.id] ?? []) : [];
  const multi = (q?.correct.length ?? 0) > 1;
  const revealed = !timed && !!q && checked[q.id];
  const answeredCount = Object.values(answers).filter((a) => a.length).length;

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

      className={`flex items-center gap-1.5 tabular-nums ${left <= 60 ? "text-[#ff8fae]" : "text-[#c9c9cf]"}`}
    >
      <Timer aria-hidden className="size-4" />

      {clock(left)}
    </span>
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
        <div className="flex flex-col gap-4 px-5 py-5">
          <div className="flex items-center justify-between gap-3 text-sm text-blk-muted">
            <span>
              {tr("common.exams.question_of", {
                n: index + 1,
                total: questions.length,
              })}
            </span>
          </div>
          <p className="text-base leading-relaxed font-medium [overflow-wrap:anywhere]">
            {q.text}
          </p>
          {multi && (
            <p className="text-sm text-blk-muted">
              {tr("common.exams.multi_hint")}
            </p>
          )}
          <div
            role={multi ? "group" : "radiogroup"}
            aria-label={q.text}
            className="flex flex-col gap-2"
          >
            {q.options.map((option, i) => {
              const on = chosen.includes(i);
              const right = revealed && q.correct.includes(i);
              const bad = revealed && on && !q.correct.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  role={multi ? "checkbox" : "radio"}
                  aria-checked={on}
                  disabled={revealed}
                  onClick={() => pick(i)}
                  className={`flex min-h-12 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm [overflow-wrap:anywhere] ${
                    right
                      ? "border-emerald-300/60 bg-emerald-300/10"
                      : bad
                        ? "border-[#ff5c8a]/60 bg-[#ff5c8a]/10"
                        : on
                          ? "border-blk-accent/70 bg-blk-accent/10"
                          : "border-blk-border bg-(--blk-surface)"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`flex size-5 shrink-0 items-center justify-center border ${multi ? "rounded-md" : "rounded-full"} ${on ? "border-blk-accent bg-blk-accent" : "border-blk-muted"}`}
                  />
                  <span className="min-w-0 flex-1">{option}</span>
                </button>
              );
            })}
          </div>
          {revealed && (
            <p
              role="status"
              className={`flex items-center gap-2 text-sm ${ok ? "text-emerald-300" : "text-[#ff8fae]"}`}
            >
              {ok ? (
                <CircleCheck aria-hidden className="size-4" />
              ) : (
                <CircleX aria-hidden className="size-4" />
              )}
              {ok
                ? tr("common.exams.answer_right")
                : tr("common.exams.answer_wrong")}
            </p>
          )}
        </div>
        <div className="g-dock flex flex-wrap gap-2">
          {index > 0 && (
            <button
              type="button"
              onClick={() => setIndex(index - 1)}
              className={secondaryButtonClass}
            >
              {tr("common.exams.prev")}
            </button>
          )}
          {!timed && !revealed ? (
            <button
              type="button"
              disabled={!chosen.length}
              onClick={() => setChecked((c) => ({ ...c, [q.id]: true }))}
              className={`${primaryButtonClass} disabled:opacity-50`}
            >
              {tr("common.exams.check")}
            </button>
          ) : index < questions.length - 1 ? (
            <button
              type="button"
              onClick={() => setIndex(index + 1)}
              className={primaryButtonClass}
            >
              {tr("common.exams.next")}
            </button>
          ) : null}
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className={`${secondaryButtonClass} ml-auto`}
          >
            {saving && (
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
            )}
            {tr("common.exams.finish", { n: answeredCount })}
          </button>
        </div>
      </div>
    </Modal>
  );
}
