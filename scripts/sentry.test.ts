/**
 * Sentry без личных данных (lib/sentry/scrub.ts) и адрес в CSP; адрес
 * Gemini для E2E-мока — только loopback (lib/ai/server.ts).
 * Запуск: npm test
 */
// Заглушка server-only и окружения маршрутов
import "./support/route-harness";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { geminiEndpoint } from "../lib/ai/server";
import { contentSecurityPolicy, sentrySource } from "../lib/security/csp";
import {
  scrubBreadcrumb,
  scrubEvent,
  scrubText,
  scrubUrl,
  type SentryLikeEvent,
} from "../lib/sentry/scrub";

const QR =
  "1f6c2d1e-3b4a-4c5d-8e9f-0a1b2c3d4e5f.358912345.Zx9_aB3dEf5gH7jK9mN1pQ";
const JWT =
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1LXN0dWRlbnQtN2YzYSJ9.dGVzdC1zaWduYXR1cmUtMTIz";

describe("scrubText / scrubUrl", () => {
  it("email, ИИН, телефон, JWT, ключ Supabase, токен QR", () => {
    const out = scrubText(
      `d.seitkazy@blk.edu 040512345678 +7 701 123 45 67 ${JWT} sb_secret_abcdefgh12345 ${QR}`,
    );
    for (const leak of [
      "d.seitkazy@blk.edu",
      "040512345678",
      "701 123",
      JWT,
      "sb_secret_abcdefgh12345",
      QR,
    ])
      assert.ok(!out.includes(leak), `осталось: ${leak} → ${out}`);
  });

  it("адрес — без query и #: токен QR, ссылка приглашения, уведомление", () => {
    assert.equal(
      scrubUrl(`https://blk.example/m/attend?t=${QR}`),
      "https://blk.example/m/attend",
    );
    assert.equal(
      scrubUrl("https://blk.example/auth/accept?token_hash=abc&type=invite#x"),
      "https://blk.example/auth/accept",
    );
    assert.equal(scrubUrl("/m/student#n=42"), "/m/student");
  });
});

describe("scrubEvent", () => {
  const event = (): SentryLikeEvent => ({
    message: "Не удалось для d.seitkazy@blk.edu",
    user: {
      id: "u-student-7f3a",
      email: "d.seitkazy@blk.edu",
      ip_address: "10.0.0.1",
      username: "Данияр Сейтказы",
    },
    request: {
      url: `https://blk.example/m/attend?t=${QR}`,
      data: { question: "Мои оценки по алгоритмам" },
      query_string: `t=${QR}`,
      cookies: { "sb-x-auth-token": JWT },
      headers: { cookie: `sb=${JWT}`, "user-agent": "Mozilla/5.0" },
    },
    exception: {
      values: [
        {
          type: "TypeError",
          value: "Key (email)=(d.seitkazy@blk.edu) already exists",
          stacktrace: {
            frames: [
              {
                abs_path: `https://blk.example/m/attend?t=${QR}`,
                vars: { grade: 87 },
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      {
        category: "ui.click",
        message: 'button.text-sm[aria-label="Отметить: Сейтказы Данияр"]',
      },
      {
        category: "fetch",
        data: {
          method: "POST",
          url: `/api/ai/blink?x=1`,
          status_code: 200,
          body: "Мои оценки",
        },
      },
      {
        category: "console",
        message: "token " + JWT,
        data: { arguments: ["87"] },
      },
    ],
    extra: { blink: "Объясни рекурсию" },
  });

  it("пользователь — только id; без email, IP, имени", () => {
    const out = scrubEvent(event())!;
    assert.deepEqual(out.user, { id: "u-student-7f3a" });
  });

  it("запрос — адрес без query, только User-Agent; без тела, cookies, query", () => {
    const out = scrubEvent(event())!;
    assert.deepEqual(out.request, {
      url: "https://blk.example/m/attend",
      headers: { "user-agent": "Mozilla/5.0" },
    });
  });

  it("в событии не остаётся ни одного личного значения и токена", () => {
    const raw = JSON.stringify(scrubEvent(event()));
    for (const leak of [
      "d.seitkazy@blk.edu",
      "Сейтказы",
      "Данияр",
      "10.0.0.1",
      QR,
      JWT,
      "Мои оценки",
      "Объясни рекурсию",
      '"grade"',
    ])
      assert.ok(!raw.includes(leak), `в Sentry ушло: ${leak}`);
  });

  it("ожидаемые ошибки (DataError, LessonConflictError) не отправляются", () => {
    const e = Object.assign(new Error("Иванов А. уже ведёт пару"), {
      name: "DataError",
    });
    assert.equal(scrubEvent(event(), { originalException: e }), null);
    const conflict = event();
    conflict.exception!.values![0].type = "LessonConflictError";
    assert.equal(scrubEvent(conflict), null);
  });

  it("крошка клика — без атрибутов, fetch — метод, статус и адрес без query", () => {
    assert.deepEqual(
      scrubBreadcrumb({
        category: "ui.click",
        message: 'div > button[title="Иванов"]',
        data: { x: 1 },
      }),
      { category: "ui.click", message: "div > button" },
    );
    assert.deepEqual(
      scrubBreadcrumb({
        category: "fetch",
        data: {
          method: "GET",
          url: "/rest/v1/grades?student_id=eq.ST-1",
          status_code: 200,
        },
      }),
      {
        category: "fetch",
        data: { method: "GET", url: "/rest/v1/grades", status_code: 200 },
      },
    );
  });
});

describe("CSP: адрес Sentry из DSN", () => {
  it("только хост приёма, без ключа и проекта", () => {
    assert.equal(
      sentrySource("https://abc123@o42.ingest.de.sentry.io/7"),
      "https://o42.ingest.de.sentry.io",
    );
    assert.equal(sentrySource(""), "");
    assert.equal(sentrySource("не адрес"), "");
  });

  it("без DSN connect-src как раньше, с DSN — плюс адрес Sentry", () => {
    const prev = process.env.NEXT_PUBLIC_SENTRY_DSN;
    try {
      delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      const without = contentSecurityPolicy({
        nonce: "n",
        dev: false,
        https: true,
      });
      assert.ok(!/sentry/.test(without));
      process.env.NEXT_PUBLIC_SENTRY_DSN = "https://k@o9.ingest.sentry.io/1";
      const withDsn = contentSecurityPolicy({
        nonce: "n",
        dev: false,
        https: true,
      });
      const connect = withDsn
        .split(";")
        .find((d) => d.trim().startsWith("connect-src"))!;
      assert.match(connect, / https:\/\/o9\.ingest\.sentry\.io(\s|$)/);
      assert.ok(!connect.includes("k@"));
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      else process.env.NEXT_PUBLIC_SENTRY_DSN = prev;
    }
  });
});

describe("GEMINI_BASE_URL (мок для E2E) — только loopback", () => {
  const withBase = (value: string | undefined) => {
    const prev = process.env.GEMINI_BASE_URL;
    if (value === undefined) delete process.env.GEMINI_BASE_URL;
    else process.env.GEMINI_BASE_URL = value;
    try {
      return geminiEndpoint();
    } finally {
      if (prev === undefined) delete process.env.GEMINI_BASE_URL;
      else process.env.GEMINI_BASE_URL = prev;
    }
  };
  const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/models";
  it("не задан — Google", () => assert.equal(withBase(undefined), GOOGLE));
  it("127.0.0.1 / localhost — мок", () => {
    assert.equal(
      withBase("http://127.0.0.1:3101/v1beta/models/"),
      "http://127.0.0.1:3101/v1beta/models",
    );
    assert.equal(
      withBase("http://localhost:3101/m"),
      "http://localhost:3101/m",
    );
  });
  it("чужой адрес — всё равно Google (ключ не уйдёт)", () => {
    for (const bad of [
      "https://evil.example/v1beta/models",
      "http://127.0.0.1.evil.example/m",
      "http://user@evil.example@127.0.0.1/m".replace("@127.0.0.1", ""),
      "file:///etc/passwd",
    ])
      assert.equal(withBase(bad), GOOGLE, bad);
  });
});
