"use client";

import { useEffect, useState } from "react";
import { paymentsApi } from "@/lib/data/payments-api";

/**
 * Сколько чеков ждут проверки — счётчик у «Оплаты» в сайдбаре админки (у
 * админа нет ленты уведомлений). Перечитывается при смене страницы и
 * возврате во вкладку; ошибка (нет миграции, сеть) — просто без счётчика.
 */
export function usePendingReceipts(pathname: string) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      paymentsApi
        .pendingCount()
        .then((n) => alive && setCount(n))
        .catch(() => alive && setCount(0));
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname]);

  return count;
}
