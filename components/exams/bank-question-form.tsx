"use client";

import { Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import type { BankQuestion } from "@/lib/exams/bank";
import {
  BANK_LIMITS,
  cleanBankText,
  issueText,
  questionIssues,
  type BankQuestionDraft,
} from "@/lib/exams/bank-import";
import { tr } from "@/lib/i18n";

const letter = (i: number) => String.fromCharCode(65 + i);

/**
 * Вопрос банка: добавить вручную или изменить (текст, варианты 2–6,
 * правильный, тема, пояснение). Сохранение — ответ преподавателя: источник
 * teacher (ответ ИИ, который изменили или пересохранили, — уже не ИИ).
 */
export function BankQuestionForm({
  question,
  onClose,
  onSave,
}: {
  /** null — новый */
  question: BankQuestion | null;
  onClose: () => void;
  onSave: (draft: BankQuestionDraft) => Promise<void>;
}) {
  const [text, setText] = useState(question?.text ?? "");
  const [options, setOptions] = useState<string[]>(question?.options ?? ["", "", "", ""]);
  const [correct, setCorrect] = useState<number | null>(question?.correct ?? null);
  const [topic, setTopic] = useState(question?.topic ?? "");
  const [explanation, setExplanation] = useState(question?.explanation ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, submit] = usePendingSubmit();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const kept = options.map((o, i) => ({ o: cleanBankText(o), i })).filter((x) => x.o);
    const at = kept.findIndex((x) => x.i === correct);
    const draft: BankQuestionDraft = {
      text: cleanBankText(text),
      options: kept.map((x) => x.o),
      correct: at >= 0 ? at : null,
      topic: cleanBankText(topic),
      explanation: explanation.replace(/\*\*/g, "").trim(),
      answerSource: "teacher",
      aiConfidence: null,
    };
    const found = questionIssues(draft).map(issueText);
    setErrors(found);
    if (found.length) return;
    void submit(async () => {
      await onSave(draft);
    });
  }

  return (
    <Modal
      title={question ? tr("common.exam_bank.edit_question") : tr("common.exam_bank.add_question")}
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <form onSubmit={onSubmit} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <Field label={tr("common.exam_bank.f_text")}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={BANK_LIMITS.text + 50}
              className={`${fieldClass} [overflow-wrap:anywhere]`}
            />
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-xs font-medium text-[#c9c9cf]">
              {tr("common.exam_bank.f_options")}
            </legend>
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 text-sm">
                  <input
                    type="radio"
                    name="bank-correct"
                    checked={correct === i}
                    onChange={() => setCorrect(i)}
                    aria-label={tr("common.exam_bank.f_correct_named", { letter: letter(i) })}
                    className="size-4 accent-(--color-blk-accent)"
                  />
                  <span aria-hidden className="w-4 font-medium">{letter(i)}</span>
                </label>
                <input
                  value={o}
                  onChange={(e) =>
                    setOptions((list) => list.map((x, k) => (k === i ? e.target.value : x)))
                  }
                  maxLength={BANK_LIMITS.option + 20}
                  aria-label={tr("common.exam_bank.f_option_named", { letter: letter(i) })}
                  className={fieldClass}
                />
                {options.length > BANK_LIMITS.minOptions && (
                  <button
                    type="button"
                    onClick={() => {
                      setOptions((list) => list.filter((_, k) => k !== i));
                      setCorrect((c) => (c === i ? null : c !== null && c > i ? c - 1 : c));
                    }}
                    aria-label={tr("common.exam_bank.remove_option", { letter: letter(i) })}
                    className="flex size-11 shrink-0 items-center justify-center rounded-xl text-blk-muted hover:bg-(--blk-surface-2)"
                  >
                    <X aria-hidden className="size-4" />
                  </button>
                )}
              </div>
            ))}
            {options.length < BANK_LIMITS.maxOptions && (
              <button
                type="button"
                onClick={() => setOptions((list) => [...list, ""])}
                className="flex min-h-10 w-fit items-center gap-1.5 rounded-xl px-2 text-sm text-[#c9c9cf] hover:bg-(--blk-surface-2)"
              >
                <Plus aria-hidden className="size-4" />
                {tr("common.exam_bank.add_option")}
              </button>
            )}
            <p className="text-sm text-blk-muted">{tr("common.exam_bank.f_correct_hint")}</p>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr("common.exam_bank.f_topic")}>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                maxLength={BANK_LIMITS.topic + 20}
                className={fieldClass}
              />
            </Field>
            <Field label={tr("common.exam_bank.f_explanation")}>
              <textarea
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                rows={2}
                maxLength={BANK_LIMITS.explanation + 20}
                className={fieldClass}
              />
            </Field>
          </div>
          {errors.length > 0 && (
            <ul role="alert" data-selectable className="flex flex-col gap-1 text-sm text-[#ff8a94]">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
        <ModalActions
          submitLabel={tr("common.exam_bank.save")}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
