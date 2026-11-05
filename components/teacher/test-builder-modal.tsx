"use client";

import {
  Check,
  FilePen,
  LoaderCircle,
  Plus,
  Rocket,
  Trash2,
  X,
} from "lucide-react";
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
import {
  TEST_KIND_HINT,
  TEST_KINDS,
  teacherSubjectsByGroup,
  type TestKind,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { useTeacherGroups, useTeacherId } from "./data";
import {
  hasErrors,
  MAX_OPTIONS,
  MIN_OPTIONS,
  newOption,
  newQuestion,
  validateDraft,
  type DraftErrors,
  type OptionDraft,
  type QuestionDraft,
  type TestDraft,
} from "./tests-data";

export type { TestDraft } from "./tests-data";

export function TestBuilderModal({
  defaultGroup,
  initial,
  onClose,
  onPublish,
  onSaveDraft,
}: {
  defaultGroup: string;
  /** Сохранённый черновик — открыть на правку */
  initial?: TestDraft;
  onClose: () => void;
  onPublish: (draft: TestDraft) => Promise<void> | void;
  onSaveDraft: (draft: TestDraft) => Promise<void> | void;
}) {
  const db = useDatabase();
  const teacherId = useTeacherId();
  // Только дисциплины, которые преподаватель ведёт (иначе база не примет тест)
  const taught = new Set(
    teacherSubjectsByGroup(db, teacherId).flatMap((p) => p.subjectIds),
  );
  const subjects = db.subjects.filter((s) => taught.has(s.id));
  const [pending, submit] = usePendingSubmit();
  const [pendingAction, setPendingAction] = useState<"publish" | "draft">(
    "publish",
  );
  const groups = useTeacherGroups();
  const [draft, setDraft] = useState<TestDraft>(
    () =>
      initial ?? {
        title: "",
        subject: subjects[0]?.name ?? "",
        group: defaultGroup,
        timeLimit: "20",
        kind: "Обычный",
        questions: [newQuestion()],
      },
  );
  const [errors, setErrors] = useState<DraftErrors>({ questions: {} });
  const [submitted, setSubmitted] = useState(false);
  const [dirty, setDirty] = useState(false);
  const lastQuestionRef = useRef<HTMLTextAreaElement>(null);

  // После первой попытки отправки ошибки пересчитываются на лету
  function commit(next: TestDraft) {
    setDraft(next);
    setDirty(true);
    if (submitted) setErrors(validateDraft(next));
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

  function requestClose() {
    if (
      !dirty ||
      window.confirm("Закрыть конструктор? Несохранённые изменения пропадут.")
    )
      onClose();
  }

  function run(action: "publish" | "draft") {
    setSubmitted(true);
    const next = validateDraft(draft);
    setErrors(next);
    if (hasErrors(next)) {
      const bad = Object.keys(next.questions).length;
      toast.error(
        action === "publish" ? "Тест не опубликован" : "Черновик не сохранён",
        {
          description: bad
            ? `Проверьте вопросы с ошибками: ${bad}`
            : "Проверьте название и лимит времени",
        },
      );
      return;
    }
    setPendingAction(action);
    const clean = { ...draft, title: draft.title.trim() };
    void submit(() =>
      action === "publish" ? onPublish(clean) : onSaveDraft(clean),
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    run("publish");
  }

  const correctTotal = draft.questions.reduce(
    (acc, q) => acc + (q.options.some((o) => o.correct) ? 1 : 0),
    0,
  );

  return (
    <Modal
      title={initial ? "Черновик теста" : "Конструктор теста"}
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
          <div className="col-span-2">
            <Field label="Тип теста">
              <select
                value={draft.kind}
                onChange={(e) =>
                  commit({ ...draft, kind: e.target.value as TestKind })
                }
                className={fieldClass}
              >
                {TEST_KINDS.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </Field>
            <p className="mt-1.5 text-xs text-blk-muted">{TEST_KIND_HINT()}</p>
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
              type="button"
              disabled={pending}
              onClick={() => run("draft")}
              className={`${secondaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
            >
              {pending && pendingAction === "draft" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FilePen className="size-4" />
              )}
              Сохранить черновик
            </button>
            <button
              type="submit"
              disabled={pending}
              className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
            >
              {pending && pendingAction === "publish" ? (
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
