"use client";

import { CheckCheck } from "lucide-react";
import { opensInPlace, type InboxItem } from "@/lib/data";
import { InboxList } from "./inbox-list";
import type { Inbox } from "./use-inbox";
import { useInboxLink } from "./use-push";
import { tr } from "@/lib/i18n";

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
