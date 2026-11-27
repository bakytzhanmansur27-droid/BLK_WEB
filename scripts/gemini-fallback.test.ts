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
  DEFAULT_GEMINI_LITE_FALLBACK_MODEL as LITE31,
  DEFAULT_GEMINI_MODEL as MAIN,
  GENERATE_PRIMARY_BUDGET_MS,
  QUOTA_PAUSE_DEFAULT_SEC,
  modelPausedFor,
  quotaPauseSec,
  resetModelPauses,
} from "../lib/ai/server";
import { overloadedText } from "../lib/blink/refusals";
import { blinkModels } from "../lib/blink/server";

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

/** Цепочка Blink (blinkModels, quick): flash-lite 3.5 → flash-lite 3.1. */
const BLINK_FIRST = LITE;
const BLINK_SECOND = LITE31;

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
    // Строка вызова первой, за ней — обработанные ошибки (handledAttempts)
    .flatMap((c) => (Array.isArray(c.payload) ? c.payload : [c.payload]))
    .map((p) => p as Record<string, unknown>);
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

describe("Blink: 429 первой модели (flash-lite)", () => {
  it("основная 429 → ответ от запасной, ai_usage: fallback, http_429 = 1", async () => {
    gemini({
      [BLINK_FIRST]: () => quota429(),
      [BLINK_SECOND]: answer("Граф — вершины и рёбра."),
    });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "Граф — вершины и рёбра.");
    assert.deepEqual(calledModels(), [BLINK_FIRST, BLINK_SECOND]);
    const [row] = usage();
    assert.equal(row.status, "fallback");
    assert.equal(row.model, BLINK_SECOND);
    assert.equal(row.fallback_used, true);
    assert.equal(row.http_429, 1);
  });

  it("повторно в течение часа — основная не вызывается, сразу запасная", async () => {
    gemini({
      [BLINK_FIRST]: () => quota429(),
      [BLINK_SECOND]: answer("Ответ."),
    });
    await ask();
    h.reset();
    gemini({ [BLINK_SECOND]: answer("Снова ответ.") });
    const r = await ask("Что такое стек?");
    assert.equal(r.status, 200);
    assert.deepEqual(calledModels(), [BLINK_SECOND], "основная на паузе");
    assert.equal(usage()[0].http_429, 0);
    assert.ok(modelPausedFor(BLINK_FIRST) > QUOTA_PAUSE_DEFAULT_SEC - 60);
  });

  it("через час пауза снимается", async () => {
    gemini({
      [BLINK_FIRST]: () => quota429(),
      [BLINK_SECOND]: answer("Ответ."),
    });
    await ask();
    assert.equal(
      modelPausedFor(
        BLINK_FIRST,
        Date.now() + (QUOTA_PAUSE_DEFAULT_SEC + 1) * 1000,
      ),
      0,
    );
  });

  it("обе 429 → «перегружен» 503, лимит возвращён, ai_usage: quota_429", async () => {
    gemini({
      [BLINK_FIRST]: () => quota429(),
      [BLINK_SECOND]: () => quota429(),
    });
    const r = await ask();
    assert.equal(r.status, 503);
    assert.notEqual(r.status, 500);
    assert.equal(r.json.code, "overloaded");
    // 429 у обеих — квота ключа: понятный текст про лимит, не «перегружен»
    assert.equal(r.json.error, overloadedText("ru"));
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
    gemini({
      [BLINK_FIRST]: () => quota429(),
      [BLINK_SECOND]: () => quota429(),
    });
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
    gemini({
      [BLINK_FIRST]: () => quota429(),
      [BLINK_SECOND]: () => quota429(),
    });
    const r = await ask("Рекурсия деген не?");
    assert.equal(r.json.error, overloadedText("kk"));
  });
});

describe("Blink: 500/503 — как раньше", () => {
  it("основная 503 (и повтор) → запасная; основная без паузы", async () => {
    gemini({
      [BLINK_FIRST]: busy503,
      [BLINK_SECOND]: answer("Ответ запасной."),
    });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "Ответ запасной.");
    assert.deepEqual(
      calledModels(),
      [BLINK_FIRST, BLINK_FIRST, BLINK_SECOND],
      "один повтор основной",
    );
    assert.equal(modelPausedFor(BLINK_FIRST), 0, "503 не ставит паузу");
    assert.equal(usage()[0].status, "fallback");
  });

  it("обе 503 → «перегружен», лимит возвращён, ai_usage: overloaded", async () => {
    gemini({ [BLINK_FIRST]: busy503, [BLINK_SECOND]: busy503 });
    const r = await ask();
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "overloaded");
    assert.equal(refunds().length, 1);
    assert.equal(usage()[0].status, "overloaded");
  });

  it("основная ответила — ai_usage: ok", async () => {
    gemini({ [BLINK_FIRST]: answer("Ответ основной.") });
    await ask();
    assert.deepEqual(calledModels(), [BLINK_FIRST]);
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

/** fetch к модели «не успел» — как AbortSignal.timeout(): TimeoutError сразу. */
const timeout = () => {
  throw Object.assign(new Error("The operation was aborted due to timeout"), {
    name: "TimeoutError",
  });
};

describe("порядок моделей: Blink — flash-lite первой, тесты — 3.8-flash первой", () => {
  beforeEach(() =>
    h.rpc("teaches_subject", () => ({ data: true, error: null })),
  );

  it("blinkModels(): цепочка flash-lite 3.5 → flash-lite 3.1; deep — 3.8-flash первой", () => {
    assert.deepEqual(blinkModels(), { primary: LITE, fallbacks: [LITE31] });
    assert.deepEqual(blinkModels("deep"), {
      primary: MAIN,
      fallbacks: [LITE, LITE31],
    });
  });

  it("Blink: flash-lite ответила — 3.8-flash не вызывается, ai_usage: ok", async () => {
    gemini({ [LITE]: answer("Быстрый ответ.") });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.deepEqual(calledModels(), [LITE]);
    const [row] = usage();
    assert.equal(row.status, "ok");
    assert.equal(row.model, LITE);
    assert.equal(row.fallback_used, false);
  });

  it("Blink: flash-lite 3.5 не успела → flash-lite 3.1, ai_usage: fallback", async () => {
    gemini({ [LITE]: timeout, [LITE31]: answer("Ответ 3.1.") });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "Ответ 3.1.");
    assert.deepEqual(calledModels(), [LITE, LITE31]);
    assert.equal(usage()[0].status, "fallback");
  });

  it("генерация: первой — 3.8-flash, ai_usage: ok", async () => {
    gemini({ [MAIN]: questionsReply });
    const r = await call(generate, TEACHER, "ai/generate-test", GENERATE_BODY);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calledModels(), [MAIN]);
    assert.equal(usage()[0].model, MAIN);
  });

  it("генерация: 3.8-flash не успела → flash-lite", async () => {
    gemini({ [MAIN]: timeout, [LITE]: questionsReply });
    const r = await call(generate, TEACHER, "ai/generate-test", GENERATE_BODY);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calledModels(), [MAIN, LITE]);
    assert.equal(usage()[0].status, "fallback");
  });

  it("генерация: основную ждём 15–20 с (было 40)", () =>
    assert.ok(
      GENERATE_PRIMARY_BUDGET_MS >= 15_000 &&
        GENERATE_PRIMARY_BUDGET_MS <= 20_000,
      String(GENERATE_PRIMARY_BUDGET_MS),
    ));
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
      [BLINK_FIRST]: () => quota429({ "retry-after": "90" }),
      [BLINK_SECOND]: answer("Ответ."),
    });
    await ask();
    const left = modelPausedFor(BLINK_FIRST);
    assert.ok(left > 85 && left <= 90, String(left));
  });
});

describe("медленная основная модель — быстрый фолбэк", () => {
  it("таймаут первой → следующие запросы сразу к запасной (пауза SLOW_PAUSE_SEC)", async () => {
    const { requestGemini, resetModelPauses, modelSlowFor, SLOW_PAUSE_SEC } = await import("../lib/ai/server");
    resetModelPauses();
    const calls: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("slow-model"))
        return new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("timeout", "TimeoutError")),
          ),
        );
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    try {
      const call = { system: "s", timeoutMs: 2000, primaryBudgetMs: 100, retryMinLeftMs: 50 };
      const first = await requestGemini("q", "k", "slow-model", "fast-model", call);
      assert.equal(first.text, "ok");
      assert.ok(modelSlowFor("slow-model") > SLOW_PAUSE_SEC - 5);
      calls.length = 0;
      const started = Date.now();
      await requestGemini("q", "k", "slow-model", "fast-model", call);
      assert.ok(calls[0].includes("fast-model"), "сразу запасная");
      assert.ok(Date.now() - started < 100, "без ожидания бюджета первой");
    } finally {
      globalThis.fetch = real;
      resetModelPauses();
    }
  });
});

/** RetryInfo в теле 429: «повтори через N с». */
const retryIn = (sec: number) => () =>
  quota429({}, [
    {
      "@type": "type.googleapis.com/google.rpc.RetryInfo",
      retryDelay: `${sec}s`,
    },
  ]);

describe("Blink: короткий повтор и цепочка flash-lite 3.5 → 3.1", () => {
  it("429 с retryDelay ≤ 3 с — один повтор той же модели; ответ; ошибка — строкой журнала", async () => {
    let n = 0;
    gemini({
      [LITE]: () => (n++ === 0 ? retryIn(1)() : h.geminiReply("После повтора.")),
    });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "После повтора.");
    assert.deepEqual(calledModels(), [LITE, LITE]);
    const rows = usage();
    assert.equal(rows[0].status, "ok");
    assert.equal(rows[0].http_429, 1);
    // Обработанная ошибка: тип и модель
    assert.equal(rows.length, 2);
    assert.equal(rows[1].status, "quota_429");
    assert.equal(rows[1].model, LITE);
    assert.equal(rows[1].http_429, 0);
    assert.equal(modelPausedFor(LITE), 0, "ответила после повтора — без паузы");
  });

  it("повтор тоже 429 → flash-lite 3.1; повтор — один на запрос", async () => {
    gemini({ [LITE]: retryIn(1), [LITE31]: answer("От 3.1.") });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.equal(r.json.text, "От 3.1.");
    assert.deepEqual(calledModels(), [LITE, LITE, LITE31]);
    const rows = usage();
    assert.equal(rows[0].status, "fallback");
    assert.equal(rows[0].model, LITE31);
    assert.deepEqual(
      rows.slice(1).map((x) => [x.status, x.model]),
      [
        ["quota_429", LITE],
        ["quota_429", LITE],
      ],
    );
    assert.ok(modelPausedFor(LITE) > 0);
  });

  it("retryDelay больше 3 с — без повтора, сразу следующая модель", async () => {
    gemini({ [LITE]: retryIn(30), [LITE31]: answer("Сразу 3.1.") });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.deepEqual(calledModels(), [LITE, LITE31]);
    assert.ok(modelPausedFor(LITE) > 25);
  });

  it("503 — повтор через 1 с, затем следующая модель", async () => {
    gemini({ [LITE]: busy503, [LITE31]: answer("Ответ.") });
    const r = await ask();
    assert.equal(r.status, 200);
    assert.deepEqual(calledModels(), [LITE, LITE, LITE31]);
    assert.deepEqual(
      usage().slice(1).map((x) => x.status),
      ["overloaded", "overloaded"],
    );
  });

  it("вся цепочка не ответила — «Blink сейчас перегружен», лимит возвращён, ошибки в журнале", async () => {
    gemini({ [LITE]: () => quota429(), [LITE31]: () => quota429() });
    const r = await ask();
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "overloaded");
    assert.equal(r.json.error, "Blink сейчас перегружен, повтори через минуту.");
    assert.equal(refunds().length, 1);
    const rows = usage();
    // Строка вызова — последняя попытка; предыдущая — обработанная ошибка
    assert.equal(rows[0].status, "quota_429");
    assert.equal(rows[0].model, LITE31);
    assert.deepEqual(rows.slice(1).map((x) => [x.status, x.model]), [["quota_429", LITE]]);
  });

  it("генерация теста — прежнее правило (без короткого повтора на 429)", async () => {
    h.rpc("teaches_subject", () => ({ data: true, error: null }));
    gemini({ [MAIN]: retryIn(1), [LITE]: questionsReply });
    const r = await call(generate, TEACHER, "ai/generate-test", GENERATE_BODY);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(calledModels(), [MAIN, LITE]);
  });
});
