"use client";

import {
  Ban,
  Download,
  FileBadge,
  FileSpreadsheet,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { toast } from "sonner";
import { downloadXlsx } from "@/components/ui/bulk-bar";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import {
  CertificateStatusBadge,
  certificateIssued,
} from "@/components/student/certificates-panel";
import {
  certificatesApi,
  isSchemaPending,
  type CertificateRecord,
  type CertificateStatus,
} from "@/lib/certificates/client";
import { almatyDate, compareGroupCodes } from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const PAGE_SIZE = 15;
/** = certificates_revoked в базе */
const REASON_MIN = 3;
const REASON_MAX = 500;

const dangerButtonClass =
  "flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-[#1a1014] transition-colors hover:bg-[#ff8fae] disabled:cursor-not-allowed disabled:opacity-60";

const STATUS_LABEL: Record<CertificateStatus, string> = {
  valid: "Действительна",
  revoked: "Аннулирована",
};

function RevokeModal({
  certificate,
  onClose,
  onRevoked,
}: {
  certificate: CertificateRecord;
  onClose: () => void;
  onRevoked: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = reason.trim();
    if (text.length < REASON_MIN) {
      setError("Укажите причину — её увидит студент и журнал действий");
      return;
    }
    setPending(true);
    try {
      await certificatesApi.revoke(certificate.id, text);
      onRevoked(text);
    } catch (err) {
      toastDataError(err);
      setPending(false);
    }
  }

  return (
    <Modal
      title={`Аннулировать справку № ${certificate.number}?`}
      onClose={onClose}
    >
      <form onSubmit={submit} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5 text-sm text-[#d4d4da]">
          <p>
            Справка студента{" "}
            <b className="text-blk-text">{certificate.studentName}</b> от{" "}
            {certificateIssued(certificate.issuedAt)} станет недействительной:
            проверка по QR-коду покажет «Аннулирована». Отменить аннулирование
            нельзя — при необходимости студент получит новую справку.
          </p>
          <Field label="Причина" error={error}>
            <textarea
              autoFocus
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(undefined);
              }}
              rows={3}
              maxLength={REASON_MAX}
              placeholder="Например, выдана с ошибкой в данных"
              className={`${fieldClass} resize-y`}
            />
          </Field>
        </div>
        <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={pending}
            className={dangerButtonClass}
          >
            {pending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Ban className="size-4" />
            )}
            Аннулировать
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * «Справки» админки: выданные справки учреждения (номер, студент, группа,
 * дата, статус), поиск и фильтры, «Аннулировать» с причиной (в журнал
 * действий — триггер audit), выгрузка в Excel (log_export).
 */
export function CertificatesView() {
  const api = useDataApi();
  const [list, setList] = useState<CertificateRecord[] | null>(null);
  const [message, setMessage] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : "Справки выдаются только при подключённой базе данных — в демо-режиме журнал пуст.",
  );
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<CertificateStatus | "all">("all");
  const [group, setGroup] = useState("all");
  const [year, setYear] = useState("all");
  const [page, setPage] = useState(1);
  const [revoking, setRevoking] = useState<CertificateRecord | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let alive = true;
    certificatesApi
      .list()
      .then((rows) => alive && setList(rows))
      .catch((e) => {
        if (!alive) return;
        setMessage(
          isSchemaPending(e)
            ? (e as Error).message
            : "Не удалось загрузить справки — обновите страницу",
        );
      });
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo(() => list ?? [], [list]);
  const groups = useMemo(
    () =>
      [...new Set(rows.map((c) => c.group).filter(Boolean) as string[])].sort(
        compareGroupCodes,
      ),
    [rows],
  );
  const years = useMemo(
    () =>
      [...new Set(rows.map((c) => almatyDate(c.issuedAt).slice(0, 4)))].sort(
        (a, b) => b.localeCompare(a),
      ),
    [rows],
  );

  // Фильтр — по отложенному значению: ввод не ждёт пересчёта таблицы
  const q = useDeferredValue(query).trim().toLowerCase();
  const filtered = rows.filter(
    (c) =>
      (status === "all" || c.status === status) &&
      (group === "all" || c.group === group) &&
      (year === "all" || almatyDate(c.issuedAt).startsWith(year)) &&
      (!q ||
        c.number.toLowerCase().includes(q) ||
        c.studentName.toLowerCase().includes(q) ||
        (c.studentId ?? "").toLowerCase().includes(q)),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(pageStart, pageStart + PAGE_SIZE);
  const hasFilters =
    q !== "" || status !== "all" || group !== "all" || year !== "all";
  const revokedCount = rows.filter((c) => c.status === "revoked").length;

  const resetPage =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  async function exportExcel() {
    const today = almatyDate(new Date().toISOString());
    downloadXlsx(
      `Справки_${today}`,
      "Справки",
      [
        "Номер",
        "Студент",
        "ID студента",
        "Группа",
        "Дата выдачи",
        "Статус",
        "Аннулирована",
        "Причина",
      ],
      filtered.map((c) => [
        c.number,
        c.studentName,
        c.studentId ?? "",
        c.group ?? "",
        certificateIssued(c.issuedAt),
        STATUS_LABEL[c.status],
        c.revokedAt ? certificateIssued(c.revokedAt) : "",
        c.revokeReason ?? "",
      ]),
    );
    try {
      await api.logExport(
        "certificates",
        filtered.map((c) => c.id),
      );
    } catch (e) {
      toastDataError(e);
    }
  }

  async function download(c: CertificateRecord) {
    setDownloading(c.id);
    try {
      await certificatesApi.download(c);
    } catch (e) {
      toastDataError(e);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            Справки
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {list
              ? `Выдано: ${rows.length} · аннулировано: ${revokedCount}. Шаблон — в «Учреждение» → «Справки».`
              : "Выданные справки студентов и их статус"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void exportExcel()}
          disabled={!filtered.length}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          <FileSpreadsheet className="size-4 text-blk-accent" />
          Скачать Excel
        </button>
      </header>

      <section className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => resetPage(setQuery)(e.target.value)}
            placeholder="Поиск по номеру, ФИО или ID студента..."
            aria-label="Поиск справок"
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={status}
          onChange={(e) =>
            resetPage(setStatus)(e.target.value as CertificateStatus | "all")
          }
          aria-label="Статус"
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">Все статусы</option>
          <option value="valid">Действительна</option>
          <option value="revoked">Аннулирована</option>
        </select>
        <select
          value={group}
          onChange={(e) => resetPage(setGroup)(e.target.value)}
          aria-label="Группа"
          className={`${selectClass} min-w-[140px]`}
        >
          <option value="all">Все группы</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select
          value={year}
          onChange={(e) => resetPage(setYear)(e.target.value)}
          aria-label="Год"
          className={`${selectClass} min-w-[120px]`}
        >
          <option value="all">Все годы</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setStatus("all");
              setGroup("all");
              setYear("all");
              setPage(1);
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            Сбросить
          </button>
        )}
      </section>

      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        {message ? (
          <p className="px-5 py-14 text-center text-sm text-blk-muted">
            {message}
          </p>
        ) : !list ? (
          <p className="flex items-center justify-center gap-2 px-5 py-14 text-sm text-blk-muted">
            <LoaderCircle className="size-4 animate-spin" />
            Загружаем справки…
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-blk-border text-xs text-blk-muted">
                    <th className="py-3.5 pr-4 pl-5 font-medium">Номер</th>
                    <th className="py-3.5 pr-4 font-medium">Студент</th>
                    <th className="py-3.5 pr-4 font-medium">Группа</th>
                    <th className="py-3.5 pr-4 font-medium">Дата выдачи</th>
                    <th className="py-3.5 pr-4 font-medium">Статус</th>
                    <th className="py-3.5 pr-5 text-right font-medium">
                      Действия
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((c) => (
                    <tr
                      key={c.id}
                      className="border-b border-blk-border/70 align-top transition-colors last:border-0 hover:bg-[#17171b]"
                    >
                      <td className="py-3 pr-4 pl-5">
                        <div className="flex items-center gap-3">
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#1f1f24] text-blk-accent">
                            <FileBadge className="size-4" />
                          </div>
                          <span className="font-medium tabular-nums">
                            № {c.number}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium">{c.studentName}</div>
                        <div className="text-xs text-blk-muted">
                          {c.studentId ?? "студент удалён"}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-[#e4e4e9]">
                        {c.group ?? "—"}
                      </td>
                      <td className="py-3 pr-4 text-[#e4e4e9] tabular-nums">
                        {certificateIssued(c.issuedAt)}
                      </td>
                      <td className="py-3 pr-4">
                        <CertificateStatusBadge status={c.status} />
                        {c.status === "revoked" && (
                          <div className="mt-1 max-w-[260px] text-xs text-blk-muted">
                            {c.revokedAt &&
                              `${certificateIssued(c.revokedAt)} · `}
                            {c.revokeReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-5">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Скачать справку № ${c.number}`}
                            onClick={() => void download(c)}
                            disabled={!c.storagePath || downloading === c.id}
                            className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent disabled:opacity-40"
                          >
                            {downloading === c.id ? (
                              <LoaderCircle className="size-4 animate-spin" />
                            ) : (
                              <Download className="size-4" />
                            )}
                          </button>
                          {c.status === "valid" && (
                            <button
                              type="button"
                              aria-label={`Аннулировать справку № ${c.number}`}
                              onClick={() => setRevoking(c)}
                              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                            >
                              <Ban className="size-4" />
                              Аннулировать
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {pageRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-14 text-center text-sm text-blk-muted"
                      >
                        {rows.length
                          ? "Справки не найдены"
                          : "Справок пока не выдавали"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              page={currentPage}
              totalPages={totalPages}
              rangeStart={pageStart + 1}
              rangeEnd={pageStart + pageRows.length}
              total={filtered.length}
              onPageChange={setPage}
            />
          </>
        )}
      </section>

      {revoking && (
        <RevokeModal
          certificate={revoking}
          onClose={() => setRevoking(null)}
          onRevoked={(reason) => {
            const at = new Date().toISOString();
            setList((l) =>
              (l ?? []).map((c) =>
                c.id === revoking.id
                  ? {
                      ...c,
                      status: "revoked",
                      revokedAt: at,
                      revokeReason: reason,
                    }
                  : c,
              ),
            );
            toast.success(`Справка № ${revoking.number} аннулирована`);
            setRevoking(null);
          }}
        />
      )}
    </main>
  );
}
