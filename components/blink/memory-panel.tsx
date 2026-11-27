"use client";

import { Brain, LoaderCircle, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Modal, ModalActions, secondaryButtonClass } from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { StatusBadge } from "@/components/glass/status-badge";
import { SchemaPendingError } from "@/lib/data/supabase";
import type { MemoryCategory } from "@/lib/blink/memory";
import {
  blinkMemoryApi,
  onMemoryChanged,
  type BlinkMemoryState,
} from "@/lib/blink/memory-client";
import { lazyMap, tr } from "@/lib/i18n";

const CATEGORY: Record<MemoryCategory, string> = lazyMap(() => ({
  goal: tr("common.blink_memory.cat_goal"),
  weak_subject: tr("common.blink_memory.cat_weak_subject"),
  strong_subject: tr("common.blink_memory.cat_strong_subject"),
  learning_style: tr("common.blink_memory.cat_learning_style"),
  answer_format: tr("common.blink_memory.cat_answer_format"),
  language: tr("common.blink_memory.cat_language"),
  plan: tr("common.blink_memory.cat_plan"),
  other: tr("common.blink_memory.cat_other"),
}));

/**
 * «Память Blink» (профиль студента и преподавателя — экран мобилки, вкладка
 * «Настройки» веба): переключатель, список фактов, удалить один, «Очистить
 * всё». Факты пишет только сервер после ответов Blink (memory-server.ts);
 * пользователь видит и удаляет только свои (RLS). «Blink запомнил» в чате —
 * memoryChanged(): открытый экран перечитывает список.
 */
export function BlinkMemoryPanel({
  nested = false,
}: {
  /** Внутри карточки настроек (веб): вложенные блоки — подложка --blk-surface */
  nested?: boolean;
}) {
  const box = nested ? "bg-(--blk-surface)" : "bg-blk-card";
  const [state, setState] = useState<BlinkMemoryState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const reload = useCallback(() => {
    blinkMemoryApi
      .load()
      .then((s) => {
        setState(s);
        setMessage(null);
      })
      .catch((e) =>
        setMessage(
          e instanceof SchemaPendingError
            ? e.message
            : tr("common.blink_memory.load_error"),
        ),
      );
  }, []);

  useEffect(() => {
    reload();
    return onMemoryChanged(reload);
  }, [reload]);

  async function toggle() {
    if (!state) return;
    const next = !state.enabled;
    setBusy("switch");
    try {
      await blinkMemoryApi.setEnabled(next);
      setState({ ...state, enabled: next });
      toast.success(
        next
          ? tr("common.blink_memory.toast_on")
          : tr("common.blink_memory.toast_off"),
      );
    } catch (e) {
      toastDataError(e, tr("common.blink_memory.save_error"));
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    setBusy(id);
    try {
      await blinkMemoryApi.remove(id);
      setState((s) => s && { ...s, facts: s.facts.filter((f) => f.id !== id) });
      toast.success(tr("common.blink_memory.deleted"));
    } catch (e) {
      toastDataError(e, tr("common.blink_memory.save_error"));
    } finally {
      setBusy(null);
    }
  }

  async function clear(e: FormEvent) {
    e.preventDefault();
    setBusy("clear");
    try {
      await blinkMemoryApi.clear();
      setState((s) => s && { ...s, facts: [] });
      setConfirmClear(false);
      toast.success(tr("common.blink_memory.cleared"));
    } catch (err) {
      toastDataError(err, tr("common.blink_memory.save_error"));
    } finally {
      setBusy(null);
    }
  }

  if (message)
    return (
      <p className={`rounded-2xl ${box} px-4 py-6 text-center text-sm text-blk-muted`}>
        {message}
      </p>
    );
  if (!state)
    return (
      <p className="flex items-center gap-2 px-1 py-4 text-sm text-blk-muted">
        <LoaderCircle className="size-4 animate-spin" />
        {tr("common.blink_memory.loading")}
      </p>
    );

  const on = state.enabled && state.allowed;
  // Статус рядом с заголовком: выключено учреждением — главнее своего выбора
  const status = !state.allowed
    ? { tone: "neutral" as const, text: tr("common.blink_memory.status_institution") }
    : state.enabled
      ? { tone: "success" as const, text: tr("common.blink_memory.status_on") }
      : { tone: "neutral" as const, text: tr("common.blink_memory.status_off") };
  return (
    <div className="flex flex-col gap-4" data-blink-memory>
      <div className={`flex items-start justify-between gap-4 rounded-2xl ${box} px-4 py-3.5`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p id="blink-memory-switch" className="text-sm font-medium">
              {tr("common.blink_memory.title")}
            </p>
            <StatusBadge tone={status.tone} dot data-blink-memory-status>
              {status.text}
            </StatusBadge>
          </div>
          <p className="mt-1 text-sm text-blk-muted">
            {!state.allowed
              ? tr("common.blink_memory.institution_off")
              : state.enabled
                ? tr("common.blink_memory.hint_on")
                : tr("common.blink_memory.hint_off")}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="blink-memory-switch"
          disabled={!state.allowed || busy === "switch"}
          onClick={() => void toggle()}
          title={!state.allowed ? tr("common.blink_memory.institution_off") : undefined}
          className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors before:absolute before:-inset-2.5 disabled:cursor-not-allowed ${!state.allowed ? "opacity-40 grayscale" : "disabled:opacity-60"} ${
            on
              ? "border-blk-accent/60 bg-blk-accent"
              : "border-blk-border bg-(--blk-surface-2)"
          }`}
        >
          <span
            className={`inline-block size-4.5 rounded-full bg-white shadow transition-transform ${
              on ? "translate-x-5.5" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>

      {state.facts.length === 0 ? (
        <div className={`flex items-start gap-3 rounded-2xl ${box} px-4 py-4`}>
          <Brain className="mt-0.5 size-5 shrink-0 text-blk-accent" aria-hidden />
          <p className="text-sm text-blk-muted">
            {tr("common.blink_memory.empty")}
          </p>
        </div>
      ) : (
        <>
          <ul
            aria-label={tr("common.blink_memory.title")}
            className={`divide-y divide-blk-border rounded-2xl ${box}`}
          >
            {state.facts.map((f) => (
              <li key={f.id} className="flex items-center gap-2 py-1 pr-1 pl-4">
                <div className="min-w-0 flex-1 py-2">
                  <p className="text-xs text-blk-muted">{CATEGORY[f.category]}</p>
                  <p data-selectable className="text-sm [overflow-wrap:anywhere]">
                    {f.fact}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void remove(f.id)}
                  aria-label={tr("common.blink_memory.delete", { fact: f.fact })}
                  className="flex size-11 shrink-0 items-center justify-center rounded-xl text-blk-muted transition-colors hover:text-[#ff8fae] disabled:opacity-50"
                >
                  {busy === f.id ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Trash2 className="size-4" />
                  )}
                </button>
              </li>
            ))}
          </ul>
          <p className="px-1 text-sm text-blk-muted">
            {tr("common.blink_memory.empty")}
          </p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirmClear(true)}
            className={`${secondaryButtonClass} self-start`}
          >
            <Trash2 className="size-4" />
            {tr("common.blink_memory.clear")}
          </button>
        </>
      )}

      {confirmClear && (
        <Modal
          title={tr("common.blink_memory.clear_title")}
          onClose={() => setConfirmClear(false)}
        >
          <form onSubmit={(e) => void clear(e)}>
            <p className="px-6 py-5 text-sm text-blk-muted">
              {tr("common.blink_memory.clear_text")}
            </p>
            <ModalActions
              submitLabel={tr("common.blink_memory.clear_submit")}
              onCancel={() => setConfirmClear(false)}
              pending={busy === "clear"}
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
