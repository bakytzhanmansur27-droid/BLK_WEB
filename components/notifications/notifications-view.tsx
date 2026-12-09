"use client";

import {
  CheckCheck,
  Clock,
  Inbox,
  Info,
  LoaderCircle,
  Megaphone,
  Search,
  Send,
  Siren,
  TriangleAlert,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { DataError, type AnnouncementStats } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  formatSentAt,
  NOTIFICATION_TYPES,
  RECIPIENT_OPTIONS,
  recipientCount,
  recipientLabel,
  type NotificationType,
  type Recipient,
} from "./data";
import { tr, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const TITLE_MAX = 80;
const MESSAGE_MAX = 500;

const typeMeta: Record<
  NotificationType,
  { icon: LucideIcon; tile: string; badge: string; ring: string }
> = {
  Инфо: {
    icon: Info,
    tile: "bg-sky-400/10 text-sky-300",
    badge: "border-sky-400/20 bg-sky-400/10 text-sky-300",
    ring: "border-sky-400/50 bg-sky-400/10 text-sky-200",
  },
  Важное: {
    icon: TriangleAlert,
    tile: "bg-amber-400/10 text-amber-300",
    badge: "border-amber-400/20 bg-amber-400/10 text-amber-300",
    ring: "border-amber-400/50 bg-amber-400/10 text-amber-200",
  },
  Срочное: {
    icon: Siren,
    tile: "bg-[#ff5c6c]/10 text-[#ff8a94]",
    badge: "border-[#ff5c6c]/25 bg-[#ff5c6c]/10 text-[#ff8a94]",
    ring: "border-[#ff5c6c]/50 bg-[#ff5c6c]/10 text-[#ffb3ba]",
  },
};

type FormValues = {
  title: string;
  recipient: Recipient;
  type: NotificationType;
  message: string;
};

type Errors = Partial<Record<"title" | "message", string>>;

const emptyForm: FormValues = {
  title: "",
  recipient: "students",
  type: "Инфо",
  message: "",
};

function formatCount(n: number) {
  return n.toLocaleString(intlLocale());
}

/** Сколько получили в ленту (у кого есть аккаунт) и прочитали — announcement_stats(). */
function ReadStats({ stat }: { stat: AnnouncementStats[string] | undefined }) {
  if (!stat)
    return (
      <span className="text-xs text-blk-muted">
        {tr("admin.notifications_view.poluchateley_s_akkauntom_net")}
      </span>
    );
  const all = stat.read === stat.recipients;
  return (
    <span
      className={`flex items-center gap-1 text-xs tabular-nums ${all ? "text-emerald-300" : "text-[#c9c9cf]"}`}
    >
      <CheckCheck className="size-3.5" />
      {tr("admin.notifications_view.prochitali_iz", { formatCount: formatCount(stat.read), formatCount2: formatCount(stat.recipients) })}
    </span>
  );
}

export function NotificationsView() {
  const db = useDatabase();
  const api = useDataApi();
  const now = useNow();
  const history = db.notifications;
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<NotificationType | "all">("all");
  const [freshId, setFreshId] = useState<string | null>(null);
  const [stats, setStats] = useState<AnnouncementStats>({});

  // Прочтения меняются у получателей — перечитываем при каждом обновлении истории
  useEffect(() => {
    let active = true;
    api.getAnnouncementStats().then(
      (next) => active && setStats(next),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [api, history]);

  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  function later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      timersRef.current.delete(t);
      fn();
    }, ms);
    timersRef.current.add(t);
  }

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;

    const title = form.title.trim();
    const message = form.message.trim();
    const next: Errors = {};
    if (!title) next.title = tr("common.announcement_modal.vvedite_zagolovok");
    if (!message) next.message = tr("admin.notifications_view.vvedite_tekst_soobscheniya");
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSending(true);
    const payload = { ...form, title, message };

    let id: string;
    try {
      // В демо-режиме (localStorage) изображаем задержку сервера рассылок
      if (api.source === "local")
        await new Promise((resolve) => later(() => resolve(null), 1200));
      ({ id } = await api.sendNotification(payload));
    } catch (e) {
      setSending(false);
      if (e instanceof DataError)
        toast.error(tr("admin.notifications_view.opoveschenie_ne_otpravleno"), { description: e.message });
      else throw e;
      return;
    }
    setFreshId(id);
    setSending(false);
    setForm(emptyForm);
    // Если новое сообщение скрыто фильтрами — сбрасываем их
    setQuery("");
    setTypeFilter("all");

    toast.success(tr("admin.notifications_view.opoveschenie_otpravleno"), {
      description: `«${title}» · ${recipientLabel(payload.recipient)} (${formatCount(recipientCount(db, payload.recipient))})`,
    });

    later(() => setFreshId((cur) => (cur === id ? null : cur)), 2500);
  }

  const normalizedQuery = query.trim().toLowerCase();
  const byType = (t: NotificationType | "all") =>
    history.filter((n) => t === "all" || n.type === t);
  const visible = byType(typeFilter).filter(
    (n) =>
      !normalizedQuery ||
      n.title.toLowerCase().includes(normalizedQuery) ||
      n.message.toLowerCase().includes(normalizedQuery) ||
      recipientLabel(n.recipient).toLowerCase().includes(normalizedQuery),
  );

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header>
        <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
          {tr("admin.notifications_view.centr_opovescheniy")}
        </h1>
        <p className="mt-1 text-sm text-blk-muted">
          {tr("admin.notifications_view.upravlenie_rassylkami_i_sistemnymi_uvedo")}
        </p>
      </header>

      <div className="mt-7 grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        {/* Compose */}
        <section className="rounded-2xl border border-blk-border bg-blk-card xl:sticky xl:top-7">
          <div className="flex items-center gap-3 border-b border-blk-border px-6 py-4">
            <Megaphone className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">{tr("admin.notifications_view.novoe_opoveschenie")}</h2>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <fieldset
              disabled={sending}
              className="flex flex-col gap-4 px-6 py-5"
            >
              <Field label={tr("common.announcement_modal.zagolovok")} error={errors.title}>
                <input
                  value={form.title}
                  maxLength={TITLE_MAX}
                  onChange={(e) => update("title", e.target.value)}
                  placeholder={tr("admin.notifications_view.naprimer_perenos_zanyatiya")}
                  className={fieldClass}
                />
              </Field>

              <Field label={tr("admin.notifications_view.poluchateli")}>
                <select
                  value={form.recipient}
                  onChange={(e) => update("recipient", e.target.value)}
                  className={fieldClass}
                >
                  {RECIPIENT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                  <optgroup label={tr("admin.notifications_view.konkretnaya_gruppa")}>
                    {db.groups.map(({ id: g }) => (
                      <option key={g} value={`group:${g}`}>
                        {tr("admin.notifications_view.gruppa", { g })}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <span className="flex items-center gap-1.5 text-xs text-blk-muted">
                  <Users className="size-3.5" />
                  {tr("admin.notifications_view.poluchat", { formatCount: formatCount(recipientCount(db, form.recipient)) })}
                </span>
              </Field>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-[#c9c9cf]">{tr("common.announcement_modal.tip")}</span>
                <div
                  role="radiogroup"
                  aria-label={tr("admin.notifications_view.tip_opovescheniya")}
                  className="grid grid-cols-3 gap-2"
                >
                  {NOTIFICATION_TYPES.map((t) => {
                    const { icon: Icon, ring } = typeMeta[t];
                    const active = form.type === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => update("type", t)}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                          active
                            ? ring
                            : "border-blk-border bg-(--blk-surface) text-[#c9c9cf] hover:border-(--blk-border-strong) hover:text-blk-text"
                        }`}
                      >
                        <Icon className="size-4" />
                        {valueLabel(t)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Field label={tr("admin.notifications_view.tekst_soobscheniya")} error={errors.message}>
                <textarea
                  value={form.message}
                  maxLength={MESSAGE_MAX}
                  onChange={(e) => update("message", e.target.value)}
                  rows={5}
                  placeholder={tr("admin.notifications_view.kratko_opishite_chto_proizoshlo_i")}
                  className={`${fieldClass} resize-none`}
                />
                <span className="self-end text-xs text-blk-muted tabular-nums">
                  {form.message.length}/{MESSAGE_MAX}
                </span>
              </Field>
            </fieldset>

            <div className="border-t border-blk-border px-6 py-4">
              <button
                type="submit"
                disabled={sending}
                className={`${primaryButtonClass} w-full justify-center disabled:cursor-wait disabled:opacity-70`}
              >
                {sending ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" />
                    {tr("admin.notifications_view.otpravka")}
                  </>
                ) : (
                  <>
                    <Send className="size-4" />
                    {tr("admin.notifications_view.otpravit_opoveschenie")}
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* History */}
        <section className="min-w-0 rounded-2xl border border-blk-border bg-blk-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
            <div className="flex items-center gap-3">
              <Inbox className="size-5 text-blk-accent" />
              <h2 className="text-lg font-medium">{tr("admin.notifications_view.istoriya_rassylok")}</h2>
              <span className="rounded-full bg-(--blk-surface-2) px-2 py-0.5 text-xs text-blk-muted tabular-nums">
                {history.length}
              </span>
            </div>
            <label className="flex w-full items-center gap-2.5 rounded-xl border border-blk-border bg-(--blk-surface) px-3 py-2 transition-colors focus-within:border-blk-accent/60 sm:w-64">
              <Search className="size-4 text-blk-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tr("admin.notifications_view.poisk_po_istorii")}
                className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
              />
              {query && (
                <button
                  type="button"
                  aria-label={tr("admin.dashboard_main.ochistit_poisk")}
                  onClick={() => setQuery("")}
                  className="text-blk-muted hover:text-blk-text"
                >
                  <X className="size-4" />
                </button>
              )}
            </label>
          </div>

          <div className="flex flex-wrap gap-2 px-6 pt-4">
            {(["all", ...NOTIFICATION_TYPES] as const).map((t) => {
              const active = typeFilter === t;
              const Icon = t === "all" ? null : typeMeta[t].icon;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTypeFilter(t)}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                      : "border-blk-border text-[#c9c9cf] hover:border-(--blk-border-strong) hover:text-blk-text"
                  }`}
                >
                  {Icon && <Icon className="size-3.5" />}
                  {valueLabel(t === "all" ? tr("admin.notifications_view.vse") : t)}
                  <span className="text-blk-muted tabular-nums">
                    {byType(t).length}
                  </span>
                </button>
              );
            })}
          </div>

          {visible.length > 0 ? (
            <ul className="flex flex-col gap-2 p-4">
              {visible.map((n) => {
                const { icon: Icon, tile, badge } = typeMeta[n.type];
                return (
                  <li
                    key={n.id}
                    className={`flex gap-4 rounded-xl border p-4 transition-colors duration-700 ${
                      n.id === freshId
                        ? "border-blk-accent/50 bg-blk-accent/5"
                        : "border-transparent hover:border-blk-border hover:bg-(--blk-surface)"
                    }`}
                  >
                    <div
                      className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tile}`}
                    >
                      <Icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">{n.title}</h3>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge}`}
                        >
                          {valueLabel(n.type)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm text-[#b5b5bd]">
                        {n.message}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-blk-muted">
                        <span className="flex items-center gap-1.5">
                          <Users className="size-3.5" />
                          {recipientLabel(n.recipient)} ·{" "}
                          {formatCount(recipientCount(db, n.recipient))}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Clock className="size-3.5" />
                          {formatSentAt(n.createdAt, now)}
                        </span>
                        <span className="ml-auto">
                          <ReadStats stat={stats[n.id]} />
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
              <Inbox className="size-8 text-blk-muted" />
              <p className="text-sm text-blk-muted">
                {valueLabel(history.length === 0
                  ? tr("admin.notifications_view.rassylok_poka_ne_bylo_otpravte")
                  : tr("admin.notifications_view.nichego_ne_naydeno_poprobuyte_izmenit"))}
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
