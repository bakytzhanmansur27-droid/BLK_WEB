"use client";

import { Check, LoaderCircle, Plus, Rocket, Trash2, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import { useDatabase } from "@/lib/data/provider";
import { useTeacherGroups, useTeacherId } from "./data";
import type { OptionDraft, QuestionDraft } from "./tests-data";

export type TestDraft = {
  title: string;
  subject: string;
  group: string;
  timeLimit: string;
  questions: QuestionDraft[];
};

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const MAX_TIME = 180;

type QuestionErrors = Partial<Record<"text" | "options" | "correct", string>>;
type Errors = {
  title?: string;
  timeLimit?: string;
  questions: Record<string, QuestionErrors>;
};

function newOption(): OptionDraft {
  return { id: crypto.randomUUID(), text: "", correct: false };
}

function newQuestion(): QuestionDraft {
  return {
    id: crypto.randomUUID(),
    text: "",
    options: [newOption(), newOption()],
  };
}

function validate(draft: TestDraft): Errors {
  const errors: Errors = { questions: {} };
  if (!draft.title.trim()) errors.title = "Введите название теста";
  const time = Number(draft.timeLimit);
  if (!Number.isInteger(time) || time < 1 || time > MAX_TIME)
    errors.timeLimit = `От 1 до ${MAX_TIME} минут`;

  for (const q of draft.questions) {
    const qe: QuestionErrors = {};
    if (!q.text.trim()) qe.text = "Введите текст вопроса";
    if (q.options.some((o) => !o.text.trim()))
      qe.options = "Заполните все варианты ответа";
    if (!q.options.some((o) => o.correct))
      qe.correct = "Отметьте хотя бы один правильный ответ";
    if (Object.keys(qe).length > 0) errors.questions[q.id] = qe;
  }
  return errors;
}

function hasErrors(errors: Errors) {
  return (
    Boolean(errors.title || errors.timeLimit) ||
    Object.keys(errors.questions).length > 0
  );
}

export function TestBuilderModal({
  defaultGroup,
  onClose,
  onPublish,
}: {
  defaultGroup: string;
  onClose: () => void;
  onPublish: (draft: TestDraft) => Promise<void> | void;
}) {
  const db = useDatabase();
  const teacherId = useTeacherId();
  // Только дисциплины, которые преподаватель ведёт (иначе база не примет тест)
  const taught = new Set(
    db.lessons.filter((l) => l.teacherId === teacherId).map((l) => l.subjectId),
  );
  const subjects = db.subjects.filter((s) => taught.has(s.id));
  const [pending, submit] = usePendingSubmit();
  const groups = useTeacherGroups();
  const [draft, setDraft] = useState<TestDraft>(() => ({
    title: "",
    subject: subjects[0]?.name ?? "",
    group: defaultGroup,
    timeLimit: "20",
    questions: [newQuestion()],
  }));
  const [errors, setErrors] = useState<Errors>({ questions: {} });
  const [submitted, setSubmitted] = useState(false);
  const lastQuestionRef = useRef<HTMLTextAreaElement>(null);

  // После первой попытки отправки ошибки пересчитываются на лету
  function commit(next: TestDraft) {
    setDraft(next);
    if (submitted) setErrors(validate(next));
  }

  function updateQuestion(
    qid: string,
    patch: (q: QuestionDraft) => QuestionDraft,
  ) {
    commit({
      ...draft,
      questions: draft.questions.map((q) => (q.id === qid ? patch(q) : q)),
    });
  }

  function updateOption(qid: string, oid: string, patch: Partial<OptionDraft>) {
    updateQuestion(qid, (q) => ({
      ...q,
      options: q.options.map((o) => (o.id === oid ? { ...o, ...patch } : o)),
    }));
  }

  function addQuestion() {
    commit({ ...draft, questions: [...draft.questions, newQuestion()] });
    // Фокус на новый вопрос после рендера
    requestAnimationFrame(() => {
      lastQuestionRef.current?.focus();
      lastQuestionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  }

  const isPristine =
    !draft.title.trim() &&
    draft.questions.length === 1 &&
    !draft.questions[0].text.trim() &&
    draft.questions[0].options.every((o) => !o.text.trim());

  function requestClose() {
    if (
      isPristine ||
      window.confirm("Закрыть конструктор? Введённые вопросы не сохранятся.")
    )
      onClose();
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const next = validate(draft);
    setErrors(next);
    if (hasErrors(next)) {
      const bad = Object.keys(next.questions).length;
      toast.error("Тест не опубликован", {
        description: bad
          ? `Проверьте вопросы с ошибками: ${bad}`
          : "Проверьте название и лимит времени",
      });
      return;
    }
    void submit(() => onPublish({ ...draft, title: draft.title.trim() }));
  }

  const correctTotal = draft.questions.reduce(
    (acc, q) => acc + (q.options.some((o) => o.correct) ? 1 : 0),
    0,
  );

  return (
    <Modal
      title="Конструктор теста"
      onClose={requestClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 pt-5">
          <div className="col-span-2">
            <Field label="Название теста" error={errors.title}>
              <input
                autoFocus
                value={draft.title}
                onChange={(e) => commit({ ...draft, title: e.target.value })}
                placeholder="Рубежный контроль №2: графы"
                className={fieldClass}
              />
            </Field>
          </div>
          <Field label="Дисциплина">
            <select
              value={draft.subject}
              onChange={(e) => commit({ ...draft, subject: e.target.value })}
              className={fieldClass}
            >
              {subjects.map((s) => (
                <option key={s.id}>{s.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Группа">
              <select
                value={draft.group}
                onChange={(e) => commit({ ...draft, group: e.target.value })}
                className={fieldClass}
              >
                {groups.map((g) => (
                  <option key={g.id}>{g.id}</option>
                ))}
              </select>
            </Field>
            <Field label="Лимит, мин" error={errors.timeLimit}>
              <input
                inputMode="numeric"
                value={draft.timeLimit}
                onChange={(e) =>
                  commit({
                    ...draft,
                    timeLimit: e.target.value.replace(/\D/g, "").slice(0, 3),
                  })
                }
                className={fieldClass}
              />
            </Field>
          </div>
        </div>

        {/* Questions */}
        <div className="px-6 pt-6 pb-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">
              Вопросы{" "}
              <span className="text-blk-muted">· {draft.questions.length}</span>
            </h3>
            <span className="text-xs text-blk-muted">
              С правильным ответом: {correctTotal}/{draft.questions.length}
            </span>
          </div>

          <ol className="mt-3 flex flex-col gap-3">
            {draft.questions.map((q, qi) => {
              const qe = errors.questions[q.id] ?? {};
              const isLast = qi === draft.questions.length - 1;
              return (
                <li
                  key={q.id}
                  className={`rounded-xl border bg-[#17171b] p-4 ${
                    Object.keys(qe).length
                      ? "border-[#ff5c8a]/40"
                      : "border-blk-border"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-2 flex size-6 shrink-0 items-center justify-center rounded-md bg-blk-accent/10 text-xs font-semibold text-blk-accent">
                      {qi + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <textarea
                        ref={isLast ? lastQuestionRef : undefined}
                        rows={2}
                        value={q.text}
                        onChange={(e) =>
                          updateQuestion(q.id, (x) => ({
                            ...x,
                            text: e.target.value,
                          }))
                        }
                        placeholder="Текст вопроса"
                        aria-label={`Текст вопроса ${qi + 1}`}
                        className={`${fieldClass} resize-none bg-[#101013]`}
                      />
                      {qe.text && (
                        <p className="mt-1 text-xs text-[#ff5c8a]">{qe.text}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Удалить вопрос ${qi + 1}`}
                      disabled={draft.questions.length === 1}
                      onClick={() =>
                        commit({
                          ...draft,
                          questions: draft.questions.filter(
                            (x) => x.id !== q.id,
                          ),
                        })
                      }
                      className="mt-1.5 rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae] disabled:pointer-events-none disabled:opacity-30"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>

                  <ul className="mt-3 flex flex-col gap-2 pl-9">
                    {q.options.map((o, oi) => (
                      <li key={o.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={o.correct}
                          aria-label={`Вариант ${oi + 1} правильный`}
                          title="Правильный ответ"
                          onClick={() =>
                            updateOption(q.id, o.id, { correct: !o.correct })
                          }
                          className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                            o.correct
                              ? "border-blk-accent bg-blk-accent text-[#1a1014]"
                              : "border-[#3a3a42] bg-[#101013] hover:border-blk-accent/60"
                          }`}
                        >
                          {o.correct && (
                            <Check className="size-3.5" strokeWidth={3} />
                          )}
                        </button>
                        <input
                          value={o.text}
                          onChange={(e) =>
                            updateOption(q.id, o.id, { text: e.target.value })
                          }
                          placeholder={`Вариант ${oi + 1}`}
                          aria-label={`Вопрос ${qi + 1}, вариант ${oi + 1}`}
                          className={`w-full rounded-lg border bg-[#101013] px-3 py-2 text-sm outline-none transition-colors placeholder:text-blk-muted focus:border-blk-accent/60 ${
                            o.correct
                              ? "border-blk-accent/40"
                              : "border-blk-border"
                          }`}
                        />
                        <button
                          type="button"
                          aria-label={`Удалить вариант ${oi + 1}`}
                          disabled={q.options.length <= MIN_OPTIONS}
                          onClick={() =>
                            updateQuestion(q.id, (x) => ({
                              ...x,
                              options: x.options.filter((y) => y.id !== o.id),
                            }))
                          }
                          className="rounded-md p-1.5 text-blk-muted transition-colors hover:text-[#ff8fae] disabled:pointer-events-none disabled:opacity-30"
                        >
                          <X className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pl-9">
                    <button
                      type="button"
                      disabled={q.options.length >= MAX_OPTIONS}
                      onClick={() =>
                        updateQuestion(q.id, (x) => ({
                          ...x,
                          options: [...x.options, newOption()],
                        }))
                      }
                      className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-blk-accent/90 transition-colors hover:text-blk-accent disabled:pointer-events-none disabled:opacity-40"
                    >
                      <Plus className="size-3.5" />
                      Вариант ответа
                    </button>
                    {(qe.options || qe.correct) && (
                      <span className="text-xs text-[#ff5c8a]">
                        {qe.options ?? qe.correct}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          <button
            type="button"
            onClick={addQuestion}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#3a3a42] py-3 text-sm text-[#c9c9cf] transition-colors hover:border-blk-accent/60 hover:bg-blk-accent/5 hover:text-blk-accent"
          >
            <Plus className="size-4" />
            Добавить вопрос
          </button>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-blk-border bg-blk-card px-6 py-4">
          <span className="text-xs text-blk-muted">
            {draft.questions.length} вопр. · {draft.timeLimit || "—"} мин ·{" "}
            {draft.group}
          </span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={requestClose}
              className={secondaryButtonClass}
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={pending}
              className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
            >
              {pending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Rocket className="size-4" />
              )}
              Опубликовать и запустить сессию
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
