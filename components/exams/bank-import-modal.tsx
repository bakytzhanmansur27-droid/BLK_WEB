"use client";

import { CircleAlert, FileUp, Sparkles, Wand2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import { Pagination } from "@/components/glass/pagination";
import { StatusBadge } from "@/components/glass/status-badge";
import {
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  BANK_FILE_ACCEPT,
  BankFileError,
  finishImport,
  hasSeveralCorrect,
  importSummary,
  issueText,
  readBankFile,
  type BankQuestionDraft,
  type BankSettings,
  type BankSource,
} from "@/lib/exams/bank-import";
import { parseBank } from "@/lib/exams/bank-parse";
import { tr } from "@/lib/i18n";

const letter = (i: number) => String.fromCharCode(65 + i);

/** Таблица → текст для «Умного разбора»: строка листа — строка текста. */
const sourceText = (s: BankSource) =>
  s.kind === "text" ? s.text : s.rows.map((r) => r.filter(Boolean).join(" | ")).join("\n");

type PreviewFilter = "all" | "errors" | "noAnswer" | "several";

/** Строк предпросмотра на странице (счётчики — по всем). */
const PREVIEW_PAGE = 200;

export type ImportChoice =
  | { kind: "import"; drafts: BankQuestionDraft[]; findAnswers: boolean }
  | { kind: "smart"; text: string };

/**
 * «Загрузить файл» / «Вставить текст»: разбор без ИИ и предпросмотр —
 * вопросы, ошибки по строкам (красным), «ответ не указан». Дальше выбор:
 * «Импортировать», «Найти ответы с помощью ИИ» (импорт + ИИ для вопросов
 * без ключа), «Умный разбор» (ИИ разбирает исходный текст), «Отмена».
 */
export function BankImportModal({
  mode,
  replace,
  existing,
  room,
  settings,
  aiAvailable,
  onClose,
  onChoose,
}: {
  /** Настройки учреждения: размер файла и число вопросов */
  settings: BankSettings;
  mode: "file" | "text";
  /** Заменить материалы целиком (подтверждено раньше) */
  replace: boolean;
  /** Тексты вопросов банка — для дублей (при замене — пусто) */
  existing: string[];
  /** Сколько вопросов ещё помещается в банк */
  room: number;
  aiAvailable: boolean;
  onClose: () => void;
  onChoose: (choice: ImportChoice) => void;
}) {
  const [text, setText] = useState("");
  const [source, setSource] = useState<BankSource | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const current = useMemo<BankSource | null>(
    () => (mode === "text" ? (text.trim() ? { kind: "text", text } : null) : source),
    [mode, text, source],
  );
  const parsed = useMemo(() => {
    if (!current) return null;
    const { format, items } = parseBank(current);
    return { format, ...finishImport(items, existing, room) };
  }, [current, existing, room]);
  const summary = useMemo(() => (parsed ? importSummary(parsed.items) : null), [parsed]);
  const valid = useMemo(() => parsed?.items.filter((i) => !i.errors.length) ?? [], [parsed]);
  const [filter, setFilter] = useState<PreviewFilter>("all");
  const [page, setPage] = useState(1);
  const rows = useMemo(() => {
    const items = parsed?.items ?? [];
    if (filter === "errors") return items.filter((i) => i.errors.length && !hasSeveralCorrect(i));
    if (filter === "noAnswer") return items.filter((i) => !i.errors.length && i.noAnswer);
    if (filter === "several") return items.filter(hasSeveralCorrect);
    return items;
  }, [parsed, filter]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PREVIEW_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PREVIEW_PAGE;
  const pageRows = rows.slice(pageStart, pageStart + PREVIEW_PAGE);
  const filters: { id: PreviewFilter; label: string; n: number }[] = summary
    ? [
        { id: "all", label: tr("common.exam_bank.filter_all"), n: summary.total },
        { id: "errors", label: tr("common.exam_bank.filter_errors"), n: summary.errors },
        { id: "noAnswer", label: tr("common.exam_bank.filter_no_answer"), n: summary.noAnswer },
        { id: "several", label: tr("common.exam_bank.filter_several"), n: summary.several },
      ]
    : [];

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setFileError("");
    setReading(true);
    setFileName(file.name);
    try {
      setSource(await readBankFile(file, settings.maxFileMb));
    } catch (e) {
      setSource(null);
      setFileError(
        e instanceof BankFileError || e instanceof Error ? e.message : tr("common.exam_bank.err_file_type"),
      );
    } finally {
      setReading(false);
    }
  }

  return (
    <Modal
      title={
        replace
          ? tr("common.exam_bank.replace_title")
          : mode === "file"
            ? tr("common.exam_bank.upload_file")
            : tr("common.exam_bank.paste_text")
      }
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <div className="flex flex-col gap-4 px-6 py-5">
        {mode === "file" ? (
          <div className="flex flex-col gap-2">
            <input
              ref={inputRef}
              type="file"
              accept={BANK_FILE_ACCEPT}
              className="sr-only"
              aria-label={tr("common.exam_bank.upload_file")}
              onChange={(e) => void pickFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className={`${secondaryButtonClass} w-fit`}
            >
              <FileUp aria-hidden className="size-4" />
              {fileName || tr("common.exam_bank.choose_file")}
            </button>
            <p className="text-sm text-blk-muted">
              {tr("common.exam_bank.file_hint", {
                mb: settings.maxFileMb,
                n: settings.maxQuestions,
              })}
            </p>
            {reading && <p className="text-sm text-blk-muted">{tr("common.exams.loading")}</p>}
            {fileError && (
              <p role="alert" data-selectable className="text-sm text-[#ff8fae]">
                {fileError}
              </p>
            )}
          </div>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">{tr("common.exam_bank.paste_label")}</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              placeholder={tr("common.exam_bank.paste_placeholder")}
              className={`${fieldClass} font-mono text-sm`}
            />
          </label>
        )}

        {summary && parsed && (
          <div role="status" className="flex flex-col gap-1 text-sm">
            {parsed.format === "platonus" && (
              <p data-bank-format="platonus" className="text-blk-muted">
                {tr("common.exam_bank.format_platonus")}
              </p>
            )}
            <p>
              {tr("common.exam_bank.preview_summary", {
                total: summary.total,
                valid: summary.valid,
                errors: summary.errors,
                noAnswer: summary.noAnswer,
              })}
              {parsed.truncated && ` ${tr("common.exam_bank.preview_truncated", { n: room })}`}
            </p>
            {summary.several > 0 && (
              <p className="text-amber-300">
                {tr("common.exam_bank.preview_several", { n: summary.several })}
              </p>
            )}
            {summary.media > 0 && (
              <p className="text-amber-300">
                {tr("common.exam_bank.preview_media", { n: summary.media })}
              </p>
            )}
          </div>
        )}

        {parsed && parsed.items.length > 0 && (
          <GlassTabs label={tr("common.exam_bank.filter_label")}>
            {filters.map((f) => (
              <GlassTab
                key={f.id}
                active={filter === f.id}
                disabled={!f.n && f.id !== "all"}
                onClick={() => {
                  setFilter(f.id);
                  setPage(1);
                }}
              >
                {f.label} · {f.n}
              </GlassTab>
            ))}
          </GlassTabs>
        )}

        {parsed && parsed.items.length > 0 && (
          <div className="max-h-[50vh] overflow-auto rounded-2xl border border-blk-border" data-bank-preview>
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-(--blk-surface-2) text-[13px] text-[#c9c9cf]">
                <tr>
                  <th className="px-3 py-2 font-medium">{tr("common.exam_bank.col_line")}</th>
                  <th className="px-3 py-2 font-medium">{tr("common.exam_bank.col_question")}</th>
                  <th className="px-3 py-2 font-medium">{tr("common.exam_bank.col_options")}</th>
                  <th className="px-3 py-2 font-medium">{tr("common.exam_bank.col_status")}</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((item, i) => (
                  <tr
                    key={`${item.line}-${pageStart + i}`}
                    data-row-error={item.errors.length ? "" : undefined}
                    className={`border-t border-blk-border align-top ${item.errors.length ? "bg-[#ff5c8a]/8" : ""}`}
                  >
                    <td className="px-3 py-2 text-blk-muted tabular-nums">{item.line}</td>
                    <td className="max-w-[28rem] px-3 py-2 [overflow-wrap:anywhere]">
                      {item.question.text || "—"}
                      {item.question.topic && (
                        <div className="mt-1 text-[13px] text-blk-muted">
                          {tr("common.exam_bank.topic_label", { topic: item.question.topic })}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 [overflow-wrap:anywhere]">
                      <ol className="flex flex-col gap-0.5">
                        {item.question.options.map((o, k) => (
                          <li
                            key={k}
                            className={k === item.question.correct ? "font-semibold text-(--g-online)" : "text-[#c9c9cf]"}
                          >
                            {letter(k)}) {o}
                          </li>
                        ))}
                      </ol>
                    </td>
                    <td className="px-3 py-2">
                      {item.errors.length ? (
                        <ul data-selectable className="flex flex-col gap-0.5 text-[#ff8fae]">
                          {item.errors.map((e, k) => (
                            <li key={k} className="flex items-start gap-1">
                              <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                              {issueText(e)}
                            </li>
                          ))}
                        </ul>
                      ) : item.noAnswer ? (
                        <StatusBadge tone="warning">{tr("common.exam_bank.no_answer")}</StatusBadge>
                      ) : (
                        <StatusBadge tone="success">{tr("common.exam_bank.ok")}</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > PREVIEW_PAGE && (
              <Pagination
                page={currentPage}
                totalPages={totalPages}
                rangeStart={pageStart + 1}
                rangeEnd={pageStart + pageRows.length}
                total={rows.length}
                onPageChange={setPage}
              />
            )}
          </div>
        )}

        {parsed && !parsed.items.length && (
          <p className="text-sm text-blk-muted">{tr("common.exam_bank.preview_empty")}</p>
        )}
        {!aiAvailable && current && (
          <p className="text-sm text-blk-muted">{tr("common.exam_bank.ai_off_hint")}</p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-blk-border px-6 py-4">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          {tr("common.modal.otmena")}
        </button>
        {aiAvailable && current && (
          <button
            type="button"
            onClick={() => onChoose({ kind: "smart", text: sourceText(current) })}
            className={secondaryButtonClass}
          >
            <Wand2 aria-hidden className="size-4" />
            {tr("common.exam_bank.smart_parse")}
          </button>
        )}
        {aiAvailable && (
          <button
            type="button"
            disabled={!summary?.noAnswer}
            onClick={() =>
              onChoose({ kind: "import", drafts: valid.map((v) => v.question), findAnswers: true })
            }
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <Sparkles aria-hidden className="size-4" />
            {tr("common.exam_bank.import_find_answers")}
          </button>
        )}
        <button
          type="button"
          disabled={!valid.length}
          onClick={() =>
            onChoose({ kind: "import", drafts: valid.map((v) => v.question), findAnswers: false })
          }
          className={`${primaryButtonClass} disabled:opacity-50`}
        >
          {tr("common.exam_bank.import_n", { n: valid.length })}
        </button>
      </div>
    </Modal>
  );
}
