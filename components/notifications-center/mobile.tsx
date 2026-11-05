"use client";

import { Bell, CheckCheck } from "lucide-react";
import { opensInPlace, type InboxItem } from "@/lib/data";
import { InboxList } from "./inbox-list";
import { badgeLabel } from "./notification-bell";
import type { Inbox } from "./use-inbox";
import { useInboxLink } from "./use-push";
import { tr } from "@/lib/i18n";

/** Колокольчик в шапке мобилки (/m/student, /m/teacher). */
export function MobileBellButton({
  unread,
  onClick,
}: {
  unread: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={unread ? tr("common.notification_bell.uvedomleniya_novyh", { unread }) : tr("common.notification_bell.uvedomleniya")}
      className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl border border-blk-border bg-blk-card text-[#c9c9cf]"
    >
      <Bell className="size-5" />
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-blk-accent px-1 text-sm leading-none font-semibold text-[#1a1014] tabular-nums">
          {badgeLabel(unread)}
        </span>
      )}
    </button>
  );
}

/**
 * Экран «Уведомления» мобилки. Клик по уведомлению отмечает его прочитанным;
 * объявление раскрывается, остальные — onOpen (переход в раздел).
 * Клик по push — так же; объявление — onShow (показать этот экран).
 */
export function NotificationsScreen({
  inbox,
  now,
  onOpen,
  onShow,
}: {
  inbox: Inbox;
  now: Date | null;
  onOpen: (item: InboxItem) => void;
  onShow: () => void;
}) {
  useInboxLink(inbox.items, (item) => {
    if (!item.readAt) inbox.markRead([item.id]);
    if (opensInPlace(item.kind)) onShow();
    else onOpen(item);
  });

  return (
    <div className="flex flex-col gap-2">
      {inbox.unread > 0 && (
        <button
          type="button"
          onClick={() => inbox.markRead(null)}
          className="flex items-center gap-1.5 self-end rounded-xl px-3 py-2 text-sm text-blk-accent"
        >
          <CheckCheck className="size-4" />
          {tr("common.notification_bell.prochitat_vse")}
        </button>
      )}
      <div className="rounded-2xl bg-blk-card p-1.5">
        <InboxList
          items={inbox.items}
          now={now}
          mobile
          onOpen={(item) => {
            if (!item.readAt) inbox.markRead([item.id]);
            if (!opensInPlace(item.kind)) onOpen(item);
          }}
        />
      </div>
    </div>
  );
}
