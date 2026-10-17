"use client";

import { useEffect } from "react";
import { useDataStatus } from "@/lib/data/provider";
import { setSentryUser } from "@/lib/sentry/bridge";

/**
 * Кто вошёл — для событий Sentry: только id аккаунта и роль (без email,
 * ФИО, учреждения). Рендерится в корневом layout, только когда задан DSN.
 */
export function SentryUser() {
  const status = useDataStatus();
  const user = status.state === "ready" ? status.user : null;
  const id = user?.id ?? null;
  const role = user?.role ?? null;
  useEffect(() => {
    if (status.state === "loading") return;
    setSentryUser(id && role ? { id, role } : null);
  }, [status.state, id, role]);
  return null;
}
