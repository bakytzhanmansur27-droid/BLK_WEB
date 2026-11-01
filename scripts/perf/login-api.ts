/**
 * /api/auth/login напрямую (без браузера): по шагам из Server-Timing —
 * сколько занимает каждый шаг на сервере, и холодный старт: первый запрос
 * после запуска сервера против следующих. Стенд — E2E (npx tsx
 * scripts/e2e/server.ts, E2E_SKIP_BUILD=1; Supabase staging). Фоновые
 * задачи after() (запись удачи, журнал входов) в ответ не входят — их
 * шаги меряются теми же запросами отдельно (--after).
 *
 *   npx tsx scripts/perf/login-api.ts --label before [--runs 8] [--role student]
 */
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  E2E_BASE,
  E2E_EMAIL,
  TURNSTILE_DUMMY_TOKEN,
  e2eTarget,
  type E2ERole,
} from "../e2e/config";
import { accounts } from "../e2e/helpers";
import { parseServerTiming } from "../../lib/perf/server-timing";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = opt("label", "current").replace(/[^\w.-]/g, "_");
const runs = Math.max(2, Number(opt("runs", "8")) || 8);
const role = opt("role", "student") as E2ERole;

type Run = { wall: number; steps: Record<string, number>; status: number };

async function once(email: string, password: string): Promise<Run> {
  const t = performance.now();
  const res = await fetch(`${E2E_BASE}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: E2E_BASE,
      "x-blk-perf": "1",
      "User-Agent": "perf-login-api",
    },
    body: JSON.stringify({
      email,
      password,
      captchaToken: TURNSTILE_DUMMY_TOKEN,
    }),
  });
  await res.json();
  const wall = performance.now() - t;
  return {
    wall: Math.round(wall),
    status: res.status,
    steps: Object.fromEntries(
      parseServerTiming(res.headers.get("server-timing")).map(([k, v]) => [
        k,
        Math.round(v),
      ]),
    ),
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

async function main() {
  const password = accounts().password;
  const email = E2E_EMAIL[role];
  const list: Run[] = [];
  for (let i = 0; i < runs; i++) {
    list.push(await once(email, password));
    // Не упираться в лимит Supabase Auth на /token
    await new Promise((r) => setTimeout(r, 1200));
  }
  const bad = list.find((r) => r.status !== 200);
  if (bad) throw new Error(`вход не удался: статус ${bad.status}`);
  const [cold, ...warm] = list;
  const keys = [...new Set(list.flatMap((r) => Object.keys(r.steps)))];
  console.log(
    `\nРоль ${role}: первый запрос после старта (холодный) и медиана остальных, мс`,
  );
  console.log("шаг | холодный | тёплые (медиана)");
  console.log(
    `снаружи (всего) | ${cold.wall} | ${median(warm.map((r) => r.wall))}`,
  );
  for (const k of keys)
    console.log(
      `${k} | ${cold.steps[k] ?? "—"} | ${median(warm.map((r) => r.steps[k] ?? 0))}`,
    );

  if (args.includes("--after")) {
    // Фоновая часть: те же запросы, что в after() маршрута, по одному
    const t = e2eTarget();
    const admin = createClient(t.supabaseUrl, t.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const time = async (f: () => PromiseLike<unknown>) => {
      const s = performance.now();
      await f();
      return Math.round(performance.now() - s);
    };
    const keysArg = { p_ip: "perf-ip", p_pair: "perf-pair", p_success: true };
    const out: Record<string, number> = {};
    out.record_success = await time(() =>
      admin.rpc("login_throttle_record", keysArg),
    );
    const uid = accounts().uids[role];
    out.journal_profile = await time(() =>
      admin
        .from("profiles")
        .select("institution_id")
        .eq("id", uid)
        .maybeSingle(),
    );
    console.log(
      "\nФоновые задачи after(), мс (последовательно):",
      JSON.stringify(out),
    );
  }
  const dir = join(__dirname, "..", "..", "docs", "perf");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `login-api-${label}.json`),
    JSON.stringify(
      { label, role, date: new Date().toISOString(), cold, warm },
      null,
      1,
    ),
  );
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
