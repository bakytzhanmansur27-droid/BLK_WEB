/**
 * Цель нагрузочных скриптов (Node): только .env.staging.local, переменные
 * STAGING_*. При каждом старте — сверка с продакшеном (lib/guard.js): при
 * совпадении или если сверить не с чем — выход с ошибкой до первого запроса.
 * Значения ключей нигде не печатаются.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertNotProduction,
  hostOf,
  parseEnv,
  productionHosts,
} from "./lib/guard.js";

export const ROOT = join(__dirname, "..", "..");
export const STAGING_ENV_FILE = join(ROOT, ".env.staging.local");
/** Файлы с токенами и результатами — в .gitignore (scripts/load/.state/). */
export const STATE_DIR = join(ROOT, "scripts", "load", ".state");
export const SESSIONS_FILE = join(STATE_DIR, "sessions.json");
export const RESULTS_DIR = join(STATE_DIR, "results");

export type Target = {
  kind: "local" | "staging";
  supabaseUrl: string;
  publishableKey: string;
  secretKey: string;
  /** Preview-деплой Vercel (часть B); пусто — часть B недоступна */
  siteUrl: string;
  /** Vercel → Deployment Protection → Protection Bypass for Automation */
  vercelBypass: string;
};

const read = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf8") : "";

/** Разобранные файлы окружения (для k6 — то же самое через open()). */
export function envFiles() {
  return {
    staging: parseEnv(read(STAGING_ENV_FILE)) as Record<string, string>,
    // .env.local — только для сверки с продакшеном; значения не выводятся
    local: parseEnv(read(join(ROOT, ".env.local"))) as Record<string, string>,
  };
}

/** Цель + проверка; не прошла — сообщение и exit(1). */
export function loadTarget(opts: { needSecret?: boolean } = {}): Target {
  const { staging, local } = envFiles();
  if (!existsSync(STAGING_ENV_FILE)) {
    console.error(
      "Нет .env.staging.local — создайте его по docs/load-test-setup.md (шаг 3).",
    );
    process.exit(1);
  }
  const target = {
    supabaseUrl: (staging.STAGING_SUPABASE_URL ?? "").replace(/\/+$/, ""),
    siteUrl: (staging.STAGING_SITE_URL ?? "").replace(/\/+$/, ""),
  };
  let kind: Target["kind"];
  try {
    kind = assertNotProduction(target, productionHosts(local, staging)) as
      "local" | "staging";
  } catch (e) {
    console.error(`\n${(e as Error).message}\n`);
    process.exit(1);
  }
  const publishableKey = staging.STAGING_SUPABASE_PUBLISHABLE_KEY ?? "";
  const secretKey = staging.STAGING_SUPABASE_SECRET_KEY ?? "";
  if (!publishableKey || (opts.needSecret && !secretKey)) {
    console.error(
      `В .env.staging.local не хватает ${!publishableKey ? "STAGING_SUPABASE_PUBLISHABLE_KEY" : "STAGING_SUPABASE_SECRET_KEY"}.`,
    );
    process.exit(1);
  }
  console.log(
    `Цель: ${kind} — Supabase ${hostOf(target.supabaseUrl)}${target.siteUrl ? `, сайт ${hostOf(target.siteUrl)}` : ""} (сверено с продакшеном)`,
  );
  return {
    kind,
    ...target,
    publishableKey,
    secretKey,
    vercelBypass: staging.STAGING_VERCEL_BYPASS ?? "",
  };
}
