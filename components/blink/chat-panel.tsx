"use client";

import {
  Check,
  PanelLeftClose,
  Pencil,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  BLINK_CHAT_TITLE_MAX,
  blinkChatGroup,
  blinkChatTitle,
  blinkHistoryKey,
  deviceStorage,
  loadBlinkChats,
  renameBlinkChat,
  saveBlinkChats,
  subscribeBlinkChats,
  type BlinkChatGroup,
  type BlinkChatThread,
  type BlinkChats,
} from "@/lib/blink/history";
import { attachmentsLabel } from "@/lib/blink/attachments";
import { removeAttachments } from "@/lib/blink/attachments-client";
import { tr } from "@/lib/i18n";
import { useNow } from "@/components/ui/use-now";
import { BlinkMark } from "./blink-entry";

const EMPTY: BlinkChats = { active: "", chats: [] };
/** Снимок для useSyncExternalStore: тот же объект, пока строка в хранилище та же. */
const cache = new Map<string, { raw: string | null; state: BlinkChats }>();

function snapshot(account: string | null): BlinkChats {
  if (!account) return EMPTY;
  let raw: string | null = null;
  try {
    raw = deviceStorage()?.getItem(blinkHistoryKey(account)) ?? null;
  } catch {
    raw = null;
  }
  const hit = cache.get(account);
  if (hit && hit.raw === raw) return hit.state;
  const state = loadBlinkChats(account);
  cache.set(account, { raw, state });
  return state;
}

/** Чаты аккаунта на устройстве; обновляются при каждой записи (и из других вкладок). */
export function useBlinkChats(account: string | null): BlinkChats {
  return useSyncExternalStore(
    subscribeBlinkChats,
    () => snapshot(account),
    () => EMPTY,
  );
}

const GROUPS: BlinkChatGroup[] = ["today", "yesterday", "earlier"];
const GROUP_LABEL: Record<BlinkChatGroup, () => string> = {
  today: () => tr("common.blink_chats.segodnya"),
  yesterday: () => tr("common.blink_chats.vchera"),
  earlier: () => tr("common.blink_chats.ranee"),
};

const filesOf = (chat: BlinkChatThread) =>
  chat.messages.flatMap((m) =>
    m.role === "user" ? (m.attachments ?? []).map((a) => a.path) : [],
  );

function title(chat: BlinkChatThread) {
  const text = blinkChatTitle(chat);
  if (text) return text;
  const files = chat.messages.flatMap((m) =>
    m.role === "user" ? (m.attachments ?? []) : [],
  );
  return files.length
    ? attachmentsLabel(files)
    : tr("common.blink_chats.bez_nazvaniya");
}

/**
 * Панель истории чатов Blink (веб): «Новый чат», чаты по дням (Сегодня /
 * Вчера / Ранее), открытый подсвечен; переименовать и удалить («Отменить» в
 * тосте). Без backdrop-filter: подложка — сплошная полупрозрачная.
 */
export function BlinkChatPanel({
  account,
  chats,
  busy,
  onSelect,
  onNew,
  onCollapse,
  collapseLabel,
}: {
  account: string;
  chats: BlinkChats;
  /** Ответ печатается: переключать чаты нельзя (ответ пришёл бы не туда) */
  busy: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onCollapse: () => void;
  collapseLabel: string;
}) {
  // Группы по дням — от «сейчас» (на сервере и при гидратации — всё «Ранее»)
  const now = useNow()?.getTime() ?? 0;
  const [editing, setEditing] = useState<string | null>(null);

  function remove(chat: BlinkChatThread) {
    const before = loadBlinkChats(account);
    const rest = before.chats.filter((c) => c.id !== chat.id);
    const active =
      before.active === chat.id ? (rest[0]?.id ?? before.active) : before.active;
    saveBlinkChats(account, { active, chats: rest });
    if (before.active === chat.id) onSelect(active);
    let undone = false;
    // Файлы чата — из Storage, только когда «Отменить» уже не нажать
    const purge = () => {
      if (!undone) void removeAttachments(filesOf(chat));
    };
    toast(tr("common.blink_chats.udalen"), {
      action: {
        label: tr("common.blink_chats.otmenit"),
        onClick: () => {
          undone = true;
          const now = loadBlinkChats(account);
          saveBlinkChats(account, {
            active: now.active,
            chats: [chat, ...now.chats.filter((c) => c.id !== chat.id)],
          });
        },
      },
      onAutoClose: purge,
      onDismiss: purge,
    });
  }

  const groups = GROUPS.map((g) => ({
    group: g,
    items: chats.chats.filter((c) => blinkChatGroup(c.updatedAt, now) === g),
  })).filter((g) => g.items.length);

  return (
    <nav
      aria-label={tr("common.blink_chats.chaty")}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="flex items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <BlinkMark soft />
        <span className="flex-1 text-base font-semibold">Blink</span>
        <button
          type="button"
          onClick={onCollapse}
          aria-label={collapseLabel}
          title={collapseLabel}
          className="rounded-xl p-2 text-blk-muted hover:text-blk-text focus-visible:outline-2 focus-visible:outline-blk-accent"
        >
          <PanelLeftClose className="size-5" />
        </button>
      </div>
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={onNew}
          disabled={busy}
          className="g-pressable flex w-full items-center gap-2.5 rounded-xl border border-blk-border bg-(--blk-surface) px-3 py-2.5 text-sm font-medium hover:border-blk-accent/50 disabled:opacity-50"
        >
          <SquarePen className="size-4 text-blk-accent" />
          {tr("common.blink_chats.novyy_chat")}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.length === 0 && (
          <p className="px-3 py-6 text-sm text-blk-muted">
            {tr("common.blink_chats.pusto")}
          </p>
        )}
        {groups.map(({ group, items }) => (
          <section key={group} className="pt-3">
            <h3 className="px-3 pb-1 text-xs font-medium tracking-wide text-blk-muted uppercase">
              {GROUP_LABEL[group]()}
            </h3>
            <ul className="flex flex-col gap-0.5">
              {items.map((chat) => (
                <li key={chat.id}>
                  {editing === chat.id ? (
                    <RenameField
                      initial={chat.title ?? blinkChatTitle(chat) ?? ""}
                      onDone={(value) => {
                        setEditing(null);
                        if (value !== null)
                          renameBlinkChat(account, chat.id, value);
                      }}
                    />
                  ) : (
                    <ChatRow
                      label={title(chat)}
                      active={chat.id === chats.active}
                      disabled={busy && chat.id !== chats.active}
                      onOpen={() => onSelect(chat.id)}
                      onRename={() => setEditing(chat.id)}
                      onDelete={() => remove(chat)}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="border-t border-blk-border/60 px-4 py-3 text-xs leading-snug text-blk-muted">
        {tr("common.blink_chats.na_ustroystve")}
      </p>
    </nav>
  );
}

function ChatRow({
  label,
  active,
  disabled,
  onOpen,
  onRename,
  onDelete,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      data-blink-chat-row
      data-active={active || undefined}
      className={`group flex items-center rounded-xl ${
        active
          ? "bg-[color-mix(in_srgb,var(--color-blk-accent)_14%,transparent)] text-blk-text"
          : "text-[#c9c9cf] hover:bg-(--blk-surface)"
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        aria-current={active ? "page" : undefined}
        className="min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-blk-accent disabled:opacity-50"
      >
        {label}
      </button>
      {/* Действия — по наведению и фокусу; у открытого чата — всегда */}
      <span
        className={`shrink-0 pr-1 ${active ? "flex" : "hidden group-focus-within:flex group-hover:flex"}`}
      >
        <button
          type="button"
          onClick={onRename}
          aria-label={tr("common.blink_chats.pereimenovat")}
          title={tr("common.blink_chats.pereimenovat")}
          className="rounded-lg p-1.5 text-blk-muted hover:text-blk-text focus-visible:outline-2 focus-visible:outline-blk-accent"
        >
          <Pencil className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={disabled}
          aria-label={tr("common.blink_chats.udalit")}
          title={tr("common.blink_chats.udalit")}
          className="rounded-lg p-1.5 text-blk-muted hover:text-[#ff8a94] focus-visible:outline-2 focus-visible:outline-blk-accent"
        >
          <Trash2 className="size-3.5" />
        </button>
      </span>
    </div>
  );
}

/** Поле имени: Enter или потеря фокуса — сохранить, Escape — отмена (null). */
function RenameField({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <div className="flex items-center gap-1 rounded-xl bg-(--blk-surface) px-1.5 py-1">
      <input
        autoFocus
        value={value}
        maxLength={BLINK_CHAT_TITLE_MAX}
        aria-label={tr("common.blink_chats.nazvanie")}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => finish(value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(value);
          if (e.key === "Escape") finish(null);
        }}
        className="min-w-0 flex-1 rounded-lg border border-blk-accent/50 bg-transparent px-2 py-1 text-sm outline-none"
      />
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => finish(value)}
        aria-label={tr("common.blink_chats.pereimenovat")}
        className="rounded-lg p-1.5 text-blk-accent"
      >
        <Check className="size-4" />
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => finish(null)}
        aria-label={tr("common.modal.zakryt")}
        className="rounded-lg p-1.5 text-blk-muted"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
