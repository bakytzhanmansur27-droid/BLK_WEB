import { useSyncExternalStore } from "react";

let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/**
 * Текущее время, обновляется раз в 30 секунд.
 * На сервере и при гидратации — null, чтобы не было рассинхрона разметки.
 */
export function useNow(): Date | null {
  const ts = useSyncExternalStore(
    subscribe,
    () => now,
    () => 0,
  );
  return ts ? new Date(ts) : null;
}
