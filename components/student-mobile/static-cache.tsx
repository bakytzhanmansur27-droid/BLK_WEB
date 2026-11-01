"use client";

import { useEffect } from "react";

/**
 * Мобилка (/m/*) как приложение: service worker (public/sw.js — тот же, что
 * у push) держит неизменяемую статику (/_next/static, иконки) в Cache
 * Storage — повторный запуск, особенно PWA на iOS, где HTTP-кеш живёт
 * недолго, не скачивает JS и шрифты заново. Страницы и данные не кешируются.
 * Регистрация — после load и только в продакшен-сборке.
 */
export function StaticCache() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    const register = () =>
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {});
    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
