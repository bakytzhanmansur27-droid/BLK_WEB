/**
 * Время входа по ролям: от нажатия «Войти» до готового первого экрана
 * кабинета (нет каркаса загрузки RoleGate — main[aria-busy]) на E2E-стенде
 * (локальный next start + Supabase staging, аккаунты npm run e2e:seed).
 * Каждый запрос после нажатия — с началом, длительностью и размером ответа:
 * так видно, что идёт последовательно, что параллельно и сколько весит
 * cabinet_snapshot. Плюс подписки Realtime (phx_join) за 3 с после готовности.
 *
 *   npx tsx scripts/e2e/server.ts        (в другом окне; E2E_SKIP_BUILD=1)
 *   npx tsx scripts/perf/login-timing.ts --label before [--runs 3] [--slow 1]
 *
 * --slow N — ещё N прогонов с медленным 4G (150 мс, 1,6 Мбит/с) и CPU ×4
 * (CDP, как пресет Lighthouse mobileSlow4G), включается после загрузки /login.
 * Админ: вход и 2FA — два отрезка, ожидание свежего кода TOTP не считается.
 * --think N — пауза между вводом и нажатием, мс (по умолчанию 2500: человек
 * вводит email и пароль дольше; за это время форма берёт токен CAPTCHA
 * впрок). До этой правки токен впрок не брался — пауза на «до» не влияет.
 * Итог — docs/perf/login-<label>.json и таблица в консоли.
 */
import {
  chromium,
  type Browser,
  type Page,
  type Request,
} from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { E2E_BASE, E2E_EMAIL, type E2ERole } from "../e2e/config";
import { accounts, freshTotp, supabaseOrigin } from "../e2e/helpers";

const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = opt("label", "current").replace(/[^\w.-]/g, "_");
const runs = Math.max(1, Number(opt("runs", "3")) || 3);
const slowRuns = Math.max(0, Number(opt("slow", "1")) || 0);
const think = Math.max(0, Number(opt("think", "2500")) || 0);
const only = opt("only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

type Scenario = { key: string; role: E2ERole; phone: boolean; home: RegExp };
const SCENARIOS: Scenario[] = (
  [
    { key: "student · веб", role: "student", phone: false, home: /\/student$/ },
    {
      key: "student · телефон",
      role: "student",
      phone: true,
      home: /\/m\/student$/,
    },
    { key: "teacher · веб", role: "teacher", phone: false, home: /\/teacher$/ },
    {
      key: "teacher · телефон",
      role: "teacher",
      phone: true,
      home: /\/m\/teacher$/,
    },
    { key: "admin · веб", role: "admin", phone: false, home: /\/admin$/ },
  ] as Scenario[]
).filter((s) => !only.length || only.some((o) => s.key.startsWith(o)));

type Req = {
  name: string;
  start: number;
  ms: number;
  bytes: number;
  status: number;
};

type Run = {
  total: number;
  /** Отрезки: вход (и 2FA у админа) */
  parts: number[];
  requests: Req[];
  realtimeJoins: string[];
  snapshotBytes: number;
  supabase: number;
};

/** Короткое имя запроса: rest/v1/rpc/cabinet_snapshot, auth/v1/token, /api/auth/login */
function shortName(r: Request, sb: string): string | null {
  const url = new URL(r.url());
  if (url.origin === sb) {
    const p = url.pathname.replace(/^\/(rest|auth|storage)\/v1\//, "$1:");
    return `${r.method()} ${p}`;
  }
  if (url.origin !== new URL(E2E_BASE).origin) return null;
  if (url.pathname.startsWith("/_next/static")) return null;
  const rsc = url.searchParams.has("_rsc") ? " (RSC)" : "";
  return `${r.method()} ${url.pathname}${rsc}`;
}

async function measure(
  browser: Browser,
  s: Scenario,
  slow: boolean,
): Promise<Run> {
  const context = await browser.newContext({
    baseURL: E2E_BASE,
    viewport: s.phone
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 },
    isMobile: s.phone,
    hasTouch: s.phone,
    userAgent: s.phone ? PHONE_UA : undefined,
    reducedMotion: "reduce",
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
  });
  const page = await context.newPage();
  const sb = supabaseOrigin();
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  if (slow) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  await page.getByLabel("Логин или email").fill(E2E_EMAIL[s.role]);
  await page.getByLabel("Пароль", { exact: true }).fill(accounts().password);
  await page.waitForTimeout(think);

  const requests: Req[] = [];
  const started = new Map<Request, number>();
  let t0 = 0;
  const now = () => performance.now() - t0;
  page.on("request", (r) => started.set(r, now()));
  page.on("requestfinished", async (r) => {
    const name = shortName(r, sb);
    const start = started.get(r);
    if (!name || start === undefined || start < 0) return;
    const end = now();
    const sizes = await r.sizes().catch(() => null);
    const res = await r.response().catch(() => null);
    requests.push({
      name,
      start: Math.round(start),
      ms: Math.round(end - start),
      bytes: sizes?.responseBodySize ?? 0,
      status: res?.status() ?? 0,
    });
  });
  const realtimeJoins: string[] = [];
  page.on("websocket", (ws) => {
    ws.on("framesent", (f) => {
      const text = typeof f.payload === "string" ? f.payload : "";
      // Протокол Realtime v2: [join_ref, ref, topic, event, payload]
      const m =
        /"(realtime:[^"]+)","phx_join"/.exec(text) ??
        (/"phx_join"/.test(text) && /"topic":"([^"]+)"/.exec(text));
      if (m) realtimeJoins.push(m[1].replace(/[0-9a-f-]{36}/, "<uid>"));
    });
  });

  const parts: number[] = [];
  t0 = performance.now();
  await page.getByRole("button", { name: "Войти в систему" }).click();
  if (s.role === "admin") {
    await page.waitForURL(/\/auth\/mfa/, { timeout: 60_000 });
    await page.getByLabel("Код из приложения").waitFor();
    parts.push(now());
    const code = await freshTotp();
    await page.getByLabel("Код из приложения").fill(code);
    const t1 = performance.now();
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    await waitReady(page, s.home);
    parts.push(performance.now() - t1);
  } else {
    await waitReady(page, s.home);
    parts.push(now());
  }
  const total = parts.reduce((a, b) => a + b, 0);
  await page.waitForTimeout(3000);
  await context.close();
  const snapshot = requests.filter((r) => r.name.includes("cabinet_snapshot"));
  return {
    total: Math.round(total),
    parts: parts.map(Math.round),
    requests: requests.sort((a, b) => a.start - b.start),
    realtimeJoins,
    snapshotBytes: snapshot.reduce((a, r) => Math.max(a, r.bytes), 0),
    supabase: requests.filter((r) => /^\w+ (rest|auth|storage):/.test(r.name))
      .length,
  };
}

/** Кабинет готов: адрес кабинета, каркаса RoleGate нет, на экране есть текст. */
async function waitReady(page: Page, home: RegExp) {
  await page.waitForURL(home, { timeout: 90_000 });
  await page.waitForFunction(
    () =>
      !document.querySelector('main[aria-busy="true"]') &&
      document.querySelector("main") !== null &&
      document.body.innerText.trim().length > 100,
    undefined,
    { timeout: 90_000, polling: 50 },
  );
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

async function main() {
  const browser = await chromium.launch();
  const out: Record<string, { good: Run[]; slow: Run[] }> = {};
  for (const s of SCENARIOS) {
    out[s.key] = { good: [], slow: [] };
    for (let i = 0; i < runs; i++) {
      const r = await measure(browser, s, false);
      out[s.key].good.push(r);
      console.log(`${s.key} #${i + 1}: ${r.total} мс (${r.parts.join(" + ")})`);
    }
    for (let i = 0; i < slowRuns; i++) {
      const r = await measure(browser, s, true);
      out[s.key].slow.push(r);
      console.log(
        `${s.key} slow4G #${i + 1}: ${r.total} мс (${r.parts.join(" + ")})`,
      );
    }
  }
  await browser.close();

  console.log(
    "\n| Роль · устройство | Вход, медиана | Slow 4G + CPU×4 | Запросов к Supabase | cabinet_snapshot | Realtime каналов |",
  );
  console.log("|---|---|---|---|---|---|");
  for (const [key, { good, slow }] of Object.entries(out)) {
    const m = median(good.map((r) => r.total));
    const sl = slow.length ? `${median(slow.map((r) => r.total))} мс` : "—";
    const last = good[good.length - 1];
    console.log(
      `| ${key} | ${m} мс | ${sl} | ${last.supabase} | ${last.snapshotBytes ? `${Math.round(last.snapshotBytes / 1024)} КБ` : "—"} | ${new Set(last.realtimeJoins).size} |`,
    );
  }
  const dir = join(__dirname, "..", "..", "docs", "perf");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `login-${label}.json`);
  writeFileSync(file, JSON.stringify(out, null, 1));
  console.log(`\n${file}`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
