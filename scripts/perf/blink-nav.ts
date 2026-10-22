/**
 * Открытие и закрытие Blink на слабом телефоне — так, как их видит
 * пользователь мобилки: нажал карточку «Спроси Blink» → экран чата; «Назад»
 * → снова Главная / «Сегодня».
 *
 * Playwright (Chromium, 390×844, UA iPhone), CPU 4× и сеть 150 мс /
 * 1,6 Мбит/с (как пресет Lighthouse mobileSlow4G в scripts/perf/lighthouse.ts).
 * История чата — 50 сообщений (максимум, lib/blink/history.ts), заставка
 * пропущена (sessionStorage blk:intro-seen).
 *
 * Сценарии для студента (/m/student) и преподавателя (/m/teacher):
 *   сразу    — кабинет только что открыт под троттлингом, карточку нажали,
 *              как только она появилась (код экрана мог ещё не загрузиться);
 *              --runs раз, каждый раз — новый контекст браузера (холодный кеш);
 *   повторно — кабинет загружен и затих, карточка на экране; --cycles
 *              циклов «открыть → назад» подряд.
 * Время — от нажатия до кадра, где виден результат: «экран» — заголовок
 * Blink (или снова карточка при закрытии), «готово» — поле ввода, история
 * отрисована и прокручена вниз. «Занято» — сумма long tasks главного потока,
 * «затишье» — когда закончились запросы и long tasks. Запросы — всё, что
 * ушло в сеть от нажатия до затишья: страница (документ / RSC), JS, Supabase,
 * прочие. Чанк экрана — файлы .next/static с кодом экрана Blink (gzip).
 *
 *   npx tsx scripts/perf/blink-nav.ts --label before [--target staging]
 *   PERF_SKIP_BUILD=1 npx tsx scripts/perf/blink-nav.ts --label after
 *   --runs 3 --cycles 5 --cpu 4
 *   PERF_ROOT=../blk-before — замер другой копии проекта (git worktree «до»)
 *
 * Цель staging — сборка с ключами staging (.env.staging.local, сверка с
 * продакшеном — scripts/load/config.ts) и вход аккаунтами E2E
 * (scripts/e2e/.state/accounts.json, npm run e2e:seed): с proxy, снимком
 * базы и запросами кабинета. Итог — docs/perf/blink-nav-<label>.json и
 * таблица в консоли.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
} from "@playwright/test";
import {
  saveBlinkHistory,
  type StoredBlinkMessage,
} from "../../lib/blink/history";
import { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "../../lib/data/session";
import {
  OUT_ROOT,
  ROOT,
  connectHosts,
  nextBuild,
  nextStart,
} from "../support/next-server";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = opt("label", "current").replace(/[^\w.-]/g, "_");
const runs = Math.max(1, Number(opt("runs", "3")) || 3);
const cycles = Math.max(1, Number(opt("cycles", "5")) || 5);
const cpu = Math.max(1, Number(opt("cpu", "4")) || 4);
const target = opt("target", "demo") === "staging" ? "staging" : "demo";

const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
/** Медленный 4G Lighthouse: 150 мс, 1,6 Мбит/с вниз, 750 Кбит/с вверх */
const NETWORK = {
  offline: false,
  latency: 150,
  downloadThroughput: (1638.4 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};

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
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
};

type Role = "student" | "teacher";
const HOME: Record<Role, string> = {
  student: "/m/student",
  teacher: "/m/teacher",
};

type Staging = {
  env: Record<string, string>;
  expectHost: string;
  password: string;
  email: Record<Role, string>;
  uids: Record<Role, string>;
};

async function stagingTarget(): Promise<Staging> {
  const { loadTarget } = await import("../load/config");
  const { readAccounts, E2E_EMAIL, TURNSTILE_TEST_SITE_KEY } =
    await import("../e2e/config");
  const t = loadTarget({ needSecret: true });
  const accounts = readAccounts();
  if (!accounts)
    throw new Error("Нет аккаунтов E2E — сначала npm run e2e:seed");
  return {
    env: {
      ...DEMO_ENV,
      NEXT_PUBLIC_SUPABASE_URL: t.supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: t.publishableKey,
      SUPABASE_SECRET_KEY: t.secretKey,
      // Тестовый ключ Turnstile всегда проходит (scripts/e2e/config.ts)
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_TEST_SITE_KEY,
    },
    expectHost: new URL(t.supabaseUrl).host,
    password: accounts.password,
    email: { student: E2E_EMAIL.student, teacher: E2E_EMAIL.teacher },
    uids: { student: accounts.uids.student, teacher: accounts.uids.teacher },
  };
}

/** История чата: 25 вопросов и 25 ответов за последний час (id="blink-msg-…" — у вопросов). */
function historyValue(): string {
  const now = Date.now();
  const messages: StoredBlinkMessage[] = Array.from({ length: 50 }, (_, i) =>
    i % 2
      ? {
          id: i,
          at: now - (50 - i) * 60_000,
          role: "blink",
          answer: {
            text:
              "Рекурсия — это когда функция вызывает саму себя для более простой версии задачи. " +
              "Важно задать базовый случай, иначе вызовы не закончатся. Попробуй разобрать пример " +
              `с факториалом: n! = n · (n − 1)!, а 0! = 1. Вопрос № ${(i + 1) / 2}.`,
            source: "ai",
            suggestions: i === 49 ? ["Мои оценки", "Дедлайны"] : undefined,
          },
        }
      : {
          id: i,
          at: now - (50 - i) * 60_000,
          role: "user",
          text: `Объясни рекурсию на примере, вопрос ${i / 2 + 1}`,
        },
  );
  let value = "";
  saveBlinkHistory("x", messages, now, {
    setItem: (_k: string, v: string) => (value = v),
  } as unknown as Storage);
  return value;
}

/** Метрики одного перехода */
type Step = {
  /** Нажатие → первый кадр нового экрана, мс */
  screen: number;
  /** Нажатие → всё готово (поле, история, прокрутка / снова карточка), мс */
  ready: number;
  /** Сумма long tasks, мс */
  busy: number;
  /** Нажатие → закончились запросы и long tasks, мс */
  settled: number;
  requests: {
    page: number;
    js: number;
    jsBytes: number;
    supabase: number;
    other: number;
  };
  urls: string[];
};

type Net = {
  url: string;
  kind: "page" | "js" | "supabase" | "other";
  start: number;
  end: number | null;
  bytes: number;
};

/** Сетевой журнал страницы (время — Date.now() узла). */
function netLog(page: Page, supabaseHost: string | null) {
  const list: Net[] = [];
  const byReq = new Map<Request, Net>();
  const kindOf = (r: Request): Net["kind"] => {
    const url = new URL(r.url());
    if (supabaseHost && url.host === supabaseHost) return "supabase";
    if (
      r.resourceType() === "document" ||
      url.searchParams.has("_rsc") ||
      r.headers()["rsc"] === "1"
    )
      return "page";
    if (r.resourceType() === "script") return "js";
    return "other";
  };
  page.on("request", (r) => {
    if (r.url().startsWith("data:")) return;
    const n: Net = {
      url: r.url(),
      kind: kindOf(r),
      start: Date.now(),
      end: null,
      bytes: 0,
    };
    list.push(n);
    byReq.set(r, n);
  });
  const done = async (r: Request) => {
    const n = byReq.get(r);
    if (!n) return;
    n.end = Date.now();
    try {
      n.bytes = (await r.sizes()).responseBodySize;
    } catch {}
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return list;
}

/** В странице: нажать и дождаться кадров «экран» и «готово». */
type Probe = "open" | "close";
async function tap(page: Page, probe: Probe, expectMessages: number) {
  return page.evaluate(
    ({ probe, expectMessages }) => {
      const seen = (el: Element | null | undefined) =>
        !!el &&
        (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) !==
          false &&
        el.getClientRects().length > 0;
      const visible = (sel: string) =>
        [...document.querySelectorAll(sel)].filter((el) => seen(el));
      const card = () =>
        visible("a, button").find((el) =>
          el.textContent?.includes("Спроси Blink"),
        ) as HTMLElement | undefined;
      const title = () =>
        visible("h1").some((el) => el.textContent?.trim() === "Blink");
      const input = () =>
        visible('input[aria-label="Вопрос для Blink"]').length > 0;
      const messages = () => document.querySelectorAll('[id^="blink-msg-"]');
      // Последний вопрос на экране и прокрутка остановилась (3 кадра подряд)
      let lastY = -1;
      let still = 0;
      const atBottom = () => {
        still = window.scrollY === lastY ? still + 1 : 0;
        lastY = window.scrollY;
        const list = messages();
        const last = list[list.length - 1];
        if (!last) return false;
        const r = last.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight && still >= 3;
      };
      const target =
        probe === "open"
          ? card()
          : (visible('button[aria-label="Назад"]')[0] as
              HTMLElement | undefined);
      if (!target) throw new Error(`нечего нажать: ${probe}`);
      const lt = (window as unknown as { __lt: PerformanceEntry[] }).__lt;
      const t0 = performance.now();
      const ltFrom = lt.length;
      target.click();
      return new Promise<{ screen: number; ready: number; busy: number }>(
        (resolve, reject) => {
          let screen = -1;
          const timeout = setTimeout(
            () =>
              reject(
                new Error(
                  `не дождались: ${probe} (заголовок ${title()}, поле ${input()}, вопросов ${messages().length}, карточка ${!!card()}, прокрутка ${window.scrollY})`,
                ),
              ),
            60_000,
          );
          const frame = () => {
            const t = performance.now() - t0;
            const shown = probe === "open" ? title() : !input() && !!card();
            if (shown && screen < 0) screen = t;
            const ready =
              probe === "open"
                ? input() && messages().length >= expectMessages && atBottom()
                : shown;
            if (screen >= 0 && ready) {
              clearTimeout(timeout);
              const busy = lt.slice(ltFrom).reduce((s, e) => s + e.duration, 0);
              resolve({ screen, ready: t, busy });
              return;
            }
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        },
      );
    },
    { probe, expectMessages },
  );
}

/** Ждать, пока нет запросов и long tasks 1 с; вернуть время последней активности. */
async function settle(page: Page, net: Net[], from: number): Promise<number> {
  let last = from;
  for (const deadline = Date.now() + 20_000; Date.now() < deadline;) {
    await page.waitForTimeout(100);
    const lastTask = await page.evaluate(() => {
      const lt = (window as unknown as { __lt: PerformanceEntry[] }).__lt;
      const e = lt[lt.length - 1];
      return e
        ? Date.now() - (performance.now() - (e.startTime + e.duration))
        : 0;
    });
    const recent = net.filter((n) => n.start >= from);
    const busyNet = recent.some((n) => n.end === null);
    last = Math.max(from, lastTask, ...recent.map((n) => n.end ?? Date.now()));
    if (!busyNet && Date.now() - last >= 1000) break;
  }
  return last - from;
}

async function step(
  page: Page,
  net: Net[],
  probe: Probe,
  expectMessages: number,
): Promise<Step> {
  const from = Date.now();
  const r = await tap(page, probe, expectMessages);
  const settled = await settle(page, net, from);
  const reqs = net.filter((n) => n.start >= from && n.start <= from + settled);
  const count = (k: Net["kind"]) => reqs.filter((n) => n.kind === k).length;
  return {
    ...r,
    settled,
    requests: {
      page: count("page"),
      js: count("js"),
      jsBytes: reqs
        .filter((n) => n.kind === "js")
        .reduce((s, n) => s + n.bytes, 0),
      supabase: count("supabase"),
      other: count("other"),
    },
    urls: reqs.map(
      (n) => `${n.kind} ${n.url.replace(/^https?:\/\/[^/]+/, "")}`,
    ),
  };
}

async function throttle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", NETWORK);
}

async function newContext(
  browser: Browser,
  base: string,
  storage: Awaited<ReturnType<BrowserContext["storageState"]>> | undefined,
  historyKey: string,
) {
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: PHONE_UA,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    colorScheme: "dark",
    storageState: storage,
  });
  const history = historyValue();
  // tsx (esbuild keepNames) оборачивает функции в __name — в странице его нет
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  await context.addInitScript(
    ({ historyKey, history }) => {
      try {
        sessionStorage.setItem("blk:intro-seen", "1");
        localStorage.setItem(historyKey, history);
      } catch {}
      const w = window as unknown as { __lt: PerformanceEntry[] };
      w.__lt = [];
      try {
        new PerformanceObserver((list) => {
          w.__lt.push(...list.getEntries());
        }).observe({ type: "longtask", buffered: true });
      } catch {}
    },
    { historyKey, history },
  );
  return context;
}

/** Карточка «Спроси Blink» видна — кабинет загружен. */
async function waitCard(page: Page) {
  await page
    .getByText("Спроси Blink")
    .filter({ visible: true })
    .first()
    .waitFor({ timeout: 120_000 });
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
function medianStep(list: Step[]): Step {
  const m = (f: (s: Step) => number) => median(list.map(f));
  return {
    screen: m((s) => s.screen),
    ready: m((s) => s.ready),
    busy: m((s) => s.busy),
    settled: m((s) => s.settled),
    requests: {
      page: m((s) => s.requests.page),
      js: m((s) => s.requests.js),
      jsBytes: m((s) => s.requests.jsBytes),
      supabase: m((s) => s.requests.supabase),
      other: m((s) => s.requests.other),
    },
    urls: list[0].urls,
  };
}

/** Файлы .next/static с кодом экрана Blink (по плейсхолдеру поля ввода), gzip. */
function blinkChunks() {
  const dir = join(ROOT, ".next", "static");
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js")) files.push(p);
    }
  };
  walk(dir);
  const marker = "Написать Blink";
  const escaped = JSON.stringify(marker)
    .slice(1, -1)
    .replace(
      /[^\x20-\x7e]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
  return files
    .map((p) => ({ p, text: readFileSync(p) }))
    .filter(({ text }) => {
      const s = text.toString("utf8");
      return (
        s.includes(marker) || s.toLowerCase().includes(escaped.toLowerCase())
      );
    })
    .map(({ p, text }) => ({
      file: p.slice(dir.length + 1).replace(/\\/g, "/"),
      bytes: text.length,
      gzip: gzipSync(text).length,
    }));
}

async function measureRole(
  browser: Browser,
  base: string,
  role: Role,
  staging: Staging | null,
) {
  const historyKey = `blk:blink-chat:${
    staging
      ? staging.uids[role]
      : `demo-${role}-${role === "student" ? CURRENT_STUDENT_ID : CURRENT_TEACHER_ID}`
  }`;
  const supabaseHost = staging?.expectHost ?? null;

  // Вход (staging) — один раз; дальше контексты берут его куки
  let storage: Awaited<ReturnType<BrowserContext["storageState"]>> | undefined;
  if (staging) {
    const context = await newContext(browser, base, undefined, historyKey);
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Логин или email").fill(staging.email[role]);
    await page.getByLabel("Пароль", { exact: true }).fill(staging.password);
    await page.getByRole("button", { name: "Войти в систему" }).click();
    await page.waitForURL((u) => u.pathname === HOME[role], {
      timeout: 60_000,
    });
    await waitCard(page);
    storage = await context.storageState();
    await context.close();
  }

  // Сразу: новый контекст, троттлинг с загрузки, нажали, как только карточка появилась
  const cold: { open: Step; close: Step }[] = [];
  for (let i = 0; i < runs; i++) {
    const context = await newContext(browser, base, storage, historyKey);
    const page = await context.newPage();
    const net = netLog(page, supabaseHost);
    await throttle(page);
    await page.goto(HOME[role], { timeout: 180_000 });
    await waitCard(page);
    const open = await step(page, net, "open", 25);
    const close = await step(page, net, "close", 0);
    cold.push({ open, close });
    await context.close();
  }

  // Повторно: кабинет затих, карточка на экране, троттлинг — только на переходы
  const context = await newContext(browser, base, storage, historyKey);
  const page = await context.newPage();
  const net = netLog(page, supabaseHost);
  await page.goto(HOME[role], { timeout: 120_000 });
  await waitCard(page);
  await page
    .getByText("Спроси Blink")
    .filter({ visible: true })
    .first()
    .scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(6000); // фоновая предзагрузка экранов (requestIdleCallback, ≤ 5 с)
  await throttle(page);
  const warm: { open: Step; close: Step }[] = [];
  for (let i = 0; i < cycles; i++) {
    const open = await step(page, net, "open", 25);
    const close = await step(page, net, "close", 0);
    warm.push({ open, close });
  }
  await context.close();

  return {
    cold: {
      open: medianStep(cold.map((c) => c.open)),
      close: medianStep(cold.map((c) => c.close)),
      runs: cold,
    },
    warm: {
      first: warm[0],
      open: medianStep(warm.map((c) => c.open)),
      close: medianStep(warm.map((c) => c.close)),
      runs: warm,
    },
  };
}

async function main() {
  const staging = target === "staging" ? await stagingTarget() : null;
  const env = staging?.env ?? DEMO_ENV;
  if (!process.env.PERF_SKIP_BUILD) nextBuild(env);
  const server = await nextStart(env);
  const browser = await chromium.launch();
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

    const roles: Role[] = ["student", "teacher"];
    const results: Record<string, Awaited<ReturnType<typeof measureRole>>> = {};
    for (const role of roles)
      results[role] = await measureRole(browser, server.base, role, staging);
    const chunks = blinkChunks();

    mkdirSync(join(OUT_ROOT, "docs", "perf"), { recursive: true });
    writeFileSync(
      join(OUT_ROOT, "docs", "perf", `blink-nav-${label}.json`),
      JSON.stringify(
        {
          label,
          date: new Date().toISOString(),
          target,
          cpu,
          network: "150 мс, 1,6 Мбит/с",
          runs,
          cycles,
          chunks,
          roles: results,
        },
        null,
        2,
      ) + "\n",
    );

    const ms = (x: number) => `${Math.round(x)}`;
    const kb = (b: number) => `${Math.round(b / 1024)} КБ`;
    const row = (name: string, s: Step) =>
      `${name} | ${ms(s.screen)} | ${ms(s.ready)} | ${ms(s.busy)} | ${ms(s.settled)} | ${s.requests.page} / ${s.requests.js} (${kb(s.requests.jsBytes)}) / ${s.requests.supabase} / ${s.requests.other}`;
    console.log(
      `\nBlink: открыть / закрыть (${target}, CPU ${cpu}×, 150 мс / 1,6 Мбит/с), ${label}, мс, медиана:`,
    );
    console.log(
      "переход | экран | готово | занято | затишье | запросы: страница / JS (байт) / Supabase / прочие",
    );
    for (const [role, r] of Object.entries(results)) {
      console.log(row(`${role} · сразу · открыть`, r.cold.open));
      console.log(row(`${role} · сразу · назад`, r.cold.close));
      console.log(row(`${role} · повторно · открыть`, r.warm.open));
      console.log(row(`${role} · повторно · назад`, r.warm.close));
    }
    console.log(
      `чанк экрана Blink: ${chunks.map((c) => `${c.file} ${kb(c.gzip)} gzip (${kb(c.bytes)})`).join(", ") || "не найден"}`,
    );
  } finally {
    await browser.close();
    server.stop();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
