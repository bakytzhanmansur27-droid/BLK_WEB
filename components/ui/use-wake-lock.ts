"use client";

import { useEffect } from "react";

/**
 * Не даёт экрану погаснуть, пока active (Screen Wake Lock API). Браузер
 * снимает блокировку, когда вкладка уходит в фон, — при возврате берём
 * заново. Нет поддержки или отказ — просто ничего не делаем.
 */
export function useWakeLock(active = true) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      if (document.visibilityState !== "visible" || lock) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) {
          void next.release();
          return;
        }
        lock = next;
        lock.addEventListener("release", () => {
          lock = null;
        });
      } catch {
        // Режим энергосбережения, нет жеста пользователя и т.п.
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [active]);
}
