"use client";

import {
  Download,
  FileBadge,
  FilePlus2,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  certificatesApi,
  isSchemaPending,
  type CertificateRecord,
} from "@/lib/certificates/client";
import {
  CERTIFICATE_DAILY_LIMIT,
  CERTIFICATES_NOT_CONFIGURED,
} from "@/lib/certificates/template";
import { almatyDate } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** «30.10.2026, 14:22» по Алматы */
export const certificateIssued = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", {
    timeZone: "Asia/Almaty",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function CertificateStatusBadge({
  status,
}: {
  status: CertificateRecord["status"];
}) {
  return status === "valid" ? (
    <span className="rounded-full bg-emerald-300/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
      Действительна
    </span>
  ) : (
    <span className="rounded-full bg-[#ff5c8a]/10 px-2.5 py-0.5 text-xs font-medium text-[#ff8fae]">
      Аннулирована
    </span>
  );
}

type State =
  | { kind: "loading" }
  | { kind: "message"; text: string }
  | { kind: "ready"; configured: boolean; list: CertificateRecord[] };

/**
 * Справки студента: «Получить справку» — сразу PDF (номер, данные, QR
 * собирает сервер — POST /api/certificates), ниже свои справки: номер, дата,
 * статус, скачать снова. Веб — вкладка «Справки», мобилка — экран из «Профиля».
 */
export function CertificatesPanel({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<State>(
    isSupabaseConfigured
      ? { kind: "loading" }
      : {
          kind: "message",
          text: "В демо-режиме справки не выдаются — нужна подключённая база данных.",
        },
  );
  const [issuing, setIssuing] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let alive = true;
    Promise.all([certificatesApi.configured(), certificatesApi.list()])
      .then(([configured, list]) => {
        if (alive) setState({ kind: "ready", configured, list });
      })
      .catch((e) => {
        if (!alive) return;
        setState({
          kind: "message",
          text: isSchemaPending(e)
            ? (e as Error).message
            : "Не удалось загрузить справки — попробуйте обновить страницу",
        });
      });
    return () => {
      alive = false;
    };
  }, []);

  const list = state.kind === "ready" ? state.list : [];
  const today = almatyDate(new Date().toISOString());
  const issuedToday = list.filter(
    (c) => almatyDate(c.issuedAt) === today,
  ).length;
  const left = Math.max(0, CERTIFICATE_DAILY_LIMIT - issuedToday);
  const configured = state.kind === "ready" && state.configured;

  async function issue() {
    setIssuing(true);
    try {
      const cert = await certificatesApi.issue();
      setState((s) =>
        s.kind === "ready" ? { ...s, list: [cert, ...s.list] } : s,
      );
      toast.success(`Справка № ${cert.number} готова`);
      await certificatesApi.download(cert);
    } catch (e) {
      toastDataError(e);
    } finally {
      setIssuing(false);
    }
  }

  async function download(cert: CertificateRecord) {
    setDownloading(cert.id);
    try {
      await certificatesApi.download(cert);
    } catch (e) {
      toastDataError(e);
    } finally {
      setDownloading(null);
    }
  }

  const pad = compact ? "px-4 py-4" : "px-6 py-5";

  return (
    <div className="flex flex-col gap-4">
      <section
        className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blk-border bg-blk-card ${pad}`}
      >
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-lg font-medium">
            <FileBadge className="size-5 text-blk-accent" />
            Справка с места учёбы
          </h2>
          <p className="mt-1 text-sm text-blk-muted">
            PDF с номером, подписью и печатью учебной части. Подлинность
            проверяется по QR-коду на справке.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void issue()}
          disabled={!configured || issuing || left === 0}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 ${compact ? "w-full justify-center" : ""}`}
        >
          {issuing ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <FilePlus2 className="size-4" />
          )}
          Получить справку
        </button>
        {state.kind === "ready" && !state.configured && (
          <p
            role="status"
            className="w-full rounded-xl border border-amber-300/25 bg-amber-300/5 px-4 py-3 text-sm text-amber-300"
          >
            {CERTIFICATES_NOT_CONFIGURED}
          </p>
        )}
        {configured && left === 0 && (
          <p role="status" className="w-full text-sm text-amber-300">
            Сегодня получено {CERTIFICATE_DAILY_LIMIT} справок — следующую можно
            получить завтра.
          </p>
        )}
      </section>

      {state.kind === "message" && (
        <p className="rounded-2xl border border-blk-border bg-blk-card px-6 py-5 text-sm text-blk-muted">
          {state.text}
        </p>
      )}
      {state.kind === "loading" && (
        <div className="flex items-center gap-2 px-2 py-6 text-sm text-blk-muted">
          <LoaderCircle className="size-4 animate-spin" />
          Загружаем справки…
        </div>
      )}

      {state.kind === "ready" && (
        <section
          aria-label="Мои справки"
          className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card"
        >
          <div
            className={`border-b border-blk-border ${compact ? "px-4 py-3" : "px-6 py-4"}`}
          >
            <h3 className="font-medium">Мои справки</h3>
          </div>
          {list.length === 0 ? (
            <p className={`${pad} text-sm text-blk-muted`}>Справок пока нет.</p>
          ) : (
            <ul>
              {list.map((c) => (
                <li
                  key={c.id}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-blk-border/70 last:border-0 ${compact ? "px-4 py-3" : "px-6 py-3.5"}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium tabular-nums">№ {c.number}</p>
                    <p className="text-sm text-blk-muted tabular-nums">
                      {certificateIssued(c.issuedAt)}
                    </p>
                  </div>
                  <CertificateStatusBadge status={c.status} />
                  {c.status === "valid" ? (
                    <button
                      type="button"
                      onClick={() => void download(c)}
                      disabled={!c.storagePath || downloading === c.id}
                      aria-label={`Скачать справку № ${c.number}`}
                      className={`${secondaryButtonClass} disabled:opacity-50`}
                    >
                      {downloading === c.id ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <Download className="size-4" />
                      )}
                      {compact ? "" : "Скачать"}
                    </button>
                  ) : (
                    c.revokeReason && (
                      <p className="w-full text-sm text-blk-muted">
                        Причина: {c.revokeReason}
                      </p>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="flex items-start gap-2 px-1 text-xs text-blk-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />В справку попадают
        ФИО, курс, группа, специальность, форма и основа обучения. ИИН не
        указывается. Не больше {CERTIFICATE_DAILY_LIMIT} справок в день.
      </p>
    </div>
  );
}
