/**
 * next build + next start с заданным окружением — для замеров Lighthouse
 * (scripts/perf/lighthouse.ts) и E2E (scripts/e2e/server.ts).
 *
 * Окружение передаётся явно и главнее .env.local: Next не перезаписывает
 * переменные, которые уже есть в process.env (пустая строка — тоже
 * значение, так демо-режим не подхватит ключи Supabase из .env.local).
 * После старта адрес Supabase сверяется с CSP ответа /login: connect-src —
 * это ровно NEXT_PUBLIC_SUPABASE_URL сборки.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

/** Корень проекта; PERF_ROOT — другая копия (git worktree «до») */
export const ROOT = process.env.PERF_ROOT
  ? resolve(process.env.PERF_ROOT)
  : join(__dirname, "..", "..");
/** Сюда пишутся отчёты — всегда этот репозиторий */
export const OUT_ROOT = join(__dirname, "..", "..");
const NEXT = join(ROOT, "node_modules", "next", "dist", "bin", "next");

export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });

export function nextEnv(env: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    ...env,
    NODE_ENV: "production",
  };
}

export function nextBuild(env: Record<string, string>) {
  const res = spawnSync(process.execPath, [NEXT, "build"], {
    cwd: ROOT,
    env: nextEnv(env),
    stdio: "inherit",
  });
  if (res.status !== 0) throw new Error("next build завершился с ошибкой");
}

export type NextServer = { base: string; child: ChildProcess; stop(): void };

export async function nextStart(
  env: Record<string, string>,
  port?: number,
): Promise<NextServer> {
  port ??= await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    [NEXT, "start", "-p", String(port), "-H", "127.0.0.1"],
    { cwd: ROOT, env: nextEnv(env), stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  child.stdout?.on("data", (d) => (log += d));
  child.stderr?.on("data", (d) => (log += d));
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      await fetch(`${base}/login`, { redirect: "manual" });
      break;
    } catch {
      if (Date.now() > deadline || child.exitCode !== null)
        throw new Error(`next start не поднялся:\n${log}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return { base, child, stop: () => child.kill() };
}

/** Хосты connect-src из CSP страницы /login (кроме 'self'). */
export async function connectHosts(base: string): Promise<string[]> {
  const res = await fetch(`${base}/login`, { redirect: "manual" });
  await res.text();
  const csp = res.headers.get("content-security-policy") ?? "";
  const connect =
    csp
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .find(([name]) => name === "connect-src")
      ?.slice(1) ?? [];
  return connect
    .filter((v) => /^[a-z]+:\/\//.test(v))
    .map((v) => new URL(v).host.toLowerCase());
}
