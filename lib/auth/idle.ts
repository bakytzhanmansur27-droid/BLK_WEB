/**
 * Таймаут неактивности админа и разработчика (IdleTimeout): правила без
 * React — их проверяет scripts/security.test.ts с подменой времени.
 */
export const IDLE_LIMIT_MS = 30 * 60_000;
/** За сколько до выхода показать «Сессия скоро завершится» */
export const IDLE_WARN_BEFORE_MS = 60_000;

/**
 * Что делать в момент now: last — последнее действие в этой вкладке, stored —
 * отметка из localStorage (действие в любой другой вкладке), берётся позднее.
 * left — сколько осталось до выхода.
 */
export function idleState(last: number, stored: number | null, now: number) {
  const latest = Math.max(last, stored ?? 0);
  const left = IDLE_LIMIT_MS - (now - latest);
  return {
    last: latest,
    left,
    phase:
      left <= 0
        ? ("expired" as const)
        : left <= IDLE_WARN_BEFORE_MS
          ? ("warn" as const)
          : ("active" as const),
  };
}
