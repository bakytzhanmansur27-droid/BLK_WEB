"use client";

import { useCallback, useEffect, useMemo } from "react";
import { toast } from "sonner";
import {
  ownInbox,
  studentOwner,
  teacherOwner,
  unreadCount,
  type InboxItem,
} from "@/lib/data";
import { useDataApi, useDatabase, useSessionIds } from "@/lib/data/provider";
import { usePushSync } from "./use-push";
import { tr } from "@/lib/i18n";

export type InboxRole = "student" | "teacher";

/** Как часто перечитывать ленту, пока приложение на экране. */
const INBOX_POLL_MS = 60_000;
const REFRESH_DEBOUNCE_MS = 2_000;

export type Inbox = {
  items: InboxItem[];
  unread: number;
  /** Отметить прочитанными (null — все); ошибка — тостом. */
  markRead: (ids: string[] | null) => void;
};

/**
 * Своя лента уведомлений. Вызывать один раз на кабинет (шапка / оболочка
 * мобилки): заодно просит базу проверить напоминания о дедлайнах и
 * обновляет push-подписку этого браузера.
 */
export function useInbox(role: InboxRole): Inbox {
  const db = useDatabase();
  const api = useDataApi();
  const { studentId, teacherId } = useSessionIds();
  // В демо лента общая на всех — берём строки своего кабинета
  const owner =
    api.source === "local"
      ? role === "student"
        ? studentOwner(studentId ?? "")
        : teacherOwner(teacherId ?? "")
      : null;
  const inbox = db.inbox;
  const items = useMemo(() => ownInbox(inbox, owner), [inbox, owner]);

  useEffect(() => {
    if (role === "student") api.checkDeadlines().catch(() => {});
  }, [api, role]);

  usePushSync();

  // Подстраховка к Realtime: телефон усыпляет вкладку/PWA и рвёт соединение —
  // при возврате в приложение и раз в минуту (пока оно на экране) перечитываем ленту
  useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      // focus и visibilitychange приходят парой — один запрос
      if (Date.now() - last < REFRESH_DEBOUNCE_MS) return;
      last = Date.now();
      api.refreshInbox().catch(() => {});
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    const timer = setInterval(refresh, INBOX_POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      clearInterval(timer);
    };
  }, [api]);

  const markRead = useCallback(
    (ids: string[] | null) => {
      api.markInboxRead(ids).catch((e: Error) =>
        toast.error(tr("common.use_inbox.ne_udalos_otmetit_prochitannym"), {
          description: e.message,
        }),
      );
    },
    [api],
  );

  return { items, unread: unreadCount(items), markRead };
}
