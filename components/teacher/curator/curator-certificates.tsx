"use client";

import { Check, Download, FileCheck2, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmptyState, Glass, GlassSkeleton } from "@/components/glass/glass";
import { StatusBadge } from "@/components/glass/status-badge";
import { Field, fieldClass, Modal, ModalActions } from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { formatShortDateYear, type Student } from "@/lib/data";
import { certificatesApi } from "@/lib/certificates/client";
import { curatorApi, isSchemaPending, type CuratorCertificate } from "@/lib/curator/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; list: CuratorCertificate[] };

const smallButton =
  "flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm transition-colors disabled:opacity-50";

/**
 * Справки студентов группы: подтвердить (отметка куратора) или отклонить —
 * справка аннулируется с причиной, проверка по QR покажет «Аннулирована».
 * Выдаёт справку сам студент в кабинете.
 */
export function CertificatesPanel({ roster }: { roster: Student[] }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<CuratorCertificate | null>(null);
  const idsKey = roster.map((s) => s.id).join(",");

  const load = useCallback(() => {
    let alive = true;
    curatorApi
      .certificates(idsKey ? idsKey.split(",") : [])
      .then((list) => alive && setState({ status: "ready", list }))
      .catch((e: unknown) => {
        if (alive)
          setState({
            status: "error",
            message: isSchemaPending(e) ? (e as Error).message : tr("teacher.curator.certificates_error"),
          });
      });
    return () => {
      alive = false;
    };
  }, [idsKey]);

  useEffect(() => load(), [load]);

  async function confirm(c: CuratorCertificate) {
    if (busy) return;
    setBusy(c.id);
    try {
      await curatorApi.reviewCertificate(c.id, true);
      toast.success(tr("teacher.curator.cert_confirmed", { number: c.number }));
      load();
    } catch (e) {
      toastDataError(e, tr("teacher.curator.cert_error"));
    } finally {
      setBusy(null);
    }
  }

  async function download(c: CuratorCertificate) {
    try {
      await certificatesApi.download(c);
    } catch (e) {
      toastDataError(e, tr("teacher.curator.cert_download_error"));
    }
  }

  if (!isSupabaseConfigured)
    return <EmptyState icon={<FileCheck2 className="size-6 text-blk-muted" />} text={tr("teacher.curator.demo_unavailable")} />;
  if (state.status === "loading")
    return (
      <div aria-busy className="flex flex-col gap-3">
        <GlassSkeleton className="h-20 rounded-2xl" />
        <GlassSkeleton className="h-20 rounded-2xl" />
      </div>
    );
  if (state.status === "error") return <EmptyState text={state.message} />;
  if (!state.list.length)
    return <EmptyState icon={<FileCheck2 className="size-6 text-blk-muted" />} text={tr("teacher.curator.no_certificates")} />;

  const waiting = state.list.filter((c) => c.status === "valid" && !c.curatorConfirmedAt).length;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-blk-muted">{tr("teacher.curator.cert_waiting", { n: waiting })}</p>
      <ul className="flex flex-col gap-2">
        {state.list.map((c) => {
          const revoked = c.status === "revoked";
          const confirmed = !revoked && !!c.curatorConfirmedAt;
          return (
            <li key={c.id}>
              <Glass className="flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span data-selectable className="font-mono text-sm font-medium">
                      № {c.number}
                    </span>
                    {revoked ? (
                      <StatusBadge tone="danger" dot>{tr("teacher.curator.cert_revoked")}</StatusBadge>
                    ) : confirmed ? (
                      <StatusBadge tone="success" dot>{tr("teacher.curator.cert_status_confirmed")}</StatusBadge>
                    ) : (
                      <StatusBadge tone="warning" dot>{tr("teacher.curator.cert_status_waiting")}</StatusBadge>
                    )}
                  </div>
                  <p className="mt-1 font-medium break-words">{c.studentName}</p>
                  <p className="text-sm text-blk-muted">
                    {tr("teacher.curator.cert_issued", { date: formatShortDateYear(c.issuedAt) })}
                  </p>
                  {revoked && c.revokeReason && (
                    <p data-selectable className="mt-1 text-sm break-words text-[#ffc2c7]">
                      {tr("teacher.curator.cert_reason", { reason: c.revokeReason })}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  {c.storagePath && (
                    <button
                      type="button"
                      onClick={() => download(c)}
                      className={`${smallButton} border-blk-border text-[#c9c9cf] hover:bg-(--blk-surface-2)`}
                    >
                      <Download aria-hidden className="size-4" />
                      PDF
                    </button>
                  )}
                  {!revoked && !confirmed && (
                    <button
                      type="button"
                      onClick={() => confirm(c)}
                      disabled={busy !== null}
                      aria-busy={busy === c.id}
                      className={`${smallButton} border-emerald-300/40 text-emerald-200 hover:bg-emerald-300/10`}
                    >
                      <Check aria-hidden className="size-4" />
                      {tr("teacher.curator.cert_confirm")}
                    </button>
                  )}
                  {!revoked && (
                    <button
                      type="button"
                      onClick={() => setRejecting(c)}
                      disabled={busy !== null}
                      className={`${smallButton} border-[#ff5c6c]/40 text-[#ff8a94] hover:bg-[#ff5c6c]/10`}
                    >
                      <X aria-hidden className="size-4" />
                      {tr("teacher.curator.cert_reject")}
                    </button>
                  )}
                </div>
              </Glass>
            </li>
          );
        })}
      </ul>
      {rejecting && (
        <RejectModal
          certificate={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            setRejecting(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function RejectModal({
  certificate,
  onClose,
  onDone,
}: {
  certificate: CuratorCertificate;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const r = reason.trim();
    if (r.length < 3) {
      setError(tr("teacher.curator.reason_length"));
      return;
    }
    setPending(true);
    try {
      await curatorApi.reviewCertificate(certificate.id, false, r);
      toast.success(tr("teacher.curator.cert_rejected", { number: certificate.number }));
      onDone();
    } catch (err) {
      setPending(false);
      toastDataError(err, tr("teacher.curator.cert_error"));
    }
  }

  return (
    <Modal title={tr("teacher.curator.cert_reject_title")} onClose={onClose} closeOnBackdrop={false} sheet>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={pending} className="flex flex-col gap-4 px-6 py-5">
          <p className="text-sm text-blk-muted">
            {tr("teacher.curator.cert_reject_hint", { number: certificate.number, name: certificate.studentName })}
          </p>
          <Field label={tr("teacher.curator.cert_reason_label")} error={error}>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              className={`${fieldClass} resize-none`}
            />
          </Field>
        </fieldset>
        <ModalActions submitLabel={tr("teacher.curator.cert_reject")} onCancel={onClose} pending={pending} />
      </form>
    </Modal>
  );
}

