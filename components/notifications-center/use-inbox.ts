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

export type InboxRole = "student" | "teacher";

export type Inbox = {
  items: InboxItem[];
  unread: number;
  /** Отметить прочитанными (null — все); ошибка — тостом. */
  markRead: (ids: string[] | null) => void;
};

/**
 * Своя лента уведомлений. Вызывать один раз на кабинет (шапка / оболочка
 * мобилки): заодно просит базу проверить напоминания о дедлайнах.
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

  const markRead = useCallback(
    (ids: string[] | null) => {
      api.markInboxRead(ids).catch((e: Error) =>
        toast.error("Не удалось отметить прочитанным", {
          description: e.message,
        }),
      );
    },
    [api],
  );

  return { items, unread: unreadCount(items), markRead };
}
