/**
 * «Telegram-дежурный»: чистые правила без сети и базы — время Алматы, тихие
 * часы, кулдауны и «восстановилось», пороги алертов, дайджест входов.
 * Проверки — scripts/telegram-duty.test.ts.
 */

/** Asia/Almaty — UTC+5 круглый год (без перехода на летнее время). */
export const ALMATY_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Пилот: группа и дата старта (env PILOT_GROUP_CODE / PILOT_START). */
export const DEFAULT_PILOT_GROUP = "ПРПО-1";
export const DEFAULT_PILOT_START = "2026-11-30";

export function pilotConfig(env: Record<string, string | undefined> = process.env) {
  const group = env.PILOT_GROUP_CODE?.trim() || DEFAULT_PILOT_GROUP;
  const raw = env.PILOT_START?.trim();
  const start = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : DEFAULT_PILOT_START;
  return { group, start };
}

/** Тихие часы (Алматы): 23:00–07:00 — некритичное не шлём, копим до утра. */
export const QUIET_FROM_HOUR = 23;
export const QUIET_TO_HOUR = 7;

/** Час по Алматы (0–23). */
export const almatyHour = (now: Date) =>
  new Date(now.getTime() + ALMATY_OFFSET_MS).getUTCHours();

export function isQuietHours(now: Date) {
  const h = almatyHour(now);
  return h >= QUIET_FROM_HOUR || h < QUIET_TO_HOUR;
}

/** Дата по Алматы «ГГГГ-ММ-ДД». */
export const almatyDate = (now: Date) =>
  new Date(now.getTime() + ALMATY_OFFSET_MS).toISOString().slice(0, 10);

/** Начало дня «ГГГГ-ММ-ДД» по Алматы — момент UTC. */
export const almatyDayStart = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - ALMATY_OFFSET_MS);

/** День недели по Алматы: 0 — Пн … 6 — Вс. */
export const almatyWeekday = (now: Date) =>
  (new Date(now.getTime() + ALMATY_OFFSET_MS).getUTCDay() + 6) % 7;

/** Сдвиг даты «ГГГГ-ММ-ДД» на n дней. */
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** «ДД.ММ» из «ГГГГ-ММ-ДД». */
export const shortDate = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

export type Range = { from: Date; to: Date; label: string };

/**
 * Периоды сводки на момент now: вчера (полный день Алматы), неделя — 7 дней
 * до сегодня, прошлая неделя — 7 дней до неё; накопительно — со старта пилота.
 */
export function reportRanges(now: Date, pilotStart: string) {
  const today = almatyDate(now);
  const yesterday = addDays(today, -1);
  const day = (from: string, to: string, label: string): Range => ({
    from: almatyDayStart(from),
    to: almatyDayStart(to),
    label,
  });
  return {
    today,
    yesterday: day(yesterday, today, shortDate(yesterday)),
    week: day(addDays(today, -7), today, `${shortDate(addDays(today, -7))}–${shortDate(yesterday)}`),
    prevWeek: day(
      addDays(today, -14),
      addDays(today, -7),
      `${shortDate(addDays(today, -14))}–${shortDate(addDays(today, -8))}`,
    ),
    pilot: day(pilotStart, today, `с ${shortDate(pilotStart)}`),
    pilotStarted: pilotStart <= yesterday,
    isMonday: almatyWeekday(now) === 0,
  };
}

/** Сводка «за последние N дней» (?days=N): допустимые N. */
export const REPORT_DAYS_MIN = 1;
export const REPORT_DAYS_MAX = 60;

/**
 * ?days= из адреса: null — параметра нет, "invalid" — не целое число
 * в пределах REPORT_DAYS_MIN…REPORT_DAYS_MAX (только цифры, без знаков).
 */
export function parseReportDays(value: string | null): number | null | "invalid" {
  if (value === null) return null;
  if (!/^\d{1,3}$/.test(value)) return "invalid";
  const n = Number(value);
  return n >= REPORT_DAYS_MIN && n <= REPORT_DAYS_MAX ? n : "invalid";
}

/**
 * N полных дней Алматы до сегодня и N дней перед ними. Подпись — «ДД.ММ–ДД.ММ»,
 * у одного дня — «ДД.ММ».
 */
export function periodRanges(now: Date, days: number) {
  const today = almatyDate(now);
  const range = (from: string, to: string): Range => {
    const last = addDays(to, -1);
    return {
      from: almatyDayStart(from),
      to: almatyDayStart(to),
      label: from === last ? shortDate(from) : `${shortDate(from)}–${shortDate(last)}`,
    };
  };
  const start = addDays(today, -days);
  return { cur: range(start, today), prev: range(addDays(start, -days), start) };
}

/** «1 день», «3 дня», «14 дней», «21 день». */
export function daysWord(n: number) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} день`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} дня`;
  return `${n} дней`;
}

// -----------------------------------------------------------------------------
// Кулдауны и «восстановилось»
// -----------------------------------------------------------------------------

export type AlertState = { alerting: boolean; lastAlertAt: number | null };
export type AlertAction = "alert" | "recovered" | "none";

/**
 * Шаг алерта: сработал впервые — alert; продолжается — повтор не раньше
 * кулдауна; прошёл — один раз recovered.
 */
export function alertStep(
  state: AlertState,
  firing: boolean,
  now: number,
  cooldownMs: number,
): { action: AlertAction; next: AlertState } {
  if (firing) {
    if (!state.alerting || state.lastAlertAt === null || now - state.lastAlertAt >= cooldownMs)
      return { action: "alert", next: { alerting: true, lastAlertAt: now } };
    return { action: "none", next: state };
  }
  if (state.alerting)
    return { action: "recovered", next: { alerting: false, lastAlertAt: state.lastAlertAt } };
  return { action: "none", next: state };
}

// -----------------------------------------------------------------------------
// Пороги алертов
// -----------------------------------------------------------------------------

export const AI_WINDOW_MIN = 15;
export const AI_MIN_REQUESTS = 5;
export const AI_ERROR_SHARE = 0.4;
export const AI_COOLDOWN_MS = 60 * 60 * 1000;

export const SERVER_WINDOW_MIN = 10;
export const SERVER_TOTAL_MIN = 10;
export const SERVER_ROUTE_MIN = 5;
export const SERVER_COOLDOWN_MS = 30 * 60 * 1000;

export const LOGIN_WINDOW_MIN = 10;
export const LOGIN_FAIL_MIN = 15;
export const LOGIN_FAIL_SHARE = 0.5;
export const LOGIN_COOLDOWN_MS = 30 * 60 * 1000;

/** Статусы ai_usage, которые не считаются ошибкой (blocked — фильтр выхода сработал как надо). */
const AI_OK = new Set(["ok", "fallback", "blocked"]);
export const isAiError = (status: string) => !AI_OK.has(status);

export type AiRow = {
  status: string;
  model: string | null;
  fallback_used: boolean;
  input_chars: number;
  output_chars: number;
};

/**
 * Строка вызова, а не «обработанная попытка» (logAiUsage пишет их с
 * fallback_used, нулевыми длинами и моделью; итог вызова — отдельной строкой).
 */
export const isCallRow = (r: AiRow) =>
  !(r.fallback_used && r.model !== null && r.input_chars === 0 && r.output_chars === 0 &&
    (r.status === "quota_429" || r.status === "overloaded"));

export function aiWindow(rows: AiRow[]) {
  const calls = rows.filter(isCallRow);
  const errors = calls.filter((r) => isAiError(r.status));
  const byStatus = new Map<string, number>();
  for (const r of errors) byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
  const main = [...byStatus.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const firing =
    calls.length >= AI_MIN_REQUESTS && errors.length / calls.length >= AI_ERROR_SHARE;
  return { total: calls.length, errors: errors.length, main, firing };
}

export function serverWindow(counts: { label: string; n: number }[]) {
  const byRoute = new Map<string, number>();
  for (const c of counts) byRoute.set(c.label, (byRoute.get(c.label) ?? 0) + c.n);
  const total = [...byRoute.values()].reduce((a, b) => a + b, 0);
  const routes = [...byRoute.entries()].sort((a, b) => b[1] - a[1]);
  const firing = total >= SERVER_TOTAL_MIN || routes.some(([, n]) => n >= SERVER_ROUTE_MIN);
  return { total, routes, firing };
}

export function loginWindow(ok: number, fail: number) {
  const total = ok + fail;
  const firing = fail >= LOGIN_FAIL_MIN && total > 0 && fail / total >= LOGIN_FAIL_SHARE;
  return { ok, fail, total, firing };
}

// -----------------------------------------------------------------------------
// Дайджест первых входов
// -----------------------------------------------------------------------------

export const DIGEST_MIN_NEW = 3;
export const DIGEST_MAX_WAIT_MS = 30 * 60 * 1000;

/**
 * Слать ли дайджест: накопилось ≥ 3 новых или прошло ≥ 30 мин с прошлого и
 * есть хоть один; в тихие часы — никогда (копится до утренней сводки).
 */
export function digestDue(pending: number, lastSentAt: number | null, now: Date) {
  if (pending <= 0 || isQuietHours(now)) return false;
  if (pending >= DIGEST_MIN_NEW) return true;
  return lastSentAt === null || now.getTime() - lastSentAt >= DIGEST_MAX_WAIT_MS;
}

// -----------------------------------------------------------------------------
// Доли и сравнения
// -----------------------------------------------------------------------------

/** Доля в процентах (целое), null — делить не на что. */
export const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : null;

/** Изменение к прошлому периоду: «↑ 25%», «↓ 10%», «→ 0%», «новое», «—». */
export function trend(current: number, previous: number) {
  if (previous === 0) return current === 0 ? "→ 0%" : "↑ новое";
  const change = Math.round(((current - previous) / previous) * 100);
  if (change > 0) return `↑ ${change}%`;
  if (change < 0) return `↓ ${Math.abs(change)}%`;
  return "→ 0%";
}
