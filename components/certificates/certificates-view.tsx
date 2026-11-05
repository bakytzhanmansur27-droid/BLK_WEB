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
  useCallback,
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
import { useDebounced } from "@/components/ui/use-debounced";
import { useServerPage } from "@/components/ui/use-server-page";
import {
  CertificateStatusBadge,
  certificateIssued,
} from "@/components/student/certificates-panel";
import {
  certificatesApi,
  type CertificateRecord,
  type CertificateStatus,
} from "@/lib/certificates/client";
import type { CertificateFilter } from "@/lib/certificates/list";
import { almatyDate, compareGroupCodes } from "@/lib/data";
import { pageSpan, PAGE_SIZE_DEFAULT } from "@/lib/data/pagination";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type JournalStats = Awaited<ReturnType<typeof certificatesApi.journalStats>>;

/** = certificates_revoked в базе */
const REASON_MIN = 3;
const REASON_MAX = 500;

const dangerButtonClass =
  "flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-[#1a1014] transition-colors hover:bg-[#ff8fae] disabled:cursor-not-allowed disabled:opacity-60";

const STATUS_LABEL: Record<CertificateStatus, string> = lazyMap(() => ({
  valid: tr("common.verify_view.deystvitelna"),
  revoked: tr("common.verify_view.annulirovana"),
}));

function RevokeModal({
  certificate,
  onClose,
  onRevoked,
}: {
  certificate: CertificateRecord;
  onClose: () => void;
  onRevoked: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = reason.trim();
    if (text.length < REASON_MIN) {
      setError(tr("admin.certificates_view.ukazhite_prichinu_ee_uvidit_student"));
      return;
    }
    setPending(true);
    try {
      await certificatesApi.revoke(certificate.id, text);
      onRevoked();
    } catch (err) {
      toastDataError(err);
      setPending(false);
    }
  }

  return (
    <Modal
      title={tr("admin.certificates_view.annulirovat_spravku", { number: certificate.number })}
      onClose={onClose}
    >
      <form onSubmit={submit} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5 text-sm text-[#d4d4da]">
          <p>
            {tr("admin.certificates_view.spravka_studenta")}{" "}
            <b className="text-blk-text">{certificate.studentName}</b>{" "}{tr("admin.certificates_view.ot_stanet_nedeystvitelnoy_proverka_po", { certificateIssued: certificateIssued(certificate.issuedAt) })}
          </p>
          <Field label={tr("admin.analytics_export.prichina")} error={error}>
            <textarea
              autoFocus
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(undefined);
              }}
              rows={3}
              maxLength={REASON_MAX}
              placeholder={tr("admin.certificates_view.naprimer_vydana_s_oshibkoy_v")}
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
            {tr("common.modal.otmena")}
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
            {tr("admin.certificates_view.annulirovat")}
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
  const db = useDatabase();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<CertificateStatus | "all">("all");
  const [group, setGroup] = useState("all");
  const [year, setYear] = useState("all");
  const [version, setVersion] = useState(0);
  const [stats, setStats] = useState<JournalStats | null>(null);
  const [revoking, setRevoking] = useState<CertificateRecord | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const q = useDebounced(query).trim();
  const filter: CertificateFilter = useMemo(
    () => ({
      query: q,
      status: status === "all" ? null : status,
      group: group === "all" ? null : group,
      year: year === "all" ? null : Number(year),
    }),
    [q, status, group, year],
  );
  const load = useCallback(
    (page: number) =>
      isSupabaseConfigured
        ? certificatesApi.page(filter, page)
        : Promise.resolve({
            rows: [],
            total: 0,
            page: 1,
            pageSize: PAGE_SIZE_DEFAULT,
          }),
    [filter],
  );
  const { data, error, loading, setPage } = useServerPage<CertificateRecord>(
    load,
    version,
  );

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let alive = true;
    certificatesApi
      .journalStats()
      .then((s) => alive && setStats(s))
      .catch(() => alive && setStats(null));
    return () => {
      alive = false;
    };
  }, [version]);

  const pageRows = data?.rows ?? [];
  const groups = db.groups.map((g) => g.id).sort(compareGroupCodes);
  const hasFilters =
    q !== "" || status !== "all" || group !== "all" || year !== "all";
  const message = isSupabaseConfigured
    ? error
    : tr("admin.certificates_view.spravki_vydayutsya_tolko_pri_podklyuchen");

  async function exportExcel() {
    setExporting(true);
    try {
      const rows = await certificatesApi.exportRows(filter);
      const today = almatyDate(new Date().toISOString());
      downloadXlsx(
        tr("admin.certificates_view.spravki", { today }),
        "Справки",
        [
          tr("common.verify_view.nomer"),
          tr("common.verify_view.student"),
          tr("admin.certificates_view.id_studenta"),
          "Группа",
          tr("common.verify_view.data_vydachi"),
          "Статус",
          tr("common.verify_view.annulirovana"),
          tr("admin.analytics_export.prichina"),
        ],
        rows.map((c) => [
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
      await api.logExport(
        "certificates",
        rows.map((c) => c.id),
      );
    } catch (e) {
      toastDataError(e);
    } finally {
      setExporting(false);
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
            {tr("common.value.1gy7cqr")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {stats
              ? tr("admin.certificates_view.vydano_annulirovano_shablon_v_uchrezhden", { issued: stats.issued, revoked: stats.revoked })
              : tr("admin.certificates_view.vydannye_spravki_studentov_i_ih")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void exportExcel()}
          disabled={!data?.total || exporting}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          {exporting ? (
            <LoaderCircle className="size-4 animate-spin text-blk-accent" />
          ) : (
            <FileSpreadsheet className="size-4 text-blk-accent" />
          )}
          {tr("common.value.txtck0")}
        </button>
      </header>

      <section className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[240px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("admin.certificates_view.poisk_po_nomeru_fio_ili")}
            aria-label={tr("admin.certificates_view.poisk_spravok")}
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={status}
          onChange={(e) =>
            setStatus(e.target.value as CertificateStatus | "all")
          }
          aria-label={valueLabel("Статус")}
          className={`${selectClass} min-w-[160px]`}
        >
          <option value="all">{tr("admin.students_view.vse_statusy")}</option>
          <option value="valid">{tr("common.verify_view.deystvitelna")}</option>
          <option value="revoked">{tr("common.verify_view.annulirovana")}</option>
        </select>
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          aria-label={valueLabel("Группа")}
          className={`${selectClass} min-w-[140px]`}
        >
          <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select
          value={year}
          onChange={(e) => setYear(e.target.value)}
          aria-label={tr("admin.certificates_view.god")}
          className={`${selectClass} min-w-[120px]`}
        >
          <option value="all">{tr("admin.certificates_view.vse_gody")}</option>
          {(stats?.years ?? []).map((y) => (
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
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            {tr("admin.students_view.sbrosit")}
          </button>
        )}
      </section>

      <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        {message ? (
          <p className="px-5 py-14 text-center text-sm text-blk-muted">
            {message}
          </p>
        ) : !data ? (
          <p className="flex items-center justify-center gap-2 px-5 py-14 text-sm text-blk-muted">
            <LoaderCircle className="size-4 animate-spin" />
            {tr("admin.certificates_view.zagruzhaem_spravki")}
          </p>
        ) : (
          <>
            <div
              aria-busy={loading}
              className={`overflow-x-auto transition-opacity ${loading ? "opacity-60" : ""}`}
            >
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-blk-border text-xs text-blk-muted">
                    <th className="py-3.5 pr-4 pl-5 font-medium">{tr("common.verify_view.nomer")}</th>
                    <th className="py-3.5 pr-4 font-medium">{tr("common.verify_view.student")}</th>
                    <th className="py-3.5 pr-4 font-medium">{tr("common.value.17z28sn")}</th>
                    <th className="py-3.5 pr-4 font-medium">{tr("common.verify_view.data_vydachi")}</th>
                    <th className="py-3.5 pr-4 font-medium">{tr("common.value.rjiojw")}</th>
                    <th className="py-3.5 pr-5 text-right font-medium">
                      {tr("admin.students_view.deystviya")}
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
                          <span
                            data-selectable
                            className="font-medium tabular-nums"
                          >
                            № {c.number}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium">{c.studentName}</div>
                        <div data-selectable className="text-xs text-blk-muted">
                          {c.studentId ?? tr("admin.certificates_view.student_udalen")}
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
                            aria-label={tr("admin.certificates_view.skachat_spravku", { number: c.number })}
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
                              aria-label={tr("admin.certificates_view.annulirovat_spravku_2", { number: c.number })}
                              onClick={() => setRevoking(c)}
                              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                            >
                              <Ban className="size-4" />
                              {tr("admin.certificates_view.annulirovat")}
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
                        {valueLabel(hasFilters
                          ? tr("admin.certificates_view.spravki_ne_naydeny")
                          : tr("admin.certificates_view.spravok_poka_ne_vydavali"))}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              {...pageSpan(data)}
              page={data.page}
              total={data.total}
              loading={loading}
              onPageChange={setPage}
            />
          </>
        )}
      </section>

      {revoking && (
        <RevokeModal
          certificate={revoking}
          onClose={() => setRevoking(null)}
          onRevoked={() => {
            setVersion((v) => v + 1);
            toast.success(tr("admin.certificates_view.spravka_annulirovana", { number: revoking.number }));
            setRevoking(null);
          }}
        />
      )}
    </main>
  );
}
