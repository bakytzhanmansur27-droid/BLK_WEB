"use client";

import { Paperclip, Send, X } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  fileExtension,
  formatSize,
  SUBMISSION_ANSWER_MAX,
  type SolutionInput,
} from "@/lib/data";
import { ACCEPTED_SOLUTIONS, MAX_SOLUTION_MB, type Assignment } from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Сдача решения: текст ответа и/или файл. Пересдача (на доработке или ещё
 * не проверено) — с прежним текстом; прежний файл остаётся, пока его не
 * заменили или не убрали. compact — мобильная карточка.
 */
export function SolutionForm({
  a,
  onSubmit,
  onCancel,
  compact = false,
  disabled = false,
}: {
  a: Assignment;
  onSubmit: (input: SolutionInput) => Promise<boolean>;
  /** Есть — кнопка «Отмена» (форма пересдачи открыта по нажатию) */
  onCancel?: () => void;
  compact?: boolean;
  /** Предпросмотр преподавателя: поле и кнопки видны, но неактивны */
  disabled?: boolean;
}) {
  const textId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [answer, setAnswer] = useState(a.answer);
  const [file, setFile] = useState<File | null>(null);
  // Прежний файл сдачи — оставить, пока не заменили или не убрали
  const [keep, setKeep] = useState(!!a.file);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!ACCEPTED_SOLUTIONS.includes(fileExtension(f.name)))
      return setError(
        tr("common.course_solution_form.format_ne_podhodit_dopustimy", { join: ACCEPTED_SOLUTIONS.join(", ") }),
      );
    if (f.size > MAX_SOLUTION_MB * 1024 * 1024)
      return setError(tr("common.course_solution_form.fayl_bolshe_mb", { MAX_SOLUTION_MB }));
    setError(null);
    setFile(f);
    setKeep(false);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (disabled) return;
    const input: SolutionInput = {
      file: file ?? (keep ? "keep" : null),
      answer,
    };
    if (!file && !keep && !answer.trim())
      return setError(tr("common.course_solution_form.napishite_otvet_ili_prikrepite_fayl"));
    setError(null);
    setPending(true);
    const ok = await onSubmit(input);
    setPending(false);
    if (ok) {
      setFile(null);
      onCancel?.();
    }
  }

  const text = "text-sm";
  const chosen = file ?? (keep && a.file ? { name: a.file, size: null } : null);
  const attachLabel = valueLabel(
    chosen
      ? tr("common.course_solution_form.zamenit_fayl")
      : tr("common.course_solution_form.prikrepit_fayl"),
  );
  const submitLabel = valueLabel(
    a.returned || a.status === "На проверке"
      ? tr("common.course_solution_form.sdat_zanovo")
      : tr("common.course_solution_form.sdat"),
  );
  /** Кнопка пары: высота 44 px, без переноса текста */
  const pair = "h-11 min-w-0 justify-center whitespace-nowrap";

  return (
    <form
      onSubmit={send}
      noValidate
      aria-label={tr("common.course_solution_form.sdacha", { title: a.title })}
      className={`flex flex-col gap-2.5 ${compact ? "mt-3" : "mt-4"}`}
    >
      <label htmlFor={textId} className="sr-only">
        {tr("common.course_use_solution_upload.otvet")}
      </label>
      <textarea
        id={textId}
        rows={compact ? 3 : 4}
        value={answer}
        maxLength={SUBMISSION_ANSWER_MAX}
        disabled={disabled}
        onChange={(e) => {
          setAnswer(e.target.value);
          setError(null);
        }}
        placeholder={tr("common.course_solution_form.otvet_tekstom_neobyazatelno_esli_est")}
        className={`w-full resize-y rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 ${text} text-blk-text outline-none placeholder:text-blk-muted focus:border-blk-accent/60 disabled:cursor-not-allowed disabled:opacity-60`}
      />
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_SOLUTIONS.join(",")}
        aria-label={tr("common.course_solution_form.fayl_resheniya", { title: a.title })}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {chosen ? (
        <div
          className={`flex items-center gap-2 rounded-xl border border-blk-border bg-(--blk-surface) px-3 py-2 ${text}`}
        >
          <Paperclip className="size-4 shrink-0 text-blk-accent" />
          <span className="min-w-0 flex-1 truncate">{chosen.name}</span>
          <span className="shrink-0 text-blk-muted">
            {chosen.size === null ? tr("common.course_solution_form.prezhniy_fayl") : formatSize(chosen.size)}
          </span>
          <button
            type="button"
            aria-label={tr("common.course_solution_form.ubrat_fayl", { name: chosen.name })}
            onClick={() => {
              setFile(null);
              setKeep(false);
            }}
            className="rounded-lg p-1 text-blk-muted hover:text-[#ff8fae]"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}
      {error && (
        <p data-selectable className={`${text} text-[#ff8fae]`}>
          {error}
        </p>
      )}
      {/* Пара «Прикрепить файл» / «Сдать»: поровну, одной высоты (44 px), текст
          в одну строку; узкая карточка (< 380 px) — «Файл» со скрепкой */}
      <div className={`@container ${compact ? "" : "sm:max-w-md"}`}>
        <div className="grid grid-cols-2 gap-2" data-solution-actions>
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            aria-label={attachLabel}
            className={`${secondaryButtonClass} ${pair}`}
          >
            <Paperclip className="size-4 shrink-0" />
            <span className="hidden truncate @min-[380px]:inline">{attachLabel}</span>
            <span className="truncate @min-[380px]:hidden">
              {tr("common.course_solution_form.fayl_short")}
            </span>
          </button>
          <button
            type="submit"
            disabled={pending || disabled}
            aria-label={submitLabel}
            className={`${primaryButtonClass} ${pair} disabled:cursor-wait disabled:opacity-70`}
          >
            <Send className="size-4 shrink-0" />
            <span className="hidden truncate @min-[380px]:inline">{submitLabel}</span>
            <span className="truncate @min-[380px]:hidden">
              {valueLabel(tr("common.course_solution_form.sdat"))}
            </span>
          </button>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className={`${secondaryButtonClass} ${pair} col-span-2`}
            >
              {tr("common.modal.otmena")}
            </button>
          )}
        </div>
        {!compact && (
          <p className="mt-2 text-xs text-blk-muted">
            {tr("common.course_solution_form.fayl_do_mb", { MAX_SOLUTION_MB })}
          </p>
        )}
      </div>
    </form>
  );
}
