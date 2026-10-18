/**
 * S0 «Вход» — малый сценарий: лимиты входа проверяются отдельно, чтобы
 * основная нагрузка их не трогала (там — готовые сессии, sessions.ts).
 *   1. LOGINS (10) удачных входов через наш /api/auth/login (Preview) —
 *      задержка входа целиком (лимит неудач, signInWithPassword, журнал);
 *   2. 6 неверных паролей подряд на один email — ждём 429 нашего лимита
 *      (5 неудач на IP + email за 15 мин, login_throttle_*);
 *   3. TOKENS (20) входов паролем напрямую в Supabase Auth /token — где
 *      начинается 429 Auth (лимит на IP, Dashboard → Authentication → Rate Limits).
 * Пароль — из .state/accounts.json. Всё — один VU, по очереди.
 *
 *   npx tsx scripts/load/run.ts s0
 */
import http from "k6/http";
import { sleep } from "k6";
import { Counter, Trend } from "k6/metrics";
import { ANON, BYPASS, SITE, state, SUPABASE } from "./lib/config.js";
import { summary } from "./lib/step.js";

const acc = state("accounts.json");
if (!acc) throw new Error("Нет .state/accounts.json");
const LOGINS = Number(__ENV.LOGINS || 10);
const TOKENS = Number(__ENV.TOKENS || 20);
/**
 * Токен Turnstile: фиктивный тестовый (его принимает тестовый секрет на
 * staging; без CAPTCHA Supabase его не смотрит). Свой — CAPTCHA_TOKEN.
 */
const CAPTCHA = __ENV.CAPTCHA_TOKEN || "XXXX.DUMMY.TOKEN.XXXX";

const loginMs = new Trend("auth_login_ms", true);
const tokenMs = new Trend("auth_token_ms", true);
const status = new Counter("auth_status");
/** Каждый ответ — строкой в консоль (run.ts сохраняет вывод): шаг № → HTTP-статус. */
const note = (step, n, r) => {
  status.add(1);
  console.log(
    `S0 ${step} #${n} → HTTP ${r.status} за ${Math.round(r.timings.duration)} мс`,
  );
};

export const options = {
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)", "max"],
  scenarios: {
    step: {
      executor: "per-vu-iterations",
      vus: 1,
      iterations: 1,
      maxDuration: "10m",
    },
  },
};

const site = (path, body) =>
  http.post(`${SITE}${path}`, JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json",
      Origin: SITE,
      "x-vercel-protection-bypass": BYPASS,
    },
    redirects: 0,
    tags: { name: `api:${path}`, kind: "vercel" },
  });

export default function auth() {
  const people = acc.students.slice(0, Math.max(LOGINS, TOKENS));
  if (SITE) {
    for (let i = 0; i < LOGINS && i < people.length; i++) {
      const t = Date.now();
      const r = site("/api/auth/login", {
        email: people[i].email,
        password: acc.password,
        captchaToken: CAPTCHA,
      });
      loginMs.add(Date.now() - t);
      note("login_ok", i + 1, r);
      sleep(1);
    }
    const victim = people[people.length - 1];
    for (let i = 1; i <= 6; i++) {
      const r = site("/api/auth/login", {
        email: victim.email,
        password: `wrong-${i}-password`,
        captchaToken: CAPTCHA,
      });
      note("login_wrong", i, r);
    }
  }
  for (let i = 0; i < TOKENS && i < people.length; i++) {
    const t = Date.now();
    const r = http.post(
      `${SUPABASE}/auth/v1/token?grant_type=password`,
      JSON.stringify({
        email: people[i].email,
        password: acc.password,
        gotrue_meta_security: { captcha_token: CAPTCHA },
      }),
      {
        headers: { apikey: ANON, "Content-Type": "application/json" },
        tags: { name: "auth:token", kind: "supabase" },
      },
    );
    tokenMs.add(Date.now() - t);
    note("token", i + 1, r);
  }
}

export function handleSummary(data) {
  const base = summary(data);
  const v = (k) => (data.metrics[k] ? data.metrics[k].values : {});
  base.stdout += `auth: /api/auth/login ${JSON.stringify(v("auth_login_ms"))}, /token ${JSON.stringify(v("auth_token_ms"))}
`;
  return base;
}
