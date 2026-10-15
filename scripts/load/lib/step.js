/**
 * Одна ступень нагрузки: VUS одновременных пользователей DURATION. Ступени
 * (50 → 200 → 500 → 1000 → 2000…) и правило остановки (ошибки > 2% или
 * p95 > 3 с) — в run.ts: он запускает k6 на каждую ступень и читает итог,
 * который пишет handleSummary (RESULT_FILE).
 */
import { DURATION, VUS } from "./config.js";

export const STOP_ERROR_RATE = 0.02;
export const STOP_P95_MS = 3000;

const base = {
  // Как браузер по HTTP/2: снимок — 24 запроса разом
  batch: 30,
  batchPerHost: 30,
  discardResponseBodies: false,
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)", "max"],
  noConnectionReuse: false,
  insecureSkipTLSVerify: false,
};

/** Постоянно VUS пользователей в течение DURATION. */
export function constantStep(extraThresholds = {}, exec = "default") {
  return Object.assign({}, base, {
    scenarios: {
      step: {
        executor: "constant-vus",
        vus: VUS,
        duration: DURATION,
        exec,
        gracefulStop: "30s",
      },
    },
    thresholds: Object.assign(
      {
        "http_req_duration{kind:supabase}": [`p(95)<${STOP_P95_MS}`],
        load_failed: [`rate<${STOP_ERROR_RATE}`],
      },
      extraThresholds,
    ),
  });
}

/** Волна: каждый из VUS делает одно действие (QR, тест). */
export function waveStep(extraThresholds = {}, maxDuration = "10m") {
  return Object.assign({}, base, {
    scenarios: {
      step: {
        executor: "per-vu-iterations",
        vus: VUS,
        iterations: 1,
        maxDuration,
        gracefulStop: "30s",
      },
    },
    thresholds: Object.assign(
      {
        "http_req_duration{kind:supabase}": [`p(95)<${STOP_P95_MS}`],
        load_failed: [`rate<${STOP_ERROR_RATE}`],
      },
      extraThresholds,
    ),
  });
}

const pick = (m, k) => (m && m.values ? m.values[k] : undefined);

/** Итог ступени для run.ts: короткий JSON + строка в консоль. */
export function summary(data) {
  const m = data.metrics;
  const dur =
    m["http_req_duration{kind:supabase}"] ||
    m["http_req_duration{kind:vercel}"] ||
    m.http_req_duration;
  const endpoints = {};
  for (const key of Object.keys(m)) {
    const match = /^http_req_duration\{name:(.+)\}$/.exec(key);
    if (match)
      endpoints[match[1]] = {
        p50: pick(m[key], "p(50)"),
        p95: pick(m[key], "p(95)"),
        p99: pick(m[key], "p(99)"),
        count: undefined,
      };
  }
  const custom = {};
  for (const key of Object.keys(m))
    if (/^(err_|rt_|qr_|test_|upload_|grades_)/.test(key))
      custom[key] = m[key].values;
  const result = {
    vus: VUS,
    duration: DURATION,
    p50: pick(dur, "p(50)"),
    p95: pick(dur, "p(95)"),
    p99: pick(dur, "p(99)"),
    max: pick(dur, "max"),
    requests: pick(m.http_reqs, "count"),
    rps: pick(m.http_reqs, "rate"),
    // Трафик: received ≈ egress Supabase (лимит Free — 5 ГБ в месяц)
    bytesReceived: pick(m.data_received, "count") || 0,
    bytesSent: pick(m.data_sent, "count") || 0,
    errorRate: pick(m.load_failed, "rate") || 0,
    errors: {
      429: pick(m.err_429, "count") || 0,
      "5xx": pick(m.err_5xx, "count") || 0,
      "4xx": pick(m.err_4xx, "count") || 0,
      timeout: pick(m.err_timeout, "count") || 0,
    },
    endpoints,
    custom,
  };
  const line = `VUS ${VUS}: p50 ${Math.round(result.p50 || 0)} мс, p95 ${Math.round(result.p95 || 0)} мс, p99 ${Math.round(result.p99 || 0)} мс, ${Math.round(result.rps || 0)} RPS, ошибок ${(result.errorRate * 100).toFixed(2)}% (429: ${result.errors["429"]}, 5xx: ${result.errors["5xx"]}, 4xx: ${result.errors["4xx"]}, таймауты: ${result.errors.timeout}), принято ${(result.bytesReceived / 1048576).toFixed(1)} МБ\n`;
  const out = { stdout: line };
  if (__ENV.RESULT_FILE)
    out[__ENV.RESULT_FILE] = JSON.stringify(result, null, 1);
  return out;
}
