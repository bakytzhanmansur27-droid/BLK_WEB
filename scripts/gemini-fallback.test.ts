/**
 * Gemini — устойчивость к лимитам: 429 основной модели → запасная и пауза
 * основной до сброса (Retry-After / RetryInfo / час); обе не ответили →
 * «ИИ сейчас перегружен» (503, не 500), лимит пользователя возвращён;
 * 500/503 → запасная, как раньше. Маршруты /api/ai/blink и
 * /api/ai/generate-test на стенде (scripts/support/route-harness.ts).
 *
 *   npm test
 */
import * as h from "./support/route-harness";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  DEFAULT_GEMINI_FALLBACK_MODEL as LITE,
  DEFAULT_GEMINI_MODEL as MAIN,
  QUOTA_PAUSE_DEFAULT_SEC,
  modelPausedFor,
  quotaPauseSec,
  resetModelPauses,
} from "../lib/ai/server";
import { overloadedText } from "../lib/blink/refusals";

type Handler = (r: Request) => Promise<Response>;

const INST = "11111111-1111-4111-8111-111111111111";
const STUDENT: h.Session = {
  uid: "u-student-429",
  role: "student",
  institutionId: INST,
};
const TEACHER: h.Session = {
  uid: "u-teacher-429",
  role: "teacher",
  institutionId: INST,
};

const blink = (h.route("ai/blink") as Record<string, Handler>).POST;
const generate = (h.route("ai/generate-test") as Record<string, Handler>).POST;

const GENERATE_BODY = {
  mode: "generate",
  groupId: "G",
  subjectId: "S",
  subject: "Физика",
  sourceText:
    "Сила тока — это заряд, прошедший через сечение проводника за единицу времени. ".repeat(
      8,
    ),
  count: 5,
  difficulty: "medium",
  language: "ru",
  type: "single",
};

async function call(
  handler: Handler,
  session: h.Session,
  path: string,
  body: unknown,
) {
  h.setSession(session);
  const r = await h.respond(
    await handler(h.request("POST", `/api/${path}`, { body })),
  );
  await new Promise((r) => setTimeout(r, 5)); // after(): ai_usage, возврат лимита
  return r;
}
const ask = (question = "Что такое граф?") =>
  call(blink, STUDENT, "ai/blink", { question, subjects: [] });

/** Модель из адреса запроса к Gemini. */
const modelOf = (url: string) => /models\/([^:]+):/.exec(url)?.[1] ?? "";
const calledModels = () => h.geminiCalls().map((c) => modelOf(c.url));

const json = (status: number, body: unknown, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const quota429 = (headers: HeadersInit = {}, details?: unknown[]) =>
  json(
    429,
    {
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        message: "Quota exceeded",
        details,
      },
    },
    headers,
  );
const busy503 = () =>
  json(503, { error: { code: 503, status: "UNAVAILABLE", message: "busy" } });

/** Ответы по моделям: функция или Response на каждый вызов. */
function gemini(by: Record<string, () => Response>) {
  h.onGemini((_body, url) => {
    const reply = by[modelOf(url)];
    assert.ok(reply, `неожиданный вызов ${modelOf(url)}`);
    return reply();
  });
}
const answer = (text: string) => () => h.geminiReply(text);
const questionsReply = () =>
  h.geminiReply(
    JSON.stringify({
      questions: Array.from({ length: 6 }, (_, i) => ({
        text: `Что такое величина номер ${i + 1}?`,
        options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`],
        correct: 0,
      })),
    }),
  );

const usage = () =>
  h
    .adminCalls()
    .filter((c) => c.name === "ai_usage.insert")
    .map((c) => c.payload as Record<string, unknown>);
const refunds = () =>
  h
    .adminCalls()
    .filter((c) => c.kind === "rpc" && c.name === "refund_ai_quota");
const quotaTaken = () =>
  h.calls.filter((c) => c.name === "take_ai_quota").length;

beforeEach(() => {
  h.reset();
  resetModelPauses();
});

describe("Blink: 429 основной модели", () => {
  it("основная 429 → ответ от запасной, ai_usage: fallback, http_429 = 1", async () => {
    gemini({
      [MAIN]: () => quota429(),
      [LITE]: answer("Граф — вершины и рёбра."),
    });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "Граф — вершины и рёбра.");
    assert.deepEqual(calledModels(), [MAIN, LITE]);
    const [row] = usage();
    assert.equal(row.status, "fallback");
    assert.equal(row.model, LITE);
    assert.equal(row.fallback_used, true);
    assert.equal(row.http_429, 1);
  });

  it("повторно в течение часа — основная не вызывается, сразу запасная", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: answer("Ответ.") });
    await ask();
    h.reset();
    gemini({ [LITE]: answer("Снова ответ.") });
    const r = await ask("Что такое стек?");
    assert.equal(r.status, 200);
    assert.deepEqual(calledModels(), [LITE], "основная на паузе");
    assert.equal(usage()[0].http_429, 0);
    assert.ok(modelPausedFor(MAIN) > QUOTA_PAUSE_DEFAULT_SEC - 60);
  });

  it("через час пауза снимается", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: answer("Ответ.") });
    await ask();
    assert.equal(
      modelPausedFor(MAIN, Date.now() + (QUOTA_PAUSE_DEFAULT_SEC + 1) * 1000),
      0,
    );
  });

  it("обе 429 → «перегружен» 503, лимит возвращён, ai_usage: quota_429", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: () => quota429() });
    const r = await ask();
    assert.equal(r.status, 503);
    assert.notEqual(r.status, 500);
    assert.equal(r.json.code, "overloaded");
    assert.equal(
      r.json.error,
      "ИИ сейчас перегружен — попробуй через несколько минут.",
    );
    assert.equal(quotaTaken(), 1);
    const [refund] = refunds();
    assert.deepEqual(refund.args, {
      p_profile: STUDENT.uid,
      p_feature: "blink",
    });
    const [row] = usage();
    assert.equal(row.status, "quota_429");
    assert.equal(row.http_429, 2);
  });

  it("обе на паузе → «перегружен» без запроса к Google и без списания лимита", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: () => quota429() });
    await ask();
    h.reset();
    const r = await ask("Ещё вопрос");
    assert.equal(r.status, 503);
    assert.equal(r.json.error, overloadedText("ru"));
    assert.equal(h.geminiCalls().length, 0);
    assert.equal(quotaTaken(), 0, "take_ai_quota не вызван");
    assert.equal(refunds().length, 0);
    const [row] = usage();
    assert.equal(row.status, "quota_429");
    assert.equal(row.model, null);
  });

  it("«перегружен» — на языке вопроса", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: () => quota429() });
    const r = await ask("Рекурсия деген не?");
    assert.equal(r.json.error, overloadedText("kk"));
  });
});

describe("Blink: 500/503 — как раньше", () => {
  it("основная 503 (и повтор) → запасная; основная без паузы", async () => {
    gemini({ [MAIN]: busy503, [LITE]: answer("Ответ запасной.") });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "Ответ запасной.");
    assert.deepEqual(
      calledModels(),
      [MAIN, MAIN, LITE],
      "один повтор основной",
    );
    assert.equal(modelPausedFor(MAIN), 0, "503 не ставит паузу");
    assert.equal(usage()[0].status, "fallback");
  });

  it("обе 503 → «перегружен», лимит возвращён, ai_usage: overloaded", async () => {
    gemini({ [MAIN]: busy503, [LITE]: busy503 });
    const r = await ask();
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "overloaded");
    assert.equal(refunds().length, 1);
    assert.equal(usage()[0].status, "overloaded");
  });

  it("основная ответила — ai_usage: ok", async () => {
    gemini({ [MAIN]: answer("Ответ основной.") });
    await ask();
    assert.deepEqual(calledModels(), [MAIN]);
    assert.equal(usage()[0].status, "ok");
    assert.equal(refunds().length, 0);
  });
});

describe("Генерация теста", () => {
  beforeEach(() =>
    h.rpc("teaches_subject", () => ({ data: true, error: null })),
  );

  it("основная 429 → вопросы от запасной", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: questionsReply });
    const r = await call(generate, TEACHER, "ai/generate-test", GENERATE_BODY);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json.questions as unknown[]).length, 5);
    assert.equal(usage()[0].status, "fallback");
  });

  it("обе 429 → понятный текст, лимит «generate» возвращён, не 500", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: () => quota429() });
    const r = await call(generate, TEACHER, "ai/generate-test", GENERATE_BODY);
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "overloaded");
    assert.equal(
      r.json.error,
      "ИИ сейчас перегружен — попробуй позже. Файл и настройки сохранены.",
    );
    assert.deepEqual(refunds()[0].args, {
      p_profile: TEACHER.uid,
      p_feature: "generate",
    });
  });

  it("замена вопроса при паузе обеих — без Google и без лимита", async () => {
    gemini({ [MAIN]: () => quota429(), [LITE]: () => quota429() });
    await call(generate, TEACHER, "ai/generate-test", GENERATE_BODY);
    h.reset();
    h.rpc("teaches_subject", () => ({ data: true, error: null }));
    const r = await call(generate, TEACHER, "ai/generate-test", {
      ...GENERATE_BODY,
      mode: "regenerate",
      current: ["Вопрос 1"],
    });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, "ИИ сейчас перегружен — попробуй позже.");
    assert.equal(h.geminiCalls().length, 0);
    assert.equal(quotaTaken(), 0);
  });
});

describe("пауза после 429: Retry-After → RetryInfo → час", () => {
  const res = (headers: HeadersInit = {}) =>
    new Response(null, { status: 429, headers });
  it("Retry-After в секундах", () =>
    assert.equal(quotaPauseSec(res({ "retry-after": "120" }), null), 120));
  it("Retry-After датой", () => {
    const at = new Date(Date.now() + 300_000).toUTCString();
    const sec = quotaPauseSec(res({ "retry-after": at }), null);
    assert.ok(sec > 290 && sec <= 300, String(sec));
  });
  it("RetryInfo.retryDelay из тела Google", () =>
    assert.equal(
      quotaPauseSec(res(), {
        error: {
          details: [
            {
              "@type": "type.googleapis.com/google.rpc.RetryInfo",
              retryDelay: "41.5s",
            },
          ],
        },
      }),
      42,
    ));
  it("ничего нет — час", () =>
    assert.equal(quotaPauseSec(res(), { error: {} }), QUOTA_PAUSE_DEFAULT_SEC));
  it("Retry-After маршрута доходит до паузы модели", async () => {
    gemini({
      [MAIN]: () => quota429({ "retry-after": "90" }),
      [LITE]: answer("Ответ."),
    });
    await ask();
    const left = modelPausedFor(MAIN);
    assert.ok(left > 85 && left <= 90, String(left));
  });
});
