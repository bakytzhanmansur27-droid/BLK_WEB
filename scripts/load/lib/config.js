/**
 * Конфигурация k6-сценариев: цель — только .env.staging.local (STAGING_*),
 * при старте сверка с продакшеном (guard.js) — при совпадении k6 падает до
 * первого запроса. Токены — .state/sessions.json (sessions.ts), той же цели.
 * Секретный ключ в k6 не используется: только публичный ключ и токены
 * пользователей, как в браузере.
 *
 * Запуск — через run.ts (передаёт LOAD_ROOT, VUS, DURATION, RESULT_FILE).
 */
import { SharedArray } from "k6/data";
import {
  assertConcurrency,
  assertNotProduction,
  parseEnv,
  productionHosts,
} from "./guard.js";

export const ROOT = (__ENV.LOAD_ROOT || "")
  .replace(/\\/g, "/")
  .replace(/\/+$/, "");
if (!ROOT)
  throw new Error(
    "Запускайте через: npx tsx scripts/load/run.ts <сценарий> (нужен LOAD_ROOT)",
  );

const read = (path) => {
  try {
    return open(path);
  } catch {
    return "";
  }
};

const staging = parseEnv(read(`${ROOT}/.env.staging.local`));
const local = parseEnv(read(`${ROOT}/.env.local`));

export const SUPABASE = (staging.STAGING_SUPABASE_URL || "").replace(
  /\/+$/,
  "",
);
export const SITE = (staging.STAGING_SITE_URL || "").replace(/\/+$/, "");
// Бросает при совпадении с продакшеном — k6 завершится с ошибкой init
export const KIND = assertNotProduction(
  { supabaseUrl: SUPABASE, siteUrl: SITE },
  productionHosts(local, staging),
);
export const ANON = staging.STAGING_SUPABASE_PUBLISHABLE_KEY || "";
export const BYPASS = staging.STAGING_VERCEL_BYPASS || "";
if (!ANON)
  throw new Error("В .env.staging.local нет STAGING_SUPABASE_PUBLISHABLE_KEY");

const STATE = `${ROOT}/scripts/load/.state`;

function sessions() {
  const text = read(`${STATE}/sessions.json`);
  if (!text) throw new Error("Нет .state/sessions.json — сначала sessions.ts");
  const s = JSON.parse(text);
  if (s.target !== SUPABASE)
    throw new Error(
      "sessions.json — для другого проекта: пересоздайте sessions.ts",
    );
  return s;
}

// role — для фильтров снимка (own / adminOnly), как у приложения
export const students = new SharedArray("students", () =>
  sessions().students.map((s) => Object.assign({ role: "student" }, s)),
);
export const teachers = new SharedArray("teachers", () =>
  sessions().teachers.map((s) => Object.assign({ role: "teacher" }, s)),
);

/** Файл состояния подготовки (prepare.ts): s2-qr.json, s3-tests.json… */
export function state(name) {
  const text = read(`${STATE}/${name}`);
  return text ? JSON.parse(text) : null;
}

// Не больше MAX_CONCURRENT — и при запуске k6 напрямую, мимо run.ts
export const VUS = assertConcurrency(__ENV.VUS || 10);
export const DURATION = __ENV.DURATION || "3m";
