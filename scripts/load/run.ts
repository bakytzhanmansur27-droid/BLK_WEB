/**
 * Ступени нагрузки: на каждую ступень — отдельный запуск k6 с VUS
 * одновременных пользователей на DURATION; после ступени — итог (p50 / p95 /
 * p99, RPS, ошибки по типам) и статистика базы (load_test_stats(), если
 * установлена sql/load-stats.sql). Остановка — при ошибках > 2% или p95 > 3 с:
 * эта ступень — потолок сценария.
 *
 *   npx tsx scripts/load/run.ts s1 [--steps 25,50,100,150] [--duration 3m]
 *   npx tsx scripts/load/run.ts s2 | s3 | s4 [--push-subs] | s5 | s6 | b [--blink 3] | s0
 *   --legacy — запросы снимка как у клиента до исправления (замер «до»)
 *   --tables — снимок по таблицам с фильтрами, без RPC cabinet_snapshot
 *
 * Перед стартом — сверка цели с продакшеном (config.ts; k6 проверяет ещё раз
 * сам) и потолок ступени MAX_CONCURRENT = 150 одновременных (lib/guard.js:
 * лимит Realtime Free — 200 на проект; тоже дважды — здесь и в k6). Итоги — scripts/load/.state/results/<сценарий>-<время>.json и таблица
 * в консоли.
 */
import { spawn, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  loadTarget,
  RESULTS_DIR,
  ROOT,
  SESSIONS_FILE,
  STATE_DIR,
  type Target,
} from "./config";
import {
  admin,
  assertLooksLikeStaging,
  prepareQr,
  prepareTests,
  resetQr,
  type QrPlan,
} from "./prepare";
import { cpuBusy, scrapeMetrics } from "./metrics";
import { assertConcurrency } from "./lib/guard.js";
import type { LoadAccounts } from "./seed-core";
import type { Sessions } from "./sessions";
import { GROUP_SIZE, LOAD_INSTITUTION } from "./synthetic";

const SCENARIOS: Record<
  string,
  { file: string; steps: number[]; duration: string; note: string }
> = {
  s0: {
    file: "s0-auth.js",
    steps: [1],
    duration: "5m",
    note: "лимиты входа (малый)",
  },
  s1: {
    file: "s1-morning.js",
    steps: [25, 50, 100, 150],
    duration: "3m",
    note: "утро: открытие кабинета",
  },
  s2: {
    file: "s2-qr.js",
    steps: [25, 50, 100, 150],
    duration: "2m",
    note: "QR-волна",
  },
  s3: {
    file: "s3-test.js",
    steps: [25, 50, 100, 150],
    duration: "5m",
    note: "тест группами",
  },
  s4: {
    file: "s4-grades.js",
    steps: [10, 25, 40],
    duration: "3m",
    note: "выставка оценок",
  },
  s5: {
    file: "s5-realtime.js",
    steps: [25, 50, 100, 150],
    duration: "3m",
    note: "Realtime",
  },
  s6: {
    file: "s6-upload.js",
    steps: [10, 25, 50, 100],
    duration: "3m",
    note: "сдача работ",
  },
  b: {
    file: "b-vercel.js",
    steps: [10, 25, 50, 100, 150],
    duration: "3m",
    note: "Vercel Preview",
  },
};

const STOP_ERROR_RATE = 0.02;
/** Бюджет трафика всех прогонов, МБ (egress Free — 5 ГБ в месяц на проект). */
const EGRESS_BUDGET_MB = Number(process.env.EGRESS_BUDGET_MB ?? 3000);
const EGRESS_FILE = join(STATE_DIR, "egress.json");
type Egress = {
  totalBytes: number;
  runs: { at: string; scenario: string; vus: number; bytes: number }[];
};
const readEgress = (): Egress =>
  existsSync(EGRESS_FILE)
    ? readJson<Egress>(EGRESS_FILE)
    : { totalBytes: 0, runs: [] };
const STOP_P95_MS = 3000;

const argOf = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const seconds = (d: string) => {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  if (!m) throw new Error(`--duration: 30s / 3m / 1h, а не ${d}`);
  return Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2] as "s" | "m" | "h"];
};
const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(file, "utf8")) as T;

type StepResult = {
  vus: number;
  p50?: number;
  p95?: number;
  p99?: number;
  rps?: number;
  bytesReceived?: number;
  errorRate: number;
  errors: Record<string, number>;
  endpoints?: Record<string, { p95?: number }>;
  custom?: Record<string, unknown>;
  db?: unknown;
  side?: unknown;
  stopped?: string;
};

// ─── Статистика базы (staging: sql/load-stats.sql) ─────────────────────────
async function dbStats(t: Target) {
  const { data, error } = await admin(t).rpc("load_test_stats");
  return error ? { unavailable: error.message } : data;
}
async function dbStatsReset(t: Target) {
  await admin(t).rpc("load_test_stats_reset");
}

// ─── Сервер staging во время ступени (Metrics API) ─────────────────────────
type Sample = Record<string, number>;
const sum = (m: Sample, prefix: string) =>
  Object.entries(m)
    .filter(([k]) => k.startsWith(prefix))
    .reduce((a, [, v]) => a + v, 0);

/** Раз в 15 с: CPU (доля занятости), load1, свободная память, соединения. */
function serverSampler(t: Target) {
  const cpu: number[] = [];
  const load: number[] = [];
  const mem: number[] = [];
  const backends: number[] = [];
  const waiting: number[] = [];
  let prev: Sample | null = null;
  let first: Sample | null = null;
  let last: Sample | null = null;
  let stopped = false;
  const tick = async () => {
    const m = await scrapeMetrics(t).catch(() => null);
    if (!m || "unavailable" in m) return;
    if (prev) {
      const busy = cpuBusy(prev, m);
      if (busy !== null) cpu.push(busy);
    }
    first ??= m;
    prev = last = m;
    load.push(sum(m, "node_load1"));
    mem.push(sum(m, "node_memory_MemAvailable_bytes"));
    backends.push(sum(m, "pg_stat_database_num_backends"));
    waiting.push(sum(m, "pgbouncer_pools_client_waiting_connections"));
  };
  const loop = (async () => {
    while (!stopped) {
      await tick();
      for (let i = 0; i < 15 && !stopped; i++)
        await new Promise((r) => setTimeout(r, 1000));
    }
  })();
  const max = (a: number[]) => (a.length ? Math.max(...a) : null);
  return async () => {
    stopped = true;
    await loop;
    await tick();
    const memTotal = last ? sum(last, "node_memory_MemTotal_bytes") : null;
    return {
      samples: load.length,
      cpu_busy_avg: cpu.length
        ? cpu.reduce((a, b) => a + b, 0) / cpu.length
        : null,
      cpu_busy_max: max(cpu),
      cpu_busy_step: first && last ? cpuBusy(first, last) : null,
      load1_max: max(load),
      mem_available_min_mb: mem.length
        ? Math.round(Math.min(...mem) / 1048576)
        : null,
      mem_total_mb: memTotal ? Math.round(memTotal / 1048576) : null,
      backends_max: max(backends),
      pool_waiting_max: max(waiting),
    };
  };
}

// ─── S2: экран QR преподавателей ───────────────────────────────────────────
type QrScreen = { server: Server; url: string; stop: () => Promise<unknown> };

async function qrScreens(
  t: Target,
  plan: QrPlan,
  sessions: Sessions,
  groups: number,
): Promise<QrScreen> {
  const call = async (fn: string, args: object, token: string) => {
    const started = Date.now();
    const res = await fetch(`${t.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        apikey: t.publishableKey,
        Authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(args),
    });
    stats.push({ fn, ms: Date.now() - started, status: res.status });
    return res.ok ? res.json() : null;
  };
  const stats: { fn: string; ms: number; status: number }[] = [];
  /** Текущий токен группы и когда его выдала база (возраст — в заголовке ответа) */
  const tokens = new Map<string, { token: string; at: number }>();
  const live = plan.slice(0, groups).map((p) => ({
    ...p,
    token:
      sessions.teachers.find((s) => s.id === p.teacher)?.access_token ?? "",
    session: "",
  }));
  await Promise.all(
    live.map(async (g) => {
      const s = (await call(
        "open_attendance_session",
        { p_lesson_id: g.lesson },
        g.token,
      )) as { id?: string } | null;
      g.session = s?.id ?? "";
    }),
  );
  const rotate = () =>
    Promise.all(
      live
        .filter((g) => g.session)
        .map(async (g) => {
          const r = (await call(
            "attendance_token",
            { p_session_id: g.session },
            g.token,
          )) as { token?: string } | null;
          if (r?.token) tokens.set(g.group, { token: r.token, at: Date.now() });
        }),
    );
  await rotate();
  // Приложение обновляет QR раз в 5 с (QR_ROTATE_SEC) по одному HTTP/2-соединению
  // браузера. Node держит соединение открытым ~4 с, и при 5 с каждое обновление
  // заново устанавливает TLS — токены стенда «стареют» на секунды (артефакт
  // стенда, не базы). Поэтому стенд обновляет чаще: QR_ROTATE_MS (2500).
  const timer = setInterval(
    () => void rotate(),
    Number(process.env.QR_ROTATE_MS ?? 2500),
  );
  const server = createServer((req, res) => {
    const group =
      new URL(req.url ?? "", "http://x").searchParams.get("group") ?? "";
    const t = tokens.get(group);
    res.writeHead(t ? 200 : 404, {
      "content-type": "text/plain",
      "x-token-age-ms": String(t ? Date.now() - t.at : -1),
    });
    res.end(t?.token ?? "");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as { port: number }).port;
  return {
    server,
    url: `http://127.0.0.1:${port}`,
    async stop() {
      clearInterval(timer);
      server.close();
      const by = (fn: string) => {
        const ms = stats
          .filter((s) => s.fn === fn)
          .map((s) => s.ms)
          .sort((a, b) => a - b);
        const q = (p: number) =>
          ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
        return {
          calls: ms.length,
          errors: stats.filter((s) => s.fn === fn && s.status >= 400).length,
          p50: q(0.5),
          p95: q(0.95),
        };
      };
      return {
        opened: live.filter((g) => g.session).length,
        groups: live.length,
        open_attendance_session: by("open_attendance_session"),
        attendance_token: by("attendance_token"),
      };
    },
  };
}

// ─── S4/S5: кто что ведёт ─────────────────────────────────────────────────
function writeTeaching(acc: LoadAccounts, sessions: Sessions) {
  const withSession = new Set(sessions.teachers.map((s) => s.id));
  const students = (group: string) => {
    const gi = Number(group.replace(/\D/g, "")) - 1;
    const from = gi * GROUP_SIZE + 1;
    const to = Math.min(acc.scale, from + GROUP_SIZE - 1);
    return Array.from(
      { length: to - from + 1 },
      (_, i) => `ST-L${String(from + i).padStart(5, "0")}`,
    );
  };
  // По одной группе × дисциплине на преподавателя, сначала группы с аккаунтами
  const seen = new Set<string>();
  const jobs = acc.teaching
    .filter((j) => withSession.has(j.teacher))
    .sort((a, b) => a.group.localeCompare(b.group))
    .filter((j) => (seen.has(j.teacher) ? false : (seen.add(j.teacher), true)))
    .map((j) => ({ ...j, students: students(j.group) }));
  writeFileSync(join(STATE_DIR, "s4-teaching.json"), JSON.stringify(jobs));
  return jobs.length;
}

async function pushSubscriptions(t: Target, sessions: Sessions) {
  const rows = sessions.students.map((s) => ({
    profile_id: s.uid,
    endpoint: `https://fcm.googleapis.com/fcm/send/load-test-${s.uid}`,
    p256dh: "BLoadTestKeyNotReal",
    auth: "load-test",
    user_agent: "blk-load-test",
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin(t)
      .from("push_subscriptions")
      .upsert(rows.slice(i, i + 500), {
        onConflict: "endpoint",
        ignoreDuplicates: true,
      });
    if (error) throw new Error(`push_subscriptions: ${error.message}`);
  }
  console.log(
    `Фиктивные push-подписки: ${rows.length} (рассылки на staging нет — только очередь)`,
  );
}

async function pushQueue(t: Target) {
  const { count } = await admin(t)
    .from("inbox")
    .select("id", { count: "exact", head: true })
    .eq("push_pending", true);
  return { push_pending: count ?? 0 };
}

/**
 * Файлы S6 (load-*.pdf) — после прогона: по папкам сдач нагрузки
 * ({задание}/{студент}/) удаляются все load-*, в том числе прежние версии
 * пересдач, на которые строки уже не ссылаются (лимит Storage Free — 1 ГБ).
 */
async function cleanupUploads(t: Target) {
  const db = admin(t);
  const { data } = await db
    .from("submissions")
    .select("storage_path")
    .eq("institution_id", LOAD_INSTITUTION)
    .like("storage_path", "%/load-%");
  const folders = new Set(
    (data ?? []).map((r) =>
      (r.storage_path as string).split("/").slice(0, 2).join("/"),
    ),
  );
  let removed = 0;
  for (const folder of folders) {
    const { data: files } = await db.storage
      .from("submissions")
      .list(folder, { limit: 1000 });
    const paths = (files ?? [])
      .filter((f) => f.name.startsWith("load-"))
      .map((f) => `${folder}/${f.name}`);
    if (paths.length) {
      await db.storage.from("submissions").remove(paths);
      removed += paths.length;
    }
  }
  return { folders: folders.size, removed_files: removed };
}

// ─── k6 ────────────────────────────────────────────────────────────────────
/** k6: K6_BIN, иначе из PATH; на Windows — и стандартная папка установки winget. */
function k6Bin(): string | null {
  const candidates = [
    process.env.K6_BIN,
    "k6",
    process.platform === "win32" ? "C:/Program Files/k6/k6.exe" : undefined,
  ].filter(Boolean) as string[];
  for (const bin of candidates)
    if (spawnSync(bin, ["version"], { encoding: "utf8" }).status === 0)
      return bin;
  return null;
}
const K6 = k6Bin();

function runK6(file: string, env: Record<string, string>): Promise<number> {
  const args = ["run", "--quiet", join(ROOT, "scripts", "load", file)];
  for (const [k, v] of Object.entries(env)) args.push("-e", `${k}=${v}`);
  return new Promise((resolve) => {
    const child = spawn(K6!, args, { stdio: "inherit", cwd: ROOT });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function main() {
  const name = process.argv[2];
  // npx tsx scripts/load/run.ts cleanup — удалить файлы S6 (load-*.pdf) из Storage
  if (name === "cleanup") {
    const t = loadTarget({ needSecret: true });
    await assertLooksLikeStaging(t);
    console.log(await cleanupUploads(t));
    return;
  }
  const sc = SCENARIOS[name];
  if (!sc) {
    console.error(`Сценарий: ${Object.keys(SCENARIOS).join(" | ")}`);
    process.exit(1);
  }
  const t = loadTarget({ needSecret: true });
  await assertLooksLikeStaging(t);
  if (!K6) {
    console.error(
      "Нет k6 — установите: winget install k6 --source winget (docs/load-test-setup.md, шаг 1)",
    );
    process.exit(1);
  }
  if (name === "b" && !t.siteUrl) {
    console.error(
      "Часть B: задайте STAGING_SITE_URL и STAGING_VERCEL_BYPASS в .env.staging.local",
    );
    process.exit(1);
  }
  const accFile = join(STATE_DIR, "accounts.json");
  if (!existsSync(accFile) || !existsSync(SESSIONS_FILE)) {
    console.error(
      "Нет accounts.json / sessions.json — seed-staging.ts и sessions.ts",
    );
    process.exit(1);
  }
  const acc = readJson<LoadAccounts>(accFile);
  const sessions = readJson<Sessions>(SESSIONS_FILE);
  if (sessions.target !== t.supabaseUrl) {
    console.error("sessions.json — для другой цели");
    process.exit(1);
  }
  // Все ступени — до старта: > MAX_CONCURRENT — отказ целиком (lib/guard.js)
  const steps = (argOf("steps") ?? sc.steps.join(","))
    .split(",")
    .map(assertConcurrency);
  const duration = argOf("duration") ?? sc.duration;
  const totalSec = steps.length * (seconds(duration) + 180);
  const firstExpiry = Math.min(
    ...[...sessions.students, ...sessions.teachers].map((s) => s.expires_at),
  );
  if (firstExpiry - Date.now() / 1000 < totalSec) {
    console.error(
      `Токены истекут раньше конца прогона (~${Math.round(totalSec / 60)} мин): npx tsx scripts/load/sessions.ts --refresh`,
    );
    process.exit(1);
  }
  mkdirSync(RESULTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const results: StepResult[] = [];

  let qrPlan: QrPlan | null = null;
  if (name === "s2") qrPlan = await prepareQr(t, acc);
  if (name === "s4" || name === "s5")
    console.log(
      `Группы × дисциплины преподавателей: ${writeTeaching(acc, sessions)}`,
    );
  if (name === "s4" && process.argv.includes("--push-subs"))
    await pushSubscriptions(t, sessions);

  console.log(
    `\n${name} — ${sc.note}: ступени ${steps.join(" → ")}, по ${duration}\n`,
  );
  let bytesPerVu = 0;
  for (const vus of steps) {
    const egress = readEgress();
    const forecast = bytesPerVu * vus;
    if ((egress.totalBytes + forecast) / 1048576 > EGRESS_BUDGET_MB) {
      console.log(
        `
■ Бюджет трафика: уже ${Math.round(egress.totalBytes / 1048576)} МБ, ступень ${vus} ≈ ${Math.round(forecast / 1048576)} МБ > ${EGRESS_BUDGET_MB} МБ (EGRESS_BUDGET_MB). Остановка.`,
      );
      break;
    }
    if (vus > sessions.students.length && name !== "s4")
      console.log(
        `⚠ ${vus} VU > ${sessions.students.length} сессий студентов — сессии повторяются`,
      );
    await dbStatsReset(t).catch(() => {});
    const env: Record<string, string> = {
      LOAD_ROOT: ROOT.replace(/\\/g, "/"),
      VUS: String(vus),
      DURATION: duration,
      RESULT_FILE: join(RESULTS_DIR, `${name}-${stamp}-${vus}.json`).replace(
        /\\/g,
        "/",
      ),
    };
    let side: unknown;
    let screens: QrScreen | null = null;
    if (name === "s2" && qrPlan) {
      await resetQr(t, qrPlan);
      screens = await qrScreens(
        t,
        qrPlan,
        sessions,
        Math.ceil(vus / GROUP_SIZE),
      );
      env.QR_SERVER = screens.url;
    }
    if (name === "s3") {
      const groups = [
        ...new Set(sessions.students.map((s) => s.group as string)),
      ].slice(0, Math.ceil(vus / GROUP_SIZE));
      await prepareTests(t, acc, groups);
    }
    if (name === "b" && argOf("blink")) env.BLINK = argOf("blink")!;
    if (process.argv.includes("--legacy")) env.LEGACY_SNAPSHOT = "1";
    if (process.argv.includes("--tables")) env.SNAPSHOT_MODE = "tables";

    const stopSampler = serverSampler(t);
    const code = await runK6(sc.file, env);
    const server = await stopSampler();
    if (screens) side = await screens.stop();
    if (name === "s4") side = await pushQueue(t);
    if (name === "s6") side = await cleanupUploads(t);

    const file = env.RESULT_FILE;
    const r: StepResult = existsSync(file)
      ? readJson<StepResult>(file)
      : {
          vus,
          errorRate: 1,
          errors: { k6: code },
          stopped: `k6 завершился с кодом ${code} без итога`,
        };
    if (r.bytesReceived) {
      bytesPerVu = r.bytesReceived / vus;
      const e = readEgress();
      e.totalBytes += r.bytesReceived;
      e.runs.push({
        at: new Date().toISOString(),
        scenario: name,
        vus,
        bytes: r.bytesReceived,
      });
      writeFileSync(EGRESS_FILE, JSON.stringify(e, null, 1));
      console.log(
        `Трафик ступени ${Math.round(r.bytesReceived / 1048576)} МБ, всего ${Math.round(e.totalBytes / 1048576)} МБ из бюджета ${EGRESS_BUDGET_MB} МБ`,
      );
    }
    r.db = await dbStats(t).catch((e) => ({ unavailable: String(e) }));
    r.side = side;
    (r as StepResult & { server?: unknown }).server = server;
    if (server.cpu_busy_avg !== null)
      console.log(
        `Сервер: CPU в среднем ${Math.round(server.cpu_busy_avg * 100)}%, пик ${Math.round((server.cpu_busy_max ?? 0) * 100)}%, load1 до ${server.load1_max}, свободно памяти от ${server.mem_available_min_mb} из ${server.mem_total_mb} МБ, соединений до ${server.backends_max}`,
      );
    if (r.errorRate > STOP_ERROR_RATE)
      r.stopped = `ошибки ${(r.errorRate * 100).toFixed(2)}% > 2%`;
    else if ((r.p95 ?? 0) > STOP_P95_MS)
      r.stopped = `p95 ${Math.round(r.p95!)} мс > 3 с`;
    results.push(r);
    writeFileSync(
      join(RESULTS_DIR, `${name}-${stamp}.json`),
      JSON.stringify(
        { scenario: name, target: t.kind, duration, results },
        null,
        1,
      ),
    );
    if (r.stopped) {
      console.log(`\n■ Остановка на ступени ${vus}: ${r.stopped}`);
      break;
    }
  }

  console.log(
    `\n| VUS | p50, мс | p95, мс | p99, мс | RPS | ошибки | 429 | 5xx | 4xx | таймауты |\n|---|---|---|---|---|---|---|---|---|---|`,
  );
  for (const r of results)
    console.log(
      `| ${r.vus} | ${Math.round(r.p50 ?? 0)} | ${Math.round(r.p95 ?? 0)} | ${Math.round(r.p99 ?? 0)} | ${Math.round(r.rps ?? 0)} | ${(r.errorRate * 100).toFixed(2)}% | ${r.errors["429"] ?? 0} | ${r.errors["5xx"] ?? 0} | ${r.errors["4xx"] ?? 0} | ${r.errors.timeout ?? 0} |`,
    );
  console.log(`\nИтоги: ${join(RESULTS_DIR, `${name}-${stamp}.json`)}`);
}

main().catch((e) => {
  console.error(`Ошибка: ${(e as Error).message}`);
  process.exit(1);
});
