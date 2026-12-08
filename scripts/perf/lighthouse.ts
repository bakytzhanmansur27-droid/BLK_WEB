/**
 * Lighthouse mobile (Moto G Power, CPU 4×, медленный 4G — пресет Lighthouse
 * mobileSlow4G) для лендинга (/, /kk, /en), /login, /m/student, /m/teacher на
 * собранном сервере; Performance и Accessibility. --pages /,/kk — выборочно.
 *
 * Цели:
 *   demo    (по умолчанию) — без Supabase: данные — localStorage, кабинеты
 *           открыты без входа. Повторяемо и без сети до базы. Адрес Supabase
 *           из .env.local перекрыт пустым, это сверяется с CSP.
 *   staging — сборка с ключами staging (.env.staging.local, сверка с
 *           продакшеном — scripts/load/config.ts), кабинеты — под сессиями
 *           E2E-студента и E2E-преподавателя (npm run e2e:seed): так, как их
 *           видит пользователь, с загрузкой снимка из базы.
 *
 *   npm run perf:lighthouse -- --label before [--target staging]
 *   PERF_SKIP_BUILD=1 npm run perf:lighthouse -- --label after
 *   --runs 5                — прогонов на страницу (медиана, по умолчанию 3)
 *   --throttling simulate   — симуляция (lantern) вместо реального троттлинга.
 *        По умолчанию devtools: CPU 4× и сеть 150 мс / 1,6 Мбит/с применяются
 *        к самому Chrome. Симуляция на localhost завышает LCP: весь JS
 *        успевает выполниться до первой отрисовки, и lantern считает LCP
 *        зависимым от него.
 *   PERF_ROOT=../blk-before — замер другой копии проекта (git worktree
 *        исходного коммита: «до»); отчёты — всё равно в этот репозиторий.
 *
 * «JS до load» — скрипты, запрошенные до события load (первый экран);
 * остальное — фоновая предзагрузка экранов (components/ui/lazy-screens.ts).
 * Итог — docs/perf/lighthouse-<label>.json и таблица в консоли; полные
 * отчёты — .lighthouse/<label>/*.json (в .gitignore).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  OUT_ROOT,
  connectHosts,
  nextBuild,
  nextStart,
} from "../support/next-server";

/**
 * Мобилки — дважды: холодный старт с фирменной заставкой (она идёт ~2,5 с и
 * определяет LCP) и без неё (Chrome с --force-prefers-reduced-motion —
 * заставка пропускается, как при повторном открытии за сессию, Save-Data,
 * 2G/3G и слабом телефоне: introBootScript в lib/pwa.ts).
 */
const ALL_PAGES: { key: string; path: string; flags: string[] }[] = [
  // Лендинг: цель — Performance ≥ 85, Accessibility ≥ 90
  { key: "/", path: "/", flags: [] },
  { key: "/kk", path: "/kk", flags: [] },
  { key: "/en", path: "/en", flags: [] },
  { key: "/login", path: "/login", flags: [] },
  { key: "/student", path: "/student", flags: [] },
  { key: "/teacher", path: "/teacher", flags: [] },
  { key: "/admin", path: "/admin", flags: [] },
  { key: "/m/student", path: "/m/student", flags: [] },
  {
    key: "/m/student · без заставки",
    path: "/m/student",
    flags: ["--force-prefers-reduced-motion"],
  },
  { key: "/m/teacher", path: "/m/teacher", flags: [] },
  {
    key: "/m/teacher · без заставки",
    path: "/m/teacher",
    flags: ["--force-prefers-reduced-motion"],
  },
  // Кабинет студента в демо (без входа) и его экраны Blink и Расписание
  { key: "student-web", path: "/student", flags: ["--force-prefers-reduced-motion"] },
  { key: "student-web#blink", path: "/student#blink", flags: ["--force-prefers-reduced-motion"] },
  { key: "student-web#schedule", path: "/student#schedule", flags: ["--force-prefers-reduced-motion"] },
  { key: "/m/student#blink", path: "/m/student#blink", flags: ["--force-prefers-reduced-motion"] },
  { key: "/m/student#schedule", path: "/m/student#schedule", flags: ["--force-prefers-reduced-motion"] },
];

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = opt("label", "current").replace(/[^\w.-]/g, "_");
const runs = Math.max(1, Number(opt("runs", "3")) || 3);
const throttling =
  opt("throttling", "devtools") === "simulate" ? "simulate" : "devtools";
const target = opt("target", "demo") === "staging" ? "staging" : "demo";
/** --preset desktop — настольный профиль Lighthouse (иначе mobile) */
const preset = opt("preset", "mobile") === "desktop" ? "desktop" : "mobile";
/** --pages /,/kk — только эти страницы (ключи ALL_PAGES через запятую) */
const only = opt("pages", "")
  .split(",")
  .map((p) => p.trim())
  .filter(Boolean);
/** Веб-кабинеты и админка — только на staging, под сессиями E2E */
const STAGING_ONLY = new Set(["/student", "/teacher", "/admin"]);
const PAGES = (
  only.length ? ALL_PAGES.filter((p) => only.includes(p.key)) : ALL_PAGES
).filter((p) => target === "staging" || !STAGING_ONLY.has(p.key));

/** Демо: ключи Supabase и Sentry пустые — главнее .env.local */
const DEMO_ENV: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SECRET_KEY: "",
  NEXT_PUBLIC_SITE_URL: "",
  GEMINI_API_KEY: "",
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: "",
  VAPID_PRIVATE_KEY: "",
  PUSH_DISPATCH_SECRET: "",
  CRON_SECRET: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_AUTH_TOKEN: "",
};

type Metrics = {
  score: number;
  /** Accessibility, 0–100 */
  a11y: number;
  fcp: number;
  lcp: number;
  tbt: number;
  cls: number;
  si: number;
  tti: number;
  /** Скрипты: передано по сети / распаковано, байт */
  jsTransfer: number;
  jsResource: number;
  jsRequests: number;
  /** Скрипты, запрошенные до события load, — первый экран */
  jsBeforeLoad: number;
  jsBeforeLoadRequests: number;
  fontTransfer: number;
  totalTransfer: number;
  lcpElement: string | null;
};

type Request = {
  resourceType?: string;
  transferSize?: number;
  resourceSize?: number;
  networkRequestTime?: number;
};
type Lhr = {
  categories: {
    performance: { score: number | null };
    accessibility?: { score: number | null };
  };
  audits: Record<
    string,
    { numericValue?: number; details?: { items?: unknown[] } }
  >;
};

function metricsOf(lhr: Lhr): Metrics {
  const a = lhr.audits;
  const num = (id: string) =>
    Math.round((a[id]?.numericValue ?? 0) * 1000) / 1000;
  const requests = (a["network-requests"]?.details?.items ?? []) as Request[];
  const observed = (a.metrics?.details?.items?.[0] ?? {}) as {
    observedLoad?: number;
  };
  const loadAt = observed.observedLoad ?? Infinity;
  const scripts = requests.filter((r) => r.resourceType === "Script");
  const early = scripts.filter((r) => (r.networkRequestTime ?? 0) <= loadAt);
  const sum = (list: Request[], key: "transferSize" | "resourceSize") =>
    list.reduce((s, r) => s + (r[key] ?? 0), 0);
  const lcpItems = a["lcp-breakdown-insight"]?.details?.items ?? [];
  const node = (lcpItems as { type?: string; nodeLabel?: string }[]).find(
    (i) => i.type === "node",
  );
  return {
    score: Math.round((lhr.categories.performance.score ?? 0) * 100),
    a11y: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
    fcp: num("first-contentful-paint"),
    lcp: num("largest-contentful-paint"),
    tbt: num("total-blocking-time"),
    cls: num("cumulative-layout-shift"),
    si: num("speed-index"),
    tti: num("interactive"),
    jsTransfer: sum(scripts, "transferSize"),
    jsResource: sum(scripts, "resourceSize"),
    jsRequests: scripts.length,
    jsBeforeLoad: sum(early, "transferSize"),
    jsBeforeLoadRequests: early.length,
    fontTransfer: sum(
      requests.filter((r) => r.resourceType === "Font"),
      "transferSize",
    ),
    totalTransfer: sum(requests, "transferSize"),
    lcpElement: node?.nodeLabel?.slice(0, 80) ?? null,
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/**
 * Цель staging: окружение сборки и куки сессий (страница → Cookie). Ключи —
 * только из .env.staging.local через loadTarget (сверка с продакшеном).
 */
async function stagingTarget(): Promise<{
  env: Record<string, string>;
  cookies: Record<string, string>;
  expectHost: string;
}> {
  const { loadTarget } = await import("../load/config");
  const target = loadTarget({ needSecret: true });
  const sessions = join(OUT_ROOT, "scripts", "e2e", ".state", "sessions.json");
  if (!existsSync(sessions))
    throw new Error("Нет сессий E2E — сначала npm run e2e:seed");
  const s = JSON.parse(readFileSync(sessions, "utf8")) as Record<
    string,
    { cookie: string }
  >;
  return {
    env: {
      ...DEMO_ENV,
      NEXT_PUBLIC_SUPABASE_URL: target.supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: target.publishableKey,
      SUPABASE_SECRET_KEY: target.secretKey,
    },
    cookies: {
      "/m/student": s.student.cookie,
      "/m/teacher": s.teacher.cookie,
      "/student": s.student.cookie,
      "/teacher": s.teacher.cookie,
      ...(s.admin ? { "/admin": s.admin.cookie } : {}),
    },
    expectHost: new URL(target.supabaseUrl).host,
  };
}

async function main() {
  const staging = target === "staging" ? await stagingTarget() : null;
  const env = staging?.env ?? DEMO_ENV;
  if (!process.env.PERF_SKIP_BUILD) nextBuild(env);
  const server = await nextStart(env);
  try {
    const hosts = await connectHosts(server.base);
    const allowed = (h: string) =>
      /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h) || h === staging?.expectHost;
    if (hosts.some((h) => !allowed(h)))
      throw new Error(
        `STOP: сборка ходит не туда (${hosts.join(", ")}) — пересоберите без PERF_SKIP_BUILD`,
      );
    if (staging && !hosts.includes(staging.expectHost))
      throw new Error("STOP: сборка не на staging — пересоберите");

    const { default: lighthouse } = await import("lighthouse");
    const config =
      preset === "desktop"
        ? (await import("lighthouse/core/config/desktop-config.js")).default
        : undefined;
    const chromeLauncher = await import("chrome-launcher");
    const outDir = join(OUT_ROOT, ".lighthouse", label);
    mkdirSync(outDir, { recursive: true });

    const results: Record<string, Metrics & { runs: Metrics[] }> = {};
    for (const { key: page, path, flags } of PAGES) {
      const list: Metrics[] = [];
      for (let i = 0; i < runs; i++) {
        const chrome = await chromeLauncher.launch({
          chromeFlags: [
            "--headless=new",
            "--no-first-run",
            "--disable-extensions",
            ...flags,
          ],
        });
        try {
          const cookie = staging?.cookies[path];
          const res = await lighthouse(`${server.base}${path}`, {
            port: chrome.port,
            output: "json",
            logLevel: "error",
            onlyCategories: ["performance", "accessibility"],
            throttlingMethod: throttling,
            ...(cookie ? { extraHeaders: { Cookie: cookie } } : {}),
          }, config);
          if (!res) throw new Error(`Lighthouse не вернул отчёт для ${page}`);
          writeFileSync(
            join(outDir, `${page.replace(/\W+/g, "_")}-${i + 1}.json`),
            res.report as string,
          );
          list.push(metricsOf(res.lhr as unknown as Lhr));
        } finally {
          await chrome.kill();
        }
      }
      // Медиана по LCP — как советует Lighthouse для нескольких прогонов
      const byLcp = median(list.map((m) => m.lcp));
      const mid = list.find((m) => m.lcp === byLcp)!;
      results[page] = {
        ...mid,
        score: median(list.map((m) => m.score)),
        a11y: median(list.map((m) => m.a11y)),
        fcp: median(list.map((m) => m.fcp)),
        tbt: median(list.map((m) => m.tbt)),
        cls: median(list.map((m) => m.cls)),
        jsBeforeLoad: median(list.map((m) => m.jsBeforeLoad)),
        runs: list,
      };
    }

    mkdirSync(join(OUT_ROOT, "docs", "perf"), { recursive: true });
    writeFileSync(
      join(OUT_ROOT, "docs", "perf", `lighthouse-${label}.json`),
      JSON.stringify(
        {
          label,
          date: new Date().toISOString(),
          target,
          preset,
          throttling,
          runs,
          pages: results,
        },
        null,
        2,
      ) + "\n",
    );

    const kb = (b: number) => `${Math.round(b / 1024)} КБ`;
    const s = (ms: number) => `${(ms / 1000).toFixed(2)} с`;
    console.log(
      `\nLighthouse ${preset} (${target}, ${throttling}), ${label}, медиана из ${runs}:`,
    );
    console.log(
      "страница | score | a11y | FCP | LCP | TBT | CLS | JS до load (запросов) | JS всего | шрифты",
    );
    for (const [page, m] of Object.entries(results))
      console.log(
        `${page} | ${m.score} | ${m.a11y} | ${s(m.fcp)} | ${s(m.lcp)} | ${Math.round(m.tbt)} мс | ${m.cls.toFixed(3)} | ${kb(m.jsBeforeLoad)} (${m.jsBeforeLoadRequests}) | ${kb(m.jsTransfer)} | ${kb(m.fontTransfer)}`,
      );
  } finally {
    server.stop();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
