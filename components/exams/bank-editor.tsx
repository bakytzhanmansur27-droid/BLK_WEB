"use client";

import {
  Check,
  ClipboardPaste,
  Download,
  EyeOff,
  FileUp,
  LoaderCircle,
  Pencil,
  Plus,
  Replace,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, GlassSkeleton } from "@/components/glass/glass";
import { Pagination } from "@/components/glass/pagination";
import { StatusBadge, type StatusTone } from "@/components/glass/status-badge";
import { download } from "@/components/teacher/report-export";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  bankCounts,
  canPublish,
  highConfidencePending,
  isPendingAi,
  type BankQuestion,
} from "@/lib/exams/bank";
import { BankAiError } from "@/lib/exams/bank-ai";
import {
  bankAiAvailable,
  findAnswersJob,
  smartParseJob,
  type JobProgress,
} from "@/lib/exams/bank-ai-client";
import { bankApi, BankImportError, type LoadedBank } from "@/lib/exams/bank-client";
import {
  BANK_DEFAULTS,
  BANK_TEMPLATE_TXT,
  bankTemplateCsv,
  finishImport,
  markDuplicates,
  type AiConfidence,
  type BankQuestionDraft,
  type BankSettings,
} from "@/lib/exams/bank-import";
import { bankSettingsApi } from "@/lib/exams/bank-settings";
import { BANK_TEMPLATE_PLATONUS } from "@/lib/exams/bank-platonus";
import { examsApi } from "@/lib/exams/client";
import { examDayTitle, type Exam } from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { BankImportModal, type ImportChoice } from "./bank-import-modal";
import { BankQuestionForm } from "./bank-question-form";

const letter = (i: number) => String.fromCharCode(65 + i);

const CONFIDENCE_TONE: Record<AiConfidence, StatusTone> = {
  high: "success",
  medium: "warning",
  low: "danger",
};

type Job = { kind: "answers" | "smart" | "import"; progress: JobProgress; abort: AbortController };

/** Импорт оборвался: оставшиеся вопросы — «Продолжить импорт». */
type Resume = { drafts: BankQuestionDraft[]; done: number; total: number; findAnswers: boolean };

/** Вопросов на странице списка банка. */
const PAGE_SIZE = 50;

/**
 * «Материалы для подготовки» одного экзамена — преподаватель экзамена или
 * админ: загрузить файл / вставить текст / шаблон, предпросмотр импорта,
 * «Найти ответы» и «Умный разбор» с ИИ (пачками, прогресс, отмена — каждая
 * пачка сразу в черновике), проверка ответов ИИ, правка, публикация.
 * Опубликовать нельзя, пока есть вопросы без ответа или неподтверждённые
 * ответы ИИ — это же проверяет база.
 */
export function BankEditor({
  exam,
  onClose,
  onChanged,
}: {
  exam: Exam;
  onClose: () => void;
  /** Сводка в списке экзаменов устарела */
  onChanged: () => void;
}) {
  const [data, setData] = useState<LoadedBank | null>(null);
  const [loadError, setLoadError] = useState("");
  const [ai, setAi] = useState(false);
  const [importing, setImporting] = useState<{ mode: "file" | "text"; replace: boolean } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [editing, setEditing] = useState<BankQuestion | "new" | null>(null);
  const [deleting, setDeleting] = useState<BankQuestion | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<BankSettings>(BANK_DEFAULTS);
  const [aiLeft, setAiLeft] = useState<number | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [page, setPage] = useState(1);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const loaded = await bankApi.load(exam.id);
      if (alive.current) setData(loaded);
    } catch (e) {
      if (alive.current) setLoadError((e as Error).message || tr("common.exam_bank.load_error"));
    }
  }, [exam.id]);

  useEffect(() => {
    alive.current = true;
    bankApi
      .load(exam.id)
      .then((loaded) => alive.current && setData(loaded))
      .catch((e) => alive.current && setLoadError((e as Error).message || tr("common.exam_bank.load_error")));
    void bankSettingsApi
      .get()
      .then((s) => alive.current && setSettings(s))
      .catch(() => undefined);
    if (isSupabaseConfigured)
      void bankAiAvailable().then((v) => {
        if (!alive.current) return;
        setAi(v);
        if (v) void bankSettingsApi.aiLeft().then((l) => alive.current && setAiLeft(l?.remaining ?? null));
      });
    return () => {
      alive.current = false;
    };
  }, [exam.id]);

  const questions = useMemo(() => data?.questions ?? [], [data]);
  const counts = bankCounts(questions);
  const published = data?.bank?.status === "published";
  const publishable = canPublish(counts);
  const highPending = highConfidencePending(questions);
  const totalPages = Math.max(1, Math.ceil(questions.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const pageStart = (current - 1) * PAGE_SIZE;
  const pageQuestions = useMemo(
    () => questions.slice(pageStart, pageStart + PAGE_SIZE),
    [questions, pageStart],
  );

  async function act(task: () => Promise<void>, done?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await task();
      if (done) toast.success(done);
    } catch (e) {
      toastDataError(e);
    } finally {
      await reload();
      onChanged();
      setBusy(false);
    }
  }

  /** ИИ: ответы для вопросов без ключа (после импорта или по кнопке). */
  async function runAnswers() {
    const fresh = await bankApi.load(exam.id);
    let todo = fresh.questions.filter((q) => q.correct === null);
    if (!todo.length) return;
    // Дневной лимит учреждения: сколько осталось — столько и отправляем
    const left = await bankSettingsApi.aiLeft();
    if (left) {
      setAiLeft(left.remaining);
      if (left.remaining <= 0) {
        toast.error(tr("common.exam_bank.ai_daily_limit", { n: left.limit }));
        return;
      }
      if (left.remaining < todo.length) {
        toast(tr("common.exam_bank.ai_partial", { n: left.remaining, total: todo.length }));
        todo = todo.slice(0, left.remaining);
      }
    }
    const abort = new AbortController();
    const current = new Map(fresh.questions.map((q) => [q.id, q]));
    setJob({ kind: "answers", progress: { done: 0, total: todo.length }, abort });
    try {
      await findAnswersJob({
        examId: exam.id,
        questions: todo.map((q) => ({ id: q.id, text: q.text, options: q.options })),
        signal: abort.signal,
        onProgress: (progress) => {
          if (typeof progress.remaining === "number") setAiLeft(progress.remaining);
          setJob((j) => (j ? { ...j, progress } : j));
        },
        onBatch: async (answers) => {
          await bankApi.saveAiAnswers(exam.id, answers, current);
          await reload();
        },
      });
      if (!abort.signal.aborted) toast.success(tr("common.exam_bank.ai_answers_done"));
      else toast(tr("common.exam_bank.ai_cancelled"));
    } catch (e) {
      aiError(e);
    } finally {
      setJob(null);
      await reload();
      onChanged();
    }
  }

  /** ИИ: «Умный разбор» исходного текста, каждая пачка — сразу в черновик. */
  async function runSmart(text: string, replace: boolean) {
    const abort = new AbortController();
    setJob({ kind: "smart", progress: { done: 0, total: 1 }, abort });
    let first = replace;
    let existing = replace ? [] : questions.map((q) => q.text);
    try {
      const res = await smartParseJob({
        examId: exam.id,
        text,
        signal: abort.signal,
        onProgress: (progress) => {
          if (typeof progress.remaining === "number") setAiLeft(progress.remaining);
          setJob((j) => (j ? { ...j, progress } : j));
        },
        onBatch: async (found) => {
          // Дубли и предел банка — как при обычном импорте
          const { items } = finishImport(
            found.map((q, i) => ({ line: i + 1, question: q, errors: [], noAnswer: q.correct === null })),
            existing,
            settings.maxQuestions - existing.length,
          );
          const drafts = items.filter((i) => !i.errors.length).map((i) => i.question);
          if (!drafts.length && !first) return;
          await bankApi.import(exam.id, drafts, first);
          first = false;
          existing = [...existing, ...drafts.map((d) => d.text)];
          await reload();
        },
      });
      if (!abort.signal.aborted)
        toast.success(tr("common.exam_bank.smart_done", { n: res.questions }));
      else toast(tr("common.exam_bank.ai_cancelled"));
    } catch (e) {
      aiError(e);
    } finally {
      setJob(null);
      await reload();
      onChanged();
    }
  }

  function aiError(e: unknown) {
    if (e instanceof BankAiError && e.code === "cancelled") toast(tr("common.exam_bank.ai_cancelled"));
    else if (e instanceof BankAiError) toast.error(e.message);
    else toastDataError(e);
  }

  /**
   * Запись вопросов порциями с прогрессом. Обрыв или отмена — «Продолжить
   * импорт» с оставшихся (сделанное уже в черновике).
   */
  async function importDrafts(
    drafts: BankQuestionDraft[],
    replace: boolean,
    findAnswers: boolean,
    offset = 0,
    total = drafts.length,
  ) {
    const abort = new AbortController();
    setResume(null);
    setJob({ kind: "import", progress: { done: offset, total }, abort });
    let ok = false;
    try {
      const res = await bankApi.importChunked(exam.id, drafts, {
        replace,
        signal: abort.signal,
        onProgress: (done) =>
          setJob((j) => (j ? { ...j, progress: { done: offset + done, total } } : j)),
      });
      if (res.done < drafts.length) {
        setResume({ drafts: drafts.slice(res.done), done: offset + res.done, total, findAnswers });
        toast(tr("common.exam_bank.import_paused", { done: offset + res.done, total }));
      } else {
        ok = true;
        toast.success(tr("common.exam_bank.imported", { n: total }));
      }
    } catch (e) {
      if (e instanceof BankImportError) {
        setResume({ drafts: drafts.slice(e.done), done: offset + e.done, total, findAnswers });
        toastDataError(e.cause);
      } else toastDataError(e);
    } finally {
      setJob(null);
      await reload();
      onChanged();
    }
    if (ok && findAnswers) await runAnswers();
  }

  /** Продолжить импорт: что уже записалось (ответ потерялся в сети) — пропускаем. */
  async function continueImport() {
    if (!resume) return;
    const fresh = await bankApi.load(exam.id).catch(() => null);
    const existing = fresh?.questions.map((q) => q.text) ?? [];
    const rest = markDuplicates(
      resume.drafts.map((question, i) => ({ line: i + 1, question, errors: [], noAnswer: false })),
      existing,
    )
      .filter((i) => !i.errors.length)
      .map((i) => i.question);
    const skipped = resume.drafts.length - rest.length;
    await importDrafts(rest, false, resume.findAnswers, resume.done + skipped, resume.total);
  }

  function onChoose(choice: ImportChoice) {
    const replace = importing?.replace ?? false;
    setImporting(null);
    if (choice.kind === "smart") {
      void runSmart(choice.text, replace);
      return;
    }
    void importDrafts(choice.drafts, replace, choice.findAnswers);
  }

  const running = !!job;
  const disabled = busy || running;

  return (
    <Modal title={tr("common.exam_bank.title")} onClose={onClose} screen closeOnBackdrop={false}>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{exam.subject}</h2>
          <p className="text-sm text-blk-muted">
            {exam.group} · {examDayTitle(exam.date)}, {exam.startsAt}
          </p>
          <ShuffleSwitch exam={exam} />
        </header>

        <div className="flex flex-wrap items-center gap-2">
          {data?.bank && (
            <StatusBadge tone={published ? "success" : "neutral"} dot>
              {published ? tr("common.exam_bank.status_published") : tr("common.exam_bank.status_draft")}
            </StatusBadge>
          )}
          <p data-bank-counts className="text-sm" role="status">
            {tr("common.exam_bank.counts", {
              total: counts.total,
              noAnswer: counts.noAnswer,
              pending: counts.pending,
            })}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setImporting({ mode: "file", replace: false })}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <FileUp aria-hidden className="size-4" />
            {tr("common.exam_bank.upload_file")}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setImporting({ mode: "text", replace: false })}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <ClipboardPaste aria-hidden className="size-4" />
            {tr("common.exam_bank.paste_text")}
          </button>
          <button
            type="button"
            onClick={() =>
              download(
                new Blob([BANK_TEMPLATE_TXT.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" }),
                tr("common.exam_bank.template_file", { ext: "txt" }),
              )
            }
            className={secondaryButtonClass}
          >
            <Download aria-hidden className="size-4" />
            {tr("common.exam_bank.template_txt")}
          </button>
          <button
            type="button"
            onClick={() =>
              download(
                new Blob([bankTemplateCsv()], { type: "text/csv;charset=utf-8" }),
                tr("common.exam_bank.template_file", { ext: "csv" }),
              )
            }
            className={secondaryButtonClass}
          >
            <Download aria-hidden className="size-4" />
            {tr("common.exam_bank.template_csv")}
          </button>
          <button
            type="button"
            onClick={() =>
              download(
                new Blob([BANK_TEMPLATE_PLATONUS.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" }),
                tr("common.exam_bank.template_file", { ext: "platonus.txt" }),
              )
            }
            className={secondaryButtonClass}
          >
            <Download aria-hidden className="size-4" />
            {tr("common.exam_bank.template_platonus")}
          </button>
          <button
            type="button"
            disabled={disabled || counts.total >= settings.maxQuestions}
            onClick={() => setEditing("new")}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <Plus aria-hidden className="size-4" />
            {tr("common.exam_bank.add_question")}
          </button>
          {ai && counts.noAnswer > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void runAnswers()}
              className={`${secondaryButtonClass} disabled:opacity-50`}
            >
              <Sparkles aria-hidden className="size-4" />
              {tr("common.exam_bank.find_answers", { n: counts.noAnswer })}
            </button>
          )}
        </div>
        {ai && aiLeft !== null && (
          <p data-ai-left className="text-sm text-blk-muted">
            {tr("common.exam_bank.ai_left", { n: aiLeft })}
          </p>
        )}

        {resume && !job && (
          <div
            data-import-resume
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/30 bg-amber-300/5 p-3.5 text-sm"
          >
            <span>{tr("common.exam_bank.import_interrupted", { done: resume.done, total: resume.total })}</span>
            <span className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setResume(null)} className={secondaryButtonClass}>
                {tr("common.modal.otmena")}
              </button>
              <button
                type="button"
                onClick={() => void continueImport()}
                className={primaryButtonClass}
              >
                {tr("common.exam_bank.import_continue", { n: resume.drafts.length })}
              </button>
            </span>
          </div>
        )}

        {job && (
          <div className="flex flex-col gap-2 rounded-2xl border border-blk-border bg-(--blk-surface) p-3.5" aria-live="polite">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2">
                <LoaderCircle aria-hidden className="size-4 animate-spin" />
                {job.kind === "answers"
                  ? tr("common.exam_bank.job_answers", job.progress)
                  : job.kind === "import"
                    ? tr("common.exam_bank.job_import", job.progress)
                    : tr("common.exam_bank.job_smart", job.progress)}
              </span>
              <button
                type="button"
                onClick={() => job.abort.abort()}
                className="min-h-10 rounded-xl px-3 text-sm text-[#ff8fae] hover:bg-[#ff5c8a]/10"
              >
                {tr("common.exam_bank.cancel_job")}
              </button>
            </div>
            <div
              role="progressbar"
              aria-label={tr("common.exam_bank.job_progress")}
              aria-valuemin={0}
              aria-valuemax={job.progress.total}
              aria-valuenow={job.progress.done}
              className="g-bar"
            >
              <i style={{ width: `${job.progress.total ? Math.round((job.progress.done * 100) / job.progress.total) : 0}%` }} />
            </div>
          </div>
        )}

        {highPending.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/30 bg-amber-300/5 p-3.5 text-sm">
            <span>{tr("common.exam_bank.pending_hint", { n: counts.pending })}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void act(
                  () => bankApi.confirm(exam.id, highPending.map((q) => q.id)),
                  tr("common.exam_bank.confirmed_n", { n: highPending.length }),
                )
              }
              className={`${secondaryButtonClass} disabled:opacity-50`}
            >
              <Check aria-hidden className="size-4" />
              {tr("common.exam_bank.confirm_high", { n: highPending.length })}
            </button>
          </div>
        )}

        {!data && !loadError ? (
          <div aria-busy className="flex flex-col gap-3">
            <GlassSkeleton className="h-24 rounded-2xl" />
            <GlassSkeleton className="h-24 rounded-2xl" />
          </div>
        ) : loadError ? (
          <EmptyState text={loadError} />
        ) : !questions.length ? (
          <EmptyState text={tr("common.exam_bank.empty")} />
        ) : (
          <div className="flex flex-col gap-3">
          <ol className="flex flex-col gap-3">
            {pageQuestions.map((q, i) => (
              <QuestionCard
                key={q.id}
                n={pageStart + i + 1}
                q={q}
                disabled={disabled}
                onConfirm={() => void act(() => bankApi.confirm(exam.id, [q.id]))}
                onEdit={() => setEditing(q)}
                onDelete={() => setDeleting(q)}
              />
            ))}
          </ol>
          {questions.length > PAGE_SIZE && (
            <Pagination
              page={current}
              totalPages={totalPages}
              rangeStart={pageStart + 1}
              rangeEnd={pageStart + pageQuestions.length}
              total={questions.length}
              onPageChange={setPage}
            />
          )}
          </div>
        )}
      </div>

      <div className="g-dock flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {data?.bank && questions.length > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setConfirmReplace(true)}
              className={`${secondaryButtonClass} disabled:opacity-50`}
            >
              <Replace aria-hidden className="size-4" />
              {tr("common.exam_bank.replace_all")}
            </button>
          )}
        </div>
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          {published ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                data?.bank &&
                void act(
                  () => bankApi.setStatus(exam.id, data.bank!.id, "draft"),
                  tr("common.exam_bank.unpublished"),
                )
              }
              className={`${secondaryButtonClass} justify-center disabled:opacity-50`}
            >
              <EyeOff aria-hidden className="size-4" />
              {tr("common.exam_bank.unpublish")}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={disabled || !publishable || !data?.bank}
                aria-describedby="bank-publish-hint"
                onClick={() =>
                  data?.bank &&
                  void act(
                    () => bankApi.setStatus(exam.id, data.bank!.id, "published"),
                    tr("common.exam_bank.published"),
                  )
                }
                className={`${primaryButtonClass} min-h-11 justify-center disabled:opacity-50`}
              >
                <Send aria-hidden className="size-4" />
                {tr("common.exam_bank.publish")}
              </button>
              {!publishable && (
                <p id="bank-publish-hint" className="text-sm text-blk-muted sm:text-right">
                  {!counts.total
                    ? tr("common.exam_bank.publish_need_questions")
                    : tr("common.exam_bank.publish_left", {
                        noAnswer: counts.noAnswer,
                        pending: counts.pending,
                      })}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      {importing && (
        <BankImportModal
          mode={importing.mode}
          replace={importing.replace}
          existing={importing.replace ? [] : questions.map((q) => q.text)}
          room={importing.replace ? settings.maxQuestions : settings.maxQuestions - questions.length}
          settings={settings}
          aiAvailable={ai}
          onClose={() => setImporting(null)}
          onChoose={onChoose}
        />
      )}
      {confirmReplace && (
        <Modal title={tr("common.exam_bank.replace_all")} onClose={() => setConfirmReplace(false)}>
          <div className="flex flex-col gap-4 px-6 py-5">
            <p className="text-sm">{tr("common.exam_bank.replace_confirm", { n: questions.length })}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setConfirmReplace(false)} className={secondaryButtonClass}>
                {tr("common.modal.otmena")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmReplace(false);
                  setImporting({ mode: "file", replace: true });
                }}
                className={secondaryButtonClass}
              >
                <FileUp aria-hidden className="size-4" />
                {tr("common.exam_bank.upload_file")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmReplace(false);
                  setImporting({ mode: "text", replace: true });
                }}
                className={secondaryButtonClass}
              >
                <ClipboardPaste aria-hidden className="size-4" />
                {tr("common.exam_bank.paste_text")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {editing && (
        <BankQuestionForm
          question={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (draft) => {
            try {
              if (editing === "new") await bankApi.import(exam.id, [draft]);
              else await bankApi.update(exam.id, editing.id, draft);
              toast.success(tr("common.exam_bank.saved"));
              setEditing(null);
              await reload();
              onChanged();
            } catch (e) {
              toastDataError(e);
            }
          }}
        />
      )}
      {deleting && (
        <Modal title={tr("common.exam_bank.delete_title")} onClose={() => setDeleting(null)}>
          <div className="flex flex-col gap-4 px-6 py-5">
            <p className="text-sm [overflow-wrap:anywhere]">
              {tr("common.exam_bank.delete_confirm", { text: deleting.text.slice(0, 120) })}
            </p>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setDeleting(null)} className={secondaryButtonClass}>
                {tr("common.modal.otmena")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const q = deleting;
                  setDeleting(null);
                  void act(() => bankApi.remove(exam.id, q.id), tr("common.exam_bank.deleted"));
                }}
                className="flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-(--blk-on-accent) disabled:opacity-60"
              >
                {tr("common.exams.delete")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

/**
 * «Перемешивать варианты» экзамена (по умолчанию да): порядок вопросов и
 * вариантов в каждой попытке студента свой. Вопросы с «Все перечисленное» и
 * т. п. не перемешиваются никогда (lib/exams/shuffle.ts).
 */
function ShuffleSwitch({ exam }: { exam: Exam }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let alive = true;
    void examsApi.shuffleOptions(exam).then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, [exam]);
  if (on === null) return null;
  async function toggle() {
    const next = !on;
    setPending(true);
    try {
      await examsApi.setShuffleOptions(exam, next);
      setOn(next);
      toast.success(next ? tr("common.exam_bank.shuffle_on_saved") : tr("common.exam_bank.shuffle_off_saved"));
    } catch (e) {
      toastDataError(e);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="mt-2 flex items-start justify-between gap-4 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-3">
      <div className="min-w-0">
        <p id="bank-shuffle-label" className="text-sm font-medium">
          {tr("common.exam_bank.shuffle")}
        </p>
        <p className="mt-0.5 text-sm text-blk-muted">{tr("common.exam_bank.shuffle_hint")}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="bank-shuffle-label"
        disabled={pending}
        onClick={() => void toggle()}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
          on ? "border-blk-accent/60 bg-blk-accent" : "border-blk-border bg-(--blk-surface-2)"
        }`}
      >
        <span
          className={`inline-block size-4.5 rounded-full bg-white shadow transition-transform ${
            on ? "translate-x-5.5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

/** Вопрос в списке: варианты (правильный — зелёным), бейджи ИИ, действия. */
function QuestionCard({
  n,
  q,
  disabled,
  onConfirm,
  onEdit,
  onDelete,
}: {
  n: number;
  q: BankQuestion;
  disabled: boolean;
  onConfirm: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const pending = isPendingAi(q);
  const unsure = q.answerSource === "ai" && q.correct === null;
  const border = pending
    ? q.aiConfidence === "high"
      ? "border-blk-border"
      : q.aiConfidence === "medium"
        ? "border-amber-300/50"
        : "border-[#ff5c8a]/50"
    : q.correct === null
      ? "border-amber-300/40"
      : "border-blk-border";
  return (
    <li
      data-question={q.id}
      data-pending={pending ? q.aiConfidence : undefined}
      className={`flex flex-col gap-2 rounded-2xl border bg-(--blk-surface) p-3.5 ${border}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
          <span className="mr-1.5 text-blk-muted tabular-nums">{n}.</span>
          {q.text}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {q.correct === null && (
            <StatusBadge tone="warning">
              {unsure ? tr("common.exam_bank.ai_unsure") : tr("common.exam_bank.no_answer")}
            </StatusBadge>
          )}
          {pending && q.aiConfidence && (
            <StatusBadge tone={CONFIDENCE_TONE[q.aiConfidence]}>
              <Sparkles aria-hidden className="size-3.5" />
              {tr("common.exam_bank.ai_suggested", {
                level: tr(`common.exam_bank.confidence_${q.aiConfidence}`),
              })}
            </StatusBadge>
          )}
        </div>
      </div>
      <ol className="flex flex-col gap-1 text-sm">
        {q.options.map((o, k) => (
          <li
            key={k}
            className={`[overflow-wrap:anywhere] ${k === q.correct ? "font-semibold text-(--g-online)" : "text-[#c9c9cf]"}`}
          >
            {letter(k)}) {o}
            {k === q.correct && <span className="sr-only"> — {tr("common.exam_bank.correct_sr")}</span>}
          </li>
        ))}
      </ol>
      {(q.topic || q.explanation) && (
        <div className="flex flex-col gap-0.5 text-sm text-blk-muted">
          {q.topic && <span>{tr("common.exam_bank.topic_label", { topic: q.topic })}</span>}
          {q.explanation && (
            <span className="[overflow-wrap:anywhere]">
              {tr("common.exam_bank.explanation_label", { text: q.explanation })}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {pending && (
          <button
            type="button"
            disabled={disabled}
            onClick={onConfirm}
            className="flex min-h-9 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 text-sm font-medium text-blk-accent hover:bg-blk-accent/25 disabled:opacity-50"
          >
            <Check aria-hidden className="size-4" />
            {tr("common.exam_bank.confirm")}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onEdit}
          aria-label={tr("common.exam_bank.edit_n", { n })}
          className="flex min-h-9 items-center gap-1.5 rounded-xl border border-blk-border px-3 text-sm text-[#c9c9cf] hover:bg-(--blk-surface-2) disabled:opacity-50"
        >
          <Pencil aria-hidden className="size-3.5" />
          {pending || q.correct === null ? tr("common.exam_bank.change_answer") : tr("common.exams.edit")}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onDelete}
          aria-label={tr("common.exam_bank.delete_n", { n })}
          className="flex min-h-9 items-center gap-1.5 rounded-xl border border-blk-border px-3 text-sm text-[#ff8fae] hover:bg-[#ff5c8a]/10 disabled:opacity-50"
        >
          <Trash2 aria-hidden className="size-3.5" />
          {tr("common.exams.delete")}
        </button>
      </div>
    </li>
  );
}
