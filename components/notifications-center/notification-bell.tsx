"use client";

import { Bell, CheckCheck, Megaphone, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNow } from "@/components/ui/use-now";
import { opensInPlace, type InboxItem } from "@/lib/data";
import { AnnouncementModal } from "./announcement-modal";
import { InboxList } from "./inbox-list";
import { useInbox, type InboxRole } from "./use-inbox";
import { useInboxLink } from "./use-push";
import { tr } from "@/lib/i18n";

/** «9+» — бейдж не растягивается. */
export const badgeLabel = (n: number) => (n > 9 ? "9+" : String(n));

/**
 * Колокольчик веб-кабинета: бейдж непрочитанных и панель — лента,
 * «Прочитать все», шестерёнка — вкладка «Настройки»; преподавателю —
 * «Объявление группе». onOpen — переход в раздел кабинета по уведомлению.
 */
export function NotificationBell({
  role,
  onOpen,
  onSettings,
}: {
  role: InboxRole;
  onOpen: (item: InboxItem) => void;
  onSettings: () => void;
}) {
  const now = useNow();
  const { items, unread, markRead } = useInbox(role);
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function openItem(item: InboxItem) {
    if (!item.readAt) markRead([item.id]);
    if (opensInPlace(item.kind)) return; // раскрывается в списке
    setOpen(false);
    onOpen(item);
  }

  // Клик по push: объявление и ответ поддержки — раскрыть панель, остальное — в раздел
  useInboxLink(items, (item) => {
    if (!opensInPlace(item.kind)) return openItem(item);
    if (!item.readAt) markRead([item.id]);
    setOpen(true);
  });

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? tr("common.notification_bell.uvedomleniya_novyh", { unread }) : tr("common.notification_bell.uvedomleniya")}
        title={tr("common.notification_bell.uvedomleniya")}
        onClick={() => setOpen((v) => !v)}
        data-bell
        className="relative rounded-xl border border-blk-border p-2.5 text-blk-muted transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
      >
        <Bell className="size-4" />
        {unread > 0 && (
          <span data-bell-badge className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-blk-accent px-1 text-[10px] font-semibold text-(--blk-on-accent) tabular-nums">
            {badgeLabel(unread)}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={tr("common.notification_bell.uvedomleniya")}
          className="absolute top-full right-0 z-40 mt-2 flex max-h-[min(70vh,560px)] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-blk-border bg-blk-card shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center gap-2 border-b border-blk-border px-4 py-3">
            <h2 className="flex-1 text-sm font-medium">
              {tr("common.notification_bell.uvedomleniya")}
            </h2>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markRead(null)}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-blk-accent hover:bg-blk-accent/10"
              >
                <CheckCheck className="size-3.5" />
                {tr("common.notification_bell.prochitat_vse")}
              </button>
            )}
            <button
              type="button"
              aria-label={tr("common.titles.nastroyki")}
              title={tr("common.titles.nastroyki")}
              onClick={() => {
                setOpen(false);
                onSettings();
              }}
              className="rounded-lg p-1.5 text-blk-muted hover:text-blk-text"
            >
              <Settings className="size-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <InboxList items={items} now={now} onOpen={openItem} />
          </div>

          {role === "teacher" && (
            <div className="border-t border-blk-border p-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setComposing(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-(--blk-surface) hover:text-blk-accent"
              >
                <Megaphone className="size-4" />
                {tr("common.announcement_modal.obyavlenie_gruppe")}
              </button>
            </div>
          )}
        </div>
      )}

      {composing && <AnnouncementModal onClose={() => setComposing(false)} />}
    </div>
  );
}
