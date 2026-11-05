"use client";

import { LifeBuoy, LoaderCircle, MessageSquareReply, Send } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  APP_VERSION,
  formatClock,
  formatShortDate,
  type SupportTicket,
  type SupportTicketStatus,
} from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const MESSAGE_MIN = 5;
const MESSAGE_MAX = 2000;

const STATUS: Record<SupportTicketStatus, { label: string; tone: string }> = lazyMap(() => ({
  new: { label: valueLabel("Отправлено"), tone: "bg-(--blk-track) text-[#c9c9cf]" },
  in_progress: { label: tr("common.report_problem.v_rabote"), tone: "bg-amber-400/10 text-amber-300" },
  done: { label: tr("common.report_problem.resheno"), tone: "bg-emerald-400/10 text-emerald-300" },
}));

/** Страница без параметров и хеша: в адресе бывают токены (QR, приглашения). */
const currentPage = () => window.location.pathname;

/** Браузер и система одной строкой — из User-Agent, без версии сборки. */
export function browserLabel(ua: string) {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /YaBrowser\//.test(ua)
        ? tr("common.report_problem.yandeks_brauzer")
        : /SamsungBrowser\//.test(ua)
          ? "Samsung Internet"
          : /CriOS|Chrome\//.test(ua)
            ? "Chrome"
            : /FxiOS|Firefox\//.test(ua)
              ? "Firefox"
              : /Safari\//.test(ua)
                ? "Safari"
                : tr("common.report_problem.brauzer");
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  const standalone = /\bstandalone\b/.test(ua) ? tr("common.report_problem.prilozhenie") : "";
  return `${valueLabel(browser)}${os ? ` · ${os}` : ""}${valueLabel(standalone)}`;
}

function userAgent() {
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  return `${navigator.userAgent}${standalone ? " standalone" : ""}`.slice(
    0,
    400,
  );
}

function TicketItem({ ticket }: { ticket: SupportTicket }) {
  const status = STATUS[ticket.status];
  return (
    <li className="rounded-xl bg-(--blk-surface) p-3">
      <div className="flex items-center gap-2 text-xs text-blk-muted">
        <span className="tabular-nums">
          {formatShortDate(ticket.createdAt)}, {formatClock(ticket.createdAt)}
        </span>
        <span
          className={`ml-auto rounded-full px-2 py-0.5 font-medium ${status.tone}`}
        >
          {status.label}
        </span>
      </div>
      <p
        data-selectable
        className="mt-1.5 line-clamp-3 text-sm whitespace-pre-line text-[#c9c9cf]"
      >
        {ticket.message}
      </p>
      {ticket.devReply && (
        <div className="mt-2 flex gap-2 rounded-lg border border-blk-accent/20 bg-blk-accent/[0.05] p-2.5">
          <MessageSquareReply className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          <p
            data-selectable
            className="text-sm whitespace-pre-line text-blk-text"
          >
            {ticket.devReply}
          </p>
        </div>
      )}
    </li>
  );
}

/**
 * «Сообщить о проблеме»: текст + сами подставляются страница (без
 * параметров), браузер и версия приложения. Ниже — «Мои обращения» со
 * статусом и ответом разработчика. ФИО и email не отправляются — обращение
 * связано с аккаунтом, разработчик видит только роль.
 */
export function ReportProblemModal({ onClose }: { onClose: () => void }) {
  const api = useDataApi();
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [page] = useState(currentPage);
  const [ua] = useState(userAgent);

  useEffect(() => {
    let alive = true;
    api
      .getMySupportTickets()
      .then((list) => alive && setTickets(list))
      .catch(() => alive && setTickets([]));
    return () => {
      alive = false;
    };
  }, [api]);

  const text = message.trim();
  const tooShort = text.length < MESSAGE_MIN;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (tooShort || sending) return;
    setSending(true);
    try {
      await api.createSupportTicket({
        message: text,
        page,
        userAgent: ua,
        appVersion: APP_VERSION,
      });
      toast.success(tr("common.report_problem.obraschenie_otpravleno"), {
        description: tr("common.report_problem.otvet_pridet_v_uvedomleniya_i"),
      });
      setMessage("");
      setTickets(await api.getMySupportTickets().catch(() => tickets));
    } catch (err) {
      toast.error(tr("common.report_problem.ne_otpravleno"), { description: (err as Error).message });
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      title={tr("common.report_problem.soobschit_o_probleme")}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form onSubmit={submit} className="flex flex-col gap-3 px-6 py-5">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#c9c9cf]">
            {tr("common.report_problem.chto_sluchilos")}
          </span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
            rows={5}
            maxLength={MESSAGE_MAX}
            placeholder={tr("common.report_problem.naprimer_posle_sdachi_testa_ne")}
            className={`${fieldClass} resize-y`}
          />
        </label>
        <p className="text-xs text-blk-muted">
          {tr("common.report_problem.dobavitsya_avtomaticheski_stranica")}{" "}
          <span className="text-[#c9c9cf]">{page}</span>{tr("common.report_problem.versiya_ne_pishite_paroli_i", { browserLabel: browserLabel(ua), APP_VERSION })}
        </p>
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            {tr("common.modal.zakryt")}
          </button>
          <button
            type="submit"
            disabled={tooShort || sending}
            className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {sending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            {tr("common.report_problem.otpravit")}
          </button>
        </div>
      </form>

      <section className="border-t border-blk-border px-6 py-5">
        <h3 className="text-sm font-medium">{tr("common.report_problem.moi_obrascheniya")}</h3>
        {tickets === null ? (
          <div className="mt-3 flex justify-center py-4">
            <LoaderCircle className="size-4 animate-spin text-blk-muted" />
          </div>
        ) : tickets.length === 0 ? (
          <p className="mt-2 text-sm text-blk-muted">{tr("common.report_problem.poka_net_obrascheniy")}</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {tickets.map((t) => (
              <TicketItem key={t.id} ticket={t} />
            ))}
          </ul>
        )}
      </section>
    </Modal>
  );
}

/** Кнопка с модалкой — для карточек настроек. */
export function ReportProblemButton({
  className = secondaryButtonClass,
  label = tr("common.report_problem.soobschit_o_probleme"),
}: {
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        <LifeBuoy className="size-4 text-blk-accent" />
        {label}
      </button>
      {open && <ReportProblemModal onClose={() => setOpen(false)} />}
    </>
  );
}
