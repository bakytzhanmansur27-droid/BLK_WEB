/**
 * Заголовки безопасности на собранном сервере: next build + next start на
 * свободном порту (ключи Supabase и секреты — фиктивные, переопределяют
 * .env.local: ни одного запроса к настоящему Supabase), GET / и /login.
 *
 *   npm run test:headers                      — со сборкой
 *   HEADERS_SKIP_BUILD=1 npm run test:headers — уже собранный .next
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

const root = join(__dirname, "..");
const NEXT = join(root, "node_modules", "next", "dist", "bin", "next");
const SUPABASE = "https://headers-test.supabase.co";
/** Фиктивный DSN: сборка с Sentry, в connect-src — только его адрес */
const SENTRY_DSN = "https://0123456789abcdef@o42.ingest.de.sentry.io/7";
const SENTRY_INGEST = "https://o42.ingest.de.sentry.io";

/** Фиктивное окружение: главнее .env.local (Next не перезаписывает process.env) */
const FAKE_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: SUPABASE,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_headers_test_key",
  NEXT_PUBLIC_SITE_URL: "https://blk.example",
  SUPABASE_SECRET_KEY: "sb_secret_headers_test_value_0123456789",
  GEMINI_API_KEY: "gemini-headers-test-value-0123456789",
  VAPID_PRIVATE_KEY: "vapid-private-headers-test-0123456789",
  PUSH_DISPATCH_SECRET: "push-dispatch-headers-test-0123456789",
  CRON_SECRET: "push-dispatch-headers-test-0123456789",
  NEXT_PUBLIC_SENTRY_DSN: SENTRY_DSN,
  // Тестовый ключ Turnstile: в CSP — challenges.cloudflare.com
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000BB",
  // Без токена source maps не создаются и не загружаются
  SENTRY_AUTH_TOKEN: "",
  NEXT_TELEMETRY_DISABLED: "1",
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });

let server: ChildProcess | null = null;
let base = "";
const pages = new Map<string, Response & { html: string }>();

before(
  async () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...FAKE_ENV,
      NODE_ENV: "production",
    };
    if (!process.env.HEADERS_SKIP_BUILD) {
      const build = spawnSync(process.execPath, [NEXT, "build"], {
        cwd: root,
        env,
        stdio: "inherit",
      });
      assert.equal(build.status, 0, "next build завершился с ошибкой");
    }
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const child = spawn(
      process.execPath,
      [NEXT, "start", "-p", String(port), "-H", "127.0.0.1"],
      {
        cwd: root,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    server = child;
    let log = "";
    child.stdout?.on("data", (d) => (log += d));
    child.stderr?.on("data", (d) => (log += d));
    const deadline = Date.now() + 60_000;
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
    for (const path of ["/", "/login"]) {
      const res = await fetch(`${base}${path}`, { redirect: "manual" });
      pages.set(path, Object.assign(res, { html: await res.text() }));
    }
  },
  { timeout: 15 * 60_000 },
);

after(() => {
  server?.kill();
});

describe("GET /email/blvck-logo.png (логотип в письмах)", () => {
  it("открывается без входа, PNG, кешируется", async () => {
    // Без куки сессии: proxy не должен уводить на /login
    const res = await fetch(`${base}/email/blvck-logo.png`, {
      redirect: "manual",
    });
    assert.equal(res.status, 200, res.headers.get("location") ?? "");
    assert.equal(res.headers.get("content-type"), "image/png");
    const cache = res.headers.get("cache-control") ?? "";
    assert.match(cache, /\bpublic\b/);
    assert.ok(Number(/max-age=(\d+)/.exec(cache)?.[1] ?? 0) >= 3600, cache);
    const png = new Uint8Array(await res.arrayBuffer());
    // Сигнатура PNG и размер 560×120 (2x к width="280" в шаблонах)
    assert.deepEqual([...png.slice(1, 4)], [0x50, 0x4e, 0x47]);
    const view = new DataView(png.buffer);
    assert.deepEqual([view.getUint32(16), view.getUint32(20)], [560, 120]);
  });
});

const directives = (csp: string) =>
  new Map(
    csp
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...values] = d.split(/\s+/);
        return [name, values] as const;
      }),
  );

for (const path of ["/", "/login"]) {
  describe(`GET ${path}`, () => {
    const res = () => pages.get(path)!;
    const header = (name: string) => res().headers.get(name) ?? "";

    it("ответ получен", () =>
      assert.ok(res().status < 500, String(res().status)));

    it("Content-Security-Policy: nonce + strict-dynamic, без unsafe-eval, frame-ancestors 'none'", () => {
      const csp = directives(header("content-security-policy"));
      const script = csp.get("script-src") ?? [];
      assert.ok(
        script.some((v) => /^'nonce-[A-Za-z0-9+/=_-]{16,}'$/.test(v)),
        script.join(" "),
      );
      assert.ok(script.includes("'strict-dynamic'"));
      assert.ok(
        !script.includes("'unsafe-eval'") &&
          !script.includes("'unsafe-inline'"),
        script.join(" "),
      );
      assert.ok(!header("content-security-policy").includes("unsafe-eval"));
      assert.deepEqual(csp.get("frame-ancestors"), ["'none'"]);
      // Turnstile: iframe и api.js — только challenges.cloudflare.com
      assert.deepEqual(csp.get("frame-src"), [
        "https://challenges.cloudflare.com",
      ]);
      assert.ok(script.includes("https://challenges.cloudflare.com"));
      assert.deepEqual(csp.get("object-src"), ["'none'"]);
      assert.deepEqual(csp.get("base-uri"), ["'self'"]);
      const connect = csp.get("connect-src") ?? [];
      assert.ok(
        connect.includes(SUPABASE) &&
          connect.includes(SUPABASE.replace("https", "wss")),
        connect.join(" "),
      );
      assert.ok(
        !connect.includes("*") && !(csp.get("default-src") ?? []).includes("*"),
      );
      // Sentry: ровно адрес приёма из DSN, без ключа и без *.sentry.io
      assert.ok(connect.includes(SENTRY_INGEST), connect.join(" "));
      assert.ok(
        !connect.some((v) => v.includes("*") || v.includes("0123456789abcdef")),
        connect.join(" "),
      );
    });

    it("nonce разный на каждый запрос и стоит у всех <script> страницы", async () => {
      const nonceOf = (csp: string) => /'nonce-([^']+)'/.exec(csp)?.[1];
      const first = nonceOf(header("content-security-policy"));
      const again = await fetch(`${base}${path}`, { redirect: "manual" });
      assert.notEqual(
        nonceOf(again.headers.get("content-security-policy") ?? ""),
        first,
      );
      await again.text();
      const scripts = res().html.match(/<script\b[^>]*>/g) ?? [];
      for (const tag of scripts)
        assert.ok(tag.includes(`nonce="${first}"`), tag);
    });

    it("HSTS — 2 года и поддомены", () => {
      assert.match(header("strict-transport-security"), /max-age=(\d+)/);
      assert.ok(
        Number(/max-age=(\d+)/.exec(header("strict-transport-security"))![1]) >=
          31536000,
      );
      assert.match(header("strict-transport-security"), /includeSubDomains/);
    });

    it("X-Frame-Options: DENY, nosniff, Referrer-Policy", () => {
      assert.equal(header("x-frame-options"), "DENY");
      assert.equal(header("x-content-type-options"), "nosniff");
      assert.equal(
        header("referrer-policy"),
        "strict-origin-when-cross-origin",
      );
    });

    it("Permissions-Policy: камера и wake lock — только свой сайт, микрофон и остальное закрыты", () => {
      const pp = header("permissions-policy");
      assert.match(pp, /camera=\(self\)/);
      assert.match(pp, /screen-wake-lock=\(self\)/);
      for (const f of [
        "microphone",
        "geolocation",
        "payment",
        "usb",
        "display-capture",
      ])
        assert.match(pp, new RegExp(`${f}=\\(\\)`), f);
    });

    it("без X-Powered-By", () =>
      assert.equal(res().headers.get("x-powered-by"), null));

    it("в HTML нет значений серверных секретов", () => {
      for (const name of [
        "SUPABASE_SECRET_KEY",
        "GEMINI_API_KEY",
        "VAPID_PRIVATE_KEY",
        "PUSH_DISPATCH_SECRET",
      ] as const)
        assert.ok(!res().html.includes(FAKE_ENV[name]), name);
    });
  });
}
