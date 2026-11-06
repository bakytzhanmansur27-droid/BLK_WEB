"use client";

import { LifeBuoy, LoaderCircle, MessageSquareReply, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { browserLabel } from "@/components/support/report-problem";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { devApi } from "@/lib/dev/client";
import {
  TICKET_STATUSES,
  TICKET_STATUS_LABEL,
  type DevTicket,
  type TicketStatus,
} from "@/lib/dev/types";
import {
  Badge,
  DevCard,
  Empty,
  formatWhen,
  QueryState,
  ReloadButton,
  useDevQuery,
  type Tone,
} from "./ui";

const ROLE_LABEL: Record<DevTicket["role"], string> = {
  student: "Студент",
  teacher: "Преподаватель",
  admin: "Администратор",
};

const STATUS_TONE: Record<TicketStatus, Tone> = {
  new: "bad",
  in_progress: "warn",
  done: "good",
};

const REPLY_MAX = 1000;

function TicketCard({
  ticket,
  onChanged,
}: {
  ticket: DevTicket;
  onChanged: () => void;
}) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"status" | "reply" | null>(null);

  async function setStatus(status: TicketStatus) {
    if (status === ticket.status) return;
    setBusy("status");
    try {
      await devApi.setTicketStatus(ticket.id, status);
      onChanged();
    } catch (e) {
      toast.error("Статус не изменён", { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    const text = reply.trim();
    if (!text) return;
    setBusy("reply");
    try {
      await devApi.replyTicket(ticket.id, text);
      toast.success("Ответ отправлен", {
        description: "Пользователь получит уведомление",
      });
      setReply("");
      onChanged();
    } catch (e) {
      toast.error("Ответ не отправлен", { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="rounded-2xl border border-blk-border bg-blk-card p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-blk-muted">
        <Badge tone="default">{ROLE_LABEL[ticket.role]}</Badge>
        {ticket.institution && (
          <span className="truncate">{ticket.institution}</span>
        )}
        <span className="tabular-nums">{formatWhen(ticket.created_at)}</span>
        <span className="ml-auto">
          <Badge tone={STATUS_TONE[ticket.status]}>
            {TICKET_STATUS_LABEL[ticket.status]}
          </Badge>
        </span>
      </div>
      <p className="mt-2.5 text-sm whitespace-pre-line text-blk-text">
        {ticket.message}
      </p>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-blk-muted">
        <span className="font-mono">{ticket.page || "—"}</span>
        <span title={ticket.user_agent}>{browserLabel(ticket.user_agent)}</span>
        <span>v{ticket.app_version || "?"}</span>
      </p>

      {ticket.dev_reply && (
        <div className="mt-3 flex gap-2 rounded-xl border border-blk-accent/20 bg-blk-accent/[0.05] p-3">
          <MessageSquareReply className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          <div className="min-w-0 text-sm">
            <p className="whitespace-pre-line">{ticket.dev_reply}</p>
            <p className="mt-1 text-xs text-blk-muted">
              Ответ {formatWhen(ticket.replied_at)}
            </p>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-col gap-3 border-t border-blk-border pt-3 lg:flex-row lg:items-end">
        <div
          role="radiogroup"
          aria-label="Статус обращения"
          className="flex shrink-0 rounded-xl bg-(--blk-surface) p-1"
        >
          {TICKET_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={ticket.status === s}
              disabled={busy !== null}
              onClick={() => void setStatus(s)}
              className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${
                ticket.status === s
                  ? "bg-(--blk-track) text-blk-text"
                  : "text-blk-muted hover:text-blk-text"
              }`}
            >
              {TICKET_STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value.slice(0, REPLY_MAX))}
            rows={1}
            maxLength={REPLY_MAX}
            placeholder={
              ticket.dev_reply ? "Новый ответ…" : "Ответ пользователю…"
            }
            aria-label="Ответ пользователю"
            className={`${fieldClass} min-h-10 resize-y py-2`}
          />
          <button
            type="submit"
            disabled={!reply.trim() || busy !== null}
            aria-label="Отправить ответ"
            className={`${primaryButtonClass} shrink-0 self-end px-3 disabled:opacity-50`}
          >
            {busy === "reply" ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
          </button>
        </form>
      </div>
    </li>
  );
}

/** Обращения «Сообщить о проблеме»: роль и текст, без автора. */
export function TicketsSection() {
  const q = useDevQuery(devApi.tickets);
  const [filter, setFilter] = useState<TicketStatus | "all">("new");

  if (!q.data)
    return (
      <QueryState loading={q.loading} error={q.error} onRetry={q.reload} />
    );

  const tickets = q.data;
  const count = (s: TicketStatus) =>
    tickets.filter((t) => t.status === s).length;
  const shown =
    filter === "all" ? tickets : tickets.filter((t) => t.status === filter);
  const filters: { id: TicketStatus | "all"; label: string; n: number }[] = [
    ...TICKET_STATUSES.map((s) => ({
      id: s,
      label: TICKET_STATUS_LABEL[s],
      n: count(s),
    })),
    { id: "all", label: "Все", n: tickets.length },
  ];

  return (
    <DevCard
      title="Обращения"
      icon={LifeBuoy}
      action={
        <ReloadButton onClick={() => void q.reload()} loading={q.loading} />
      }
    >
      <div className="mb-4 flex gap-1.5 overflow-x-auto">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs transition-colors ${
              filter === f.id
                ? "border-blk-accent/40 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border text-blk-muted hover:text-blk-text"
            }`}
          >
            {f.label} <span className="tabular-nums">{f.n}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Empty>
          {filter === "new" ? "Новых обращений нет" : "Обращений нет"}
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((t) => (
            <TicketCard
              key={t.id}
              ticket={t}
              onChanged={() => void q.reload()}
            />
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-blk-muted">
        Показываются роль и текст обращения — без ФИО и контактов. Ответ
        приходит пользователю уведомлением и виден в «Мои обращения».
      </p>
    </DevCard>
  );
}
