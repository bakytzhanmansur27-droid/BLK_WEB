/**
 * Web Vitals страниц под сессией E2E (Playwright + CDP): LCP, CLS и INP
 * (Lighthouse в режиме навигации INP не меряет, а под админом его сессия в
 * заголовке Cookie браузерному клиенту не видна — кабинет уходит на /login).
 * Сначала вход формой (как пользователь), затем медленный 4G (150 мс,
 * 1,6 Мбит/с) и CPU ×4 и открытие страницы заново; LCP — до первого
 * действия, затем типичное действие (вкладка, раздел) — INP по Event Timing.
 * Плюс запросы к Supabase за открытие страницы: сколько, к чему, размер.
 *
 *   npx tsx scripts/e2e/server.ts        (в другом окне; E2E_SKIP_BUILD=1)
 *   npx tsx scripts/perf/vitals.ts --label before [--runs 3] [--only /m/student]
 *
 * Итог — docs/perf/vitals-<label>.json и таблица в консоли.
 */
import { chromium, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { E2E_BASE, type E2ERole } from "../e2e/config";
import { login, supabaseOrigin } from "../e2e/helpers";

const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = opt("label", "current").replace(/[^\w.-]/g, "_");
const runs = Math.max(1, Number(opt("runs", "3")) || 3);
const only = opt("only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

type PageCase = {
  path: string;
  role: E2ERole | null;
  phone: boolean;
  /** Типичное первое действие — для INP */
  act: (page: Page) => Promise<void>;
};

const tab = (name: RegExp) => async (page: Page) =>
  page.getByRole("tab", { name }).click();
const nav = (name: string) => async (page: Page) =>
  page
    .getByRole("navigation", { name: "Навигация" })
    .getByRole("button", { name })
    .click();

const CASES: PageCase[] = (
  [
    {
      path: "/",
      role: null,
      phone: true,
      // Якорь на блок контактов — прокрутка на месте, без перехода
      act: async (p) => p.locator('a[href="#contacts"]').first().click(),
    },
    {
      path: "/login",
      role: null,
      phone: true,
      act: async (p) =>
        p.getByLabel("Логин или email").pressSequentially("e2e", { delay: 30 }),
    },
    { path: "/student", role: "student", phone: false, act: tab(/Оценки/) },
    { path: "/m/student", role: "student", phone: true, act: nav("Оценки") },
    { path: "/teacher", role: "teacher", phone: false, act: tab(/Ведомость/) },
    { path: "/m/teacher", role: "teacher", phone: true, act: nav("Журнал") },
    {
      path: "/admin",
      role: "admin",
      phone: false,
      act: async (p) =>
        p
          .getByPlaceholder("Поиск студентов...")
          .pressSequentially("Иван", { delay: 30 }),
    },
  ] as PageCase[]
).filter((c) => !only.length || only.includes(c.path));

type Result = {
  lcp: number;
  cls: number;
  inp: number;
  supabase: { name: string; start: number; ms: number; bytes: number }[];
};

/** Наблюдатели Web Vitals — до любого скрипта страницы. */
const OBSERVE = () => {
  const w = window as unknown as {
    __vitals: { lcp: number; cls: number; inp: number };
  };
  w.__vitals = { lcp: 0, cls: 0, inp: 0 };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) w.__vitals.lcp = e.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as (PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
    })[])
      if (!e.hadRecentInput) w.__vitals.cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as (PerformanceEntry & {
      interactionId?: number;
    })[])
      if (e.interactionId)
        w.__vitals.inp = Math.max(w.__vitals.inp, e.duration);
  }).observe({
    type: "event",
    buffered: true,
    durationThreshold: 16,
  } as PerformanceObserverInit);
};

async function measure(
  browser: import("@playwright/test").Browser,
  c: PageCase,
): Promise<Result> {
  const context = await browser.newContext({
    baseURL: E2E_BASE,
    viewport: c.phone
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 },
    isMobile: c.phone,
    hasTouch: c.phone,
    userAgent: c.phone ? PHONE_UA : undefined,
    reducedMotion: "reduce",
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
  });
  const page = await context.newPage();
  if (c.role) await login(page, c.role);
  await context.addInitScript(OBSERVE);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const sb = supabaseOrigin();
  const supabase: Result["supabase"] = [];
  const started = new Map<import("@playwright/test").Request, number>();
  let t0 = 0;
  page.on("request", (r) => started.set(r, performance.now() - t0));
  page.on("requestfinished", async (r) => {
    if (!r.url().startsWith(sb)) return;
    const start = started.get(r) ?? 0;
    const sizes = await r.sizes().catch(() => null);
    supabase.push({
      name: `${r.method()} ${new URL(r.url()).pathname.replace(/^\/rest\/v1\//, "")}`,
      start: Math.round(start),
      ms: Math.round(performance.now() - t0 - start),
      bytes: sizes?.responseBodySize ?? 0,
    });
  });
  t0 = performance.now();
  await page.goto(c.path, { waitUntil: "load", timeout: 120_000 });
  // Кабинет готов (нет каркаса загрузки), и сеть успокоилась
  await page
    .waitForFunction(
      () => !document.querySelector('main[aria-busy="true"]'),
      undefined,
      { timeout: 90_000, polling: 100 },
    )
    .catch(() => {});
  await page
    .waitForLoadState("networkidle", { timeout: 60_000 })
    .catch(() => {});
  const lcp = await page.evaluate(
    () => (window as unknown as { __vitals: { lcp: number } }).__vitals.lcp,
  );
  await c.act(page).catch(() => {});
  await page.waitForTimeout(1500);
  const v = await page.evaluate(
    () =>
      (window as unknown as { __vitals: { cls: number; inp: number } })
        .__vitals,
  );
  await context.close();
  return {
    lcp: Math.round(lcp),
    cls: Math.round(v.cls * 1000) / 1000,
    inp: Math.round(v.inp),
    supabase: supabase.sort((a, b) => a.start - b.start),
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

async function main() {
  const browser = await chromium.launch();
  const out: Record<string, Result[]> = {};
  for (const c of CASES) {
    out[c.path] = [];
    for (let i = 0; i < runs; i++) {
      const r = await measure(browser, c);
      out[c.path].push(r);
      console.log(
        `${c.path} #${i + 1}: LCP ${r.lcp} мс, CLS ${r.cls}, INP ${r.inp} мс, Supabase ${r.supabase.length}`,
      );
    }
  }
  await browser.close();
  console.log(
    "\n| Страница | LCP | CLS | INP | Запросов к Supabase (КБ) | Повторы |\n|---|---|---|---|---|---|",
  );
  for (const [path, list] of Object.entries(out)) {
    const last = list[list.length - 1];
    const counts = new Map<string, number>();
    for (const q of last.supabase)
      counts.set(q.name, (counts.get(q.name) ?? 0) + 1);
    const dup = [...counts]
      .filter(([, n]) => n > 1)
      .map(([k, n]) => `${k} ×${n}`);
    const kb = Math.round(
      last.supabase.reduce((a, q) => a + q.bytes, 0) / 1024,
    );
    console.log(
      `| ${path} | ${median(list.map((r) => r.lcp))} мс | ${median(list.map((r) => r.cls))} | ${median(list.map((r) => r.inp))} мс | ${last.supabase.length} (${kb}) | ${dup.join(", ") || "—"} |`,
    );
  }
  const dir = join(__dirname, "..", "..", "docs", "perf");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `vitals-${label}.json`),
    JSON.stringify(
      { label, date: new Date().toISOString(), runs, pages: out },
      null,
      1,
    ),
  );
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
