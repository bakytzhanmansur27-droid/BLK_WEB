/**
 * Часть B — через Preview-деплой Vercel (STAGING_SITE_URL), малыми
 * ступенями (до 200): задержка страниц (proxy: сессия, app_status, CSP) и
 * функций /api. Заголовок x-vercel-protection-bypass (STAGING_VERCEL_BYPASS)
 * — Deployment Protection Preview пропускает автоматизацию.
 * Сессия — кука @supabase/ssr (sb-<ref>-auth-token, base64-…, кусками по
 * 3180 символов), как после входа в браузере.
 *   студенты (80%): /m/student → /m/student/blink (теперь redirect на
 *   /m/student#blink — вторая страница кабинета; профиль не меняли, чтобы
 *   прогоны сравнивались с docs/load-test-report.md);
 *   преподаватели (20%): /m/teacher → GET /api/ai/generate-test (функция без Gemini).
 * Blink (Gemini) — только BLINK=N запросов один раз в setup, ради задержки.
 *
 *   npx tsx scripts/load/run.ts b --steps 10,25,50,100,200
 */
import http from "k6/http";
import encoding from "k6/encoding";
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Rate, Trend } from "k6/metrics";
import {
  BYPASS,
  DURATION,
  SITE,
  students,
  SUPABASE,
  teachers,
  VUS,
} from "./lib/config.js";
import { summary } from "./lib/step.js";

if (!SITE)
  throw new Error(
    "Часть B: задайте STAGING_SITE_URL (Preview ветки load-test)",
  );
const REF = /^https?:\/\/([^.]+)\./.exec(SUPABASE)[1];
const COOKIE = `sb-${REF}-auth-token`;
const CHUNK = 3180;

const failed = new Rate("load_failed");
const err429 = new Counter("err_429");
const err5xx = new Counter("err_5xx");
const err4xx = new Counter("err_4xx");
const errTimeout = new Counter("err_timeout");
const blinkMs = new Trend("blink_ms", true);

export const options = {
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)", "max"],
  scenarios: {
    step: { executor: "constant-vus", vus: VUS, duration: DURATION },
  },
  thresholds: {
    "http_req_duration{kind:vercel}": ["p(95)<3000"],
    load_failed: ["rate<0.02"],
    "http_req_duration{name:page:/m/student}": ["p(95)<600000"],
    "http_req_duration{name:page:/m/student/blink}": ["p(95)<600000"],
    "http_req_duration{name:page:/m/teacher}": ["p(95)<600000"],
    "http_req_duration{name:api:generate-test}": ["p(95)<600000"],
  },
};

/** Кука сессии как у @supabase/ssr: base64url(JSON), куски name.0, name.1… */
function sessionCookie(s) {
  const value =
    "base64-" +
    encoding.b64encode(
      JSON.stringify({
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        expires_at: s.expires_at,
        expires_in: Math.max(0, s.expires_at - Math.floor(Date.now() / 1000)),
        token_type: "bearer",
        user: {
          id: s.uid,
          aud: "authenticated",
          role: "authenticated",
          email: s.email,
        },
      }),
      "rawurl",
    );
  if (value.length <= CHUNK) return `${COOKIE}=${value}`;
  const parts = [];
  for (let i = 0; i * CHUNK < value.length; i++)
    parts.push(`${COOKIE}.${i}=${value.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  return parts.join("; ");
}

function page(path, s, name, extra = {}) {
  const res = http.request(
    extra.method || "GET",
    `${SITE}${path}`,
    extra.body || null,
    {
      headers: Object.assign(
        {
          Cookie: sessionCookie(s),
          "x-vercel-protection-bypass": BYPASS,
          Origin: SITE,
          "User-Agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) blk-load-test",
        },
        extra.headers || {},
      ),
      redirects: 0,
      tags: { name, kind: "vercel" },
      timeout: "60s",
    },
  );
  // Редирект на /login — сессия не принята: это ошибка, не успех
  const good = res.status === 200;
  failed.add(!good, { name });
  if (!good) {
    if (res.status === 0) errTimeout.add(1, { name });
    else if (res.status === 429) err429.add(1, { name });
    else if (res.status >= 500) err5xx.add(1, { name });
    else err4xx.add(1, { name });
  }
  return res;
}

export function setup() {
  const n = Number(__ENV.BLINK || 0);
  for (let i = 0; i < n; i++) {
    const t = Date.now();
    page("/api/ai/blink", students[i % students.length], "api:blink", {
      method: "POST",
      body: JSON.stringify({
        question: "Что такое нормализация баз данных?",
        subjects: [],
      }),
      headers: { "Content-Type": "application/json" },
    });
    blinkMs.add(Date.now() - t);
    sleep(5);
  }
}

export default function browse() {
  const id = exec.vu.idInTest;
  if (exec.vu.iterationInScenario === 0) sleep(Math.random() * 10);
  if (id % 5 === 0 && teachers.length) {
    const t = teachers[(id / 5 - 1) % teachers.length];
    page("/m/teacher", t, "page:/m/teacher");
    sleep(5);
    page("/api/ai/generate-test", t, "api:generate-test");
  } else {
    const s = students[(id - 1) % students.length];
    page("/m/student", s, "page:/m/student");
    sleep(5);
    page("/m/student/blink", s, "page:/m/student/blink");
  }
  sleep(20 + Math.random() * 20);
}

export const handleSummary = summary;
