"use client";

import {
  CircleCheck,
  CircleX,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  MailCheck,
  MailWarning,
} from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  inviteText,
  peopleLabel,
  PREVIEW_COLUMNS,
  validateImport,
  type ImportKind,
  type ImportReport,
  type RawRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { downloadErrors } from "./templates";

type Filter = "all" | "errors";

/** «1 строку», «3 строки», «25 строк». */
function rowsLabel(n: number) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} строку`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} строки`;
  return `${n} строк`;
}

/**
 * Импорт из файла: предпросмотр с проверкой каждой строки → запись и
 * приглашения → отчёт (добавлено / пропущено / причины).
 */
export function ImportModal({
  kind,
  fileName,
  rows,
  onClose,
}: {
  kind: ImportKind;
  fileName: string;
  rows: RawRow[];
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const [filter, setFilter] = useState<Filter>("all");
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);

  // Проверка по текущим данным; сервер повторит её перед записью
  const checked = report ? [] : validateImport(db, kind, rows);
  const ready = checked.filter((r) => r.input).length;
  const withErrors = checked.length - ready;
  const visible =
    filter === "errors" ? checked.filter((r) => r.errors.length) : checked;
  const columns = PREVIEW_COLUMNS[kind];
  const who = kind === "students" ? "студентов" : "преподавателей";

  async function runImport() {
    setImporting(true);
    try {
      const result = await api.importPeople(kind, rows);
      setReport(result);
      toast.success("Импорт завершён", {
        description: `Добавлено ${peopleLabel(kind, result.added.length)}${
          result.skipped.length ? `, пропущено ${result.skipped.length}` : ""
        }`,
      });
    } catch (e) {
      toastDataError(e, "Импорт не выполнен");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      title={report ? "Итоги импорта" : `Импорт ${who}`}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      {report ? (
        <ImportResult report={report} onClose={onClose} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <FileSpreadsheet className="size-4 shrink-0 text-blk-accent" />
              <span className="truncate">{fileName}</span>
              <span className="text-blk-muted">· строк: {checked.length}</span>
            </div>
            <div className="flex gap-1.5 text-xs">
              {(
                [
                  ["all", `Все ${checked.length}`],
                  ["errors", `С ошибками ${withErrors}`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={`rounded-full border px-3 py-1.5 transition-colors ${
                    filter === id
                      ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                      : "border-blk-border text-[#c9c9cf] hover:text-blk-text"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mx-6 mt-3 flex flex-wrap gap-x-5 gap-y-1 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm">
            <span className="flex items-center gap-1.5 text-emerald-300">
              <CircleCheck className="size-4" />
              Готовы к импорту: {ready}
            </span>
            <span
              className={`flex items-center gap-1.5 ${withErrors ? "text-[#ff8fae]" : "text-blk-muted"}`}
            >
              <CircleX className="size-4" />С ошибками: {withErrors} — будут
              пропущены
            </span>
          </div>

          <div className="mx-6 mt-3 max-h-[46vh] overflow-auto rounded-xl border border-blk-border">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-blk-card">
                <tr className="border-b border-blk-border text-blk-muted">
                  <th className="py-2.5 pr-3 pl-3.5 font-medium">Строка</th>
                  {columns.map((c) => (
                    <th key={c} className="py-2.5 pr-3 font-medium">
                      {c}
                    </th>
                  ))}
                  <th className="py-2.5 pr-3.5 font-medium">Проверка</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const bad = r.errors.length > 0;
                  return (
                    <Fragment key={r.row}>
                      <tr
                        className={`align-top ${
                          bad
                            ? "bg-[#ff5c8a]/[0.06]"
                            : "border-b border-blk-border/70 last:border-0"
                        }`}
                      >
                        <td className="py-2 pr-3 pl-3.5 text-blk-muted tabular-nums">
                          {r.row}
                        </td>
                        {columns.map((c) => (
                          <td
                            key={c}
                            className="max-w-[180px] truncate py-2 pr-3 text-[#e4e4e9]"
                            title={r.values[c]}
                          >
                            {r.values[c] || (
                              <span className="text-[#5c5c66]">—</span>
                            )}
                          </td>
                        ))}
                        <td className="py-2 pr-3.5 whitespace-nowrap">
                          {bad ? (
                            <span className="flex items-center gap-1 text-[#ff8fae]">
                              <CircleX className="size-3.5" />
                              Ошибок: {r.errors.length}
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-emerald-300">
                              <CircleCheck className="size-3.5" />
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                      {bad && (
                        // Причины — на всю ширину под строкой, чтобы не прятались за прокруткой
                        <tr className="border-b border-blk-border/70 bg-[#ff5c8a]/[0.06] last:border-0">
                          <td />
                          <td
                            colSpan={columns.length + 1}
                            className="pt-0 pr-3.5 pb-2.5 text-[#ff8fae]"
                          >
                            {r.errors.join(" · ")}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td
                      colSpan={columns.length + 2}
                      className="py-10 text-center text-blk-muted"
                    >
                      Ошибок нет — все строки готовы к импорту
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="mx-6 mt-3 text-xs text-blk-muted">
            Каждому добавленному придёт письмо-приглашение: ссылка, чтобы задать
            пароль и войти в свой кабинет.
          </p>

          <div className="mt-5 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className={`${secondaryButtonClass} disabled:opacity-50`}
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={runImport}
              disabled={importing || ready === 0}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {importing && <LoaderCircle className="size-4 animate-spin" />}
              {importing
                ? "Импорт и рассылка приглашений…"
                : `Импортировать ${rowsLabel(ready)}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ImportResult({
  report,
  onClose,
}: {
  report: ImportReport;
  onClose: () => void;
}) {
  const failedInvites = report.added.filter((a) => a.invite.status === "error");
  const hasErrors = report.skipped.length > 0 || failedInvites.length > 0;

  return (
    <>
      <div className="grid gap-3 px-6 pt-5 sm:grid-cols-3">
        <Stat
          label="Добавлено"
          value={report.added.length}
          tone="text-emerald-300"
        />
        <Stat
          label="Приглашения отправлены"
          value={
            report.added.filter(
              (a) => a.invite.status !== "error" && a.invite.status !== "demo",
            ).length
          }
          tone="text-blk-accent"
        />
        <Stat
          label="Пропущено"
          value={report.skipped.length}
          tone={report.skipped.length ? "text-[#ff8fae]" : "text-blk-muted"}
        />
      </div>

      <div className="mx-6 mt-4 flex max-h-[44vh] flex-col gap-4 overflow-auto">
        {report.added.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-medium text-blk-muted">
              Добавлены
            </h3>
            <ul className="flex flex-col gap-1.5">
              {report.added.map((a) => {
                const failed = a.invite.status === "error";
                const demo = a.invite.status === "demo";
                const Icon = failed ? MailWarning : MailCheck;
                return (
                  <li
                    key={a.id}
                    className="flex items-start gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm"
                  >
                    <Icon
                      className={`mt-0.5 size-4 shrink-0 ${failed ? "text-amber-300" : demo ? "text-blk-muted" : "text-emerald-300"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">
                        {a.name}{" "}
                        <span className="font-mono text-xs text-blk-muted">
                          {a.id}
                        </span>
                      </div>
                      <div
                        className={`text-xs ${failed ? "text-amber-300" : "text-blk-muted"}`}
                      >
                        {inviteText(a.invite)}
                        {a.note && ` · ${a.note}`}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {report.skipped.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-medium text-blk-muted">
              Пропущены
            </h3>
            <ul className="flex flex-col gap-1.5">
              {report.skipped.map((s) => (
                <li
                  key={s.row}
                  className="rounded-xl border border-[#ff5c8a]/25 bg-[#ff5c8a]/[0.06] px-3.5 py-2.5 text-sm"
                >
                  <div className="truncate">
                    <span className="text-blk-muted tabular-nums">
                      Строка {s.row}:
                    </span>{" "}
                    {s.name || s.email || "без имени"}
                  </div>
                  <div className="text-xs text-[#ff8fae]">
                    {s.reasons.join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
        {hasErrors && (
          <button
            type="button"
            onClick={() => downloadErrors(report)}
            className={secondaryButtonClass}
          >
            <Download className="size-4 text-blk-accent" />
            Скачать ошибки .xlsx
          </button>
        )}
        <button type="button" onClick={onClose} className={primaryButtonClass}>
          Готово
        </button>
      </div>
    </>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="rounded-xl border border-blk-border bg-[#17171b] px-4 py-3">
      <div className="text-xs text-blk-muted">{label}</div>
      <div className={`mt-1 text-2xl font-medium tabular-nums ${tone}`}>
        {value}
      </div>
    </div>
  );
}
