"use client";

import { useEffect } from "react";

/**
 * Браузер может вернуть страницу по «Назад» из bfcache — со старым DOM и
 * данными, без запросов к серверу. После выхода это показало бы кабинет.
 * Такую страницу перезагружаем: сессия проверится заново (RoleGate / proxy).
 */
export function BackForwardGuard() {
  useEffect(() => {
    function onPageShow(e: PageTransitionEvent) {
      if (e.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  return null;
}
