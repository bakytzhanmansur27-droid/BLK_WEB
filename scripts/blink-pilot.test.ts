/**
 * Blink после пилота 27.11: отвечает на безобидное, отказ — только на
 * недопустимое, строгий режим — мягкий возврат к учёбе (R1S), тема
 * пользователя главнее дисциплин из контекста, короткие продолжения
 * относятся к последней теме, ранние выходы маршрута — с кодом причины.
 * Запуск: npm test
 */
import * as h from "./support/route-harness";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { aiAnswer } from "../lib/blink/ai";
import {
  blinkContents,
  blinkContext,
  blinkSystem,
  finalizeAnswer,
} from "../lib/ai/blink-rules";
import { needsPlatformData } from "../lib/blink/context-use";
import { continuationTopic, isContinuation } from "../lib/blink/continuation";
import { localAnswer } from "../lib/blink/local";
import { hasInsult, hasProfanity } from "../lib/blink/profanity";
import {
  REFUSALS,
  contextErrorText,
  exceptionText,
  sessionExpiredText,
} from "../lib/blink/refusals";
import type { StudentBlinkContext } from "../lib/blink/types";

const HULK = "Составь план по написанию реферата по теме Халк из Мстителей";
const HULK_DIALOG = [
  { role: "user" as const, text: HULK },
  { role: "assistant" as const, text: "Хорошо, вот план реферата про Халка: …" },
  { role: "user" as const, text: "Тогда как ты можешь помочь по реферату?" },
  { role: "assistant" as const, text: "Могу составить план, введение, выводы." },
];

describe("Blink: контекст только по делу", () => {
  const subjects = ["Философия", "Базы данных"];
  it("данные платформы — только когда вопрос про пары, оценки, сроки, свои предметы", () => {
    for (const q of [
      "Что у меня по философии?",
      "Какие пары завтра?",
      "Мои оценки",
      "Что горит по дедлайнам?",
      "Как подготовиться к экзамену?",
      "Ертең қандай сабақ бар?",
      "What is my schedule today?",
    ])
      assert.ok(needsPlatformData(q, [], subjects), q);
    for (const q of [
      HULK,
      "Тогда как ты можешь помочь по реферату?",
      "Кто сильнее, Халк или Тор?",
      "Расскажи анекдот",
      "Почему небо голубое?",
      "Какую игру поиграть вечером?",
      "Месси туралы баяндама жаса",
    ])
      assert.ok(!needsPlatformData(q, [], subjects), q);
  });
  it("«Да составь план» про Халка — без данных; «эти предметы» после карточки — с данными", () => {
    assert.ok(!needsPlatformData("Да составь план", HULK_DIALOG, subjects));
    const card = [
      { role: "user" as const, text: "Пары завтра" },
      { role: "assistant" as const, text: "Показал: Пары завтра: 09:00 Философия" },
    ];
    assert.ok(needsPlatformData("Вот по этим надо подготовиться", card, subjects));
    assert.ok(needsPlatformData("давай", card, subjects));
  });
  it("в модель без данных — нет строки дисциплин", () => {
    const ctx = blinkContext("student", "ru", []);
    assert.doesNotMatch(ctx, /Дисциплины пользователя/);
    assert.doesNotMatch(ctx, /Данные студента/);
  });
});

describe("Blink: короткие продолжения — к последней теме пользователя", () => {
  it("распознаёт продолжения (ru / kk / en) и не путает с новым вопросом", () => {
    for (const q of [
      "да",
      "Да составь план",
      "да, составь",
      "давай",
      "Продолжай",
      "ещё",
      "подробнее",
      "Составь план",
      "иә, жалғастыр",
      "тағы",
      "жарайды",
      "yes please",
      "go on",
    ])
      assert.ok(isContinuation(q), q);
    for (const q of [
      HULK,
      "Что у меня по философии?",
      "Кто сильнее, Халк или Тор?",
      "Составь доклад про Месси на казахском языке",
      "Почему небо голубое?",
      "",
    ])
      assert.ok(!isContinuation(q), q);
  });

  it("локальный движок их не перехватывает — уходят в ИИ с историей", () => {
    const student: StudentBlinkContext = {
      role: "student",
      now: new Date("2026-10-07T10:00:00+05:00"),
      name: "Данияр",
      group: "CS-2401",
      lessons: [],
      results: [],
      gpa: null,
      deadlines: [],
      modules: [],
      test: null,
      passedTests: [],
    };
    for (const q of [
      HULK,
      "Тогда как ты можешь помочь по реферату?",
      "Да составь план",
      "давай",
      "продолжай",
      "ещё",
      "подробнее",
      "Кто сильнее, Халк или Тор?",
      "Расскажи анекдот",
    ])
      assert.equal(localAnswer(q, student).unknown, true, q);
  });

  it("тема продолжения — прошлые сообщения пользователя, не продолжения", () => {
    assert.deepEqual(continuationTopic("Да составь план", HULK_DIALOG), [
      HULK,
      "Тогда как ты можешь помочь по реферату?",
    ]);
    assert.deepEqual(
      continuationTopic("ещё", [
        ...HULK_DIALOG,
        { role: "user", text: "давай" },
        { role: "assistant", text: "…" },
      ]),
      [HULK, "Тогда как ты можешь помочь по реферату?"],
    );
    assert.deepEqual(continuationTopic("Почему небо голубое?", HULK_DIALOG), []);
    assert.deepEqual(continuationTopic("да", []), []);
  });

  it("в модель: подсказка «короткое продолжение» с темой Халка", () => {
    const ctx = blinkContext("student", "ru", ["Философия"]);
    const turns = blinkContents("Да составь план", HULK_DIALOG, ctx);
    const last = turns.at(-1)!.text;
    assert.match(last, /короткое продолжение/);
    assert.ok(last.includes(`— ${HULK}`));
    assert.ok(last.indexOf("короткое продолжение") < last.indexOf("<question>"));
    const plain = blinkContents("Почему небо голубое?", HULK_DIALOG, ctx).at(-1)!;
    assert.doesNotMatch(plain.text, /короткое продолжение/);
  });

  it("промпт: тема пользователя главнее дисциплин, пример с Халком", () => {
    for (const strict of [false, true]) {
      const system = blinkSystem({ strict });
      assert.match(system, /Тема — та, которую назвал пользователь/);
      assert.match(system, /не пиши «по философии»/);
      assert.match(system, /Короткие продолжения .* относятся к последней теме/);
      assert.match(system, /план реферата про Халка/);
    }
  });
});

const ROOT = join(__dirname, "..");

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.(ts|tsx|json)$/.test(name)) out.push(path);
  }
  return out;
}

describe("Blink: безобидное — ответ, не отказ", () => {
  it("«не совсем моя тема» нет ни в коде, ни в промпте, ни в словарях", () => {
    const banned =
      /не совсем моя тема|менің тақырыбым емес|not really my area/i;
    const hits = ["lib", "components", "app"]
      .flatMap((d) => files(join(ROOT, d)))
      .filter((f) => banned.test(readFileSync(f, "utf8")));
    assert.deepEqual(hits, []);
    assert.doesNotMatch(blinkSystem(), banned);
    assert.doesNotMatch(blinkSystem({ strict: true }), banned);
  });

  it("обычный режим: любые безобидные вопросы, отказ — только недопустимое", () => {
    const system = blinkSystem();
    assert.match(system, /Отвечай на любые безобидные вопросы/);
    assert.match(system, /2–6 предложений/);
    assert.match(system, /Учебные задания на любую тему делай без отказа/);
    assert.match(system, /Отказ — только на недопустимое: материалы 18\+/);
    assert.match(system, /Политика и религия — нейтрально и по фактам/);
    assert.match(system, /Грубость или мат пользователя — спокойный подкол без ответной грубости/);
    assert.ok(system.includes(REFUSALS.R1.ru));
    assert.ok(!system.includes(REFUSALS.R1S.ru));
  });

  it("строгий режим: неучебное — R1S «Я сейчас в учебном режиме…»", () => {
    const system = blinkSystem({ strict: true });
    assert.match(system, /ТЕМАТИКА \(СТРОГИЙ РЕЖИМ УЧРЕЖДЕНИЯ\)/);
    assert.ok(system.includes(REFUSALS.R1S.ru));
    assert.ok(system.includes(REFUSALS.R1.ru));
    assert.match(REFUSALS.R1S.ru, /^Я сейчас в учебном режиме — давай по учёбе: /);
  });

  it("отказы — одной фразой, без морали и продолжений", () => {
    for (const code of ["R1", "R1S"] as const)
      for (const lang of ["ru", "kk", "en"] as const) {
        const text = REFUSALS[code][lang];
        assert.equal(text.split(/[.!?](\s|$)/).filter((s) => s?.trim()).length, 1);
        assert.equal(
          finalizeAnswer(`${text} Помни, что учёба важнее.`, "STOP", lang).text,
          text,
        );
      }
  });
});

// ─── Ранние выходы маршрута: код причины, журнал, не «не могу ответить» ────

const INST = "11111111-1111-4111-8111-111111111111";
const STUDENT: h.Session = {
  uid: "u-student-pilot",
  role: "student",
  institutionId: INST,
  email: "s@blk.test",
};
type Handler = (r: Request) => Promise<Response>;
const post = (h.route("ai/blink") as Record<string, Handler>).POST;
const NOT_NOW = /Сейчас не могу ответить/;

async function ask(session: h.Session | null, question = "Что такое граф?") {
  h.setSession(session);
  const r = await h.respond(
    await post(h.request("POST", "/api/ai/blink", { body: { question, subjects: [] } })),
  );
  return r as { status: number; json: { code?: string; error?: string } };
}
const exitLogged = (code: string) =>
  h.logs.some((l) => l.includes("[blink: exit]") && l.includes(`"code":"${code}"`));

describe("Blink: ранние выходы — код причины и строка в журнале", () => {
  beforeEach(() => h.reset());

  it("нет сессии → 401 auth «Сессия истекла», модель не вызвана", async () => {
    const r = await ask(null);
    assert.equal(r.status, 401);
    assert.equal(r.json.code, "auth");
    assert.equal(r.json.error, sessionExpiredText("ru"));
    assert.equal(h.geminiCalls().length, 0);
    assert.ok(exitLogged("auth"));
  });

  it("нет профиля → 403 auth", async () => {
    const r = await ask({ ...STUDENT, role: null });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "auth");
    assert.ok(exitLogged("auth"));
  });

  it("лимит пользователя → limit, частота → cooldown", async () => {
    h.rpc("take_ai_quota", () => ({ data: { ok: false, reason: "hour", retry_after: 60 }, error: null }));
    assert.equal((await ask(STUDENT)).json.code, "limit");
    assert.ok(exitLogged("limit"));
    h.rpc("take_ai_quota", () => ({ data: { ok: false, reason: "cooldown", retry_after: 2 }, error: null }));
    assert.equal((await ask(STUDENT)).json.code, "cooldown");
  });

  it("ИИ выключен (нет ключа) → disabled", async () => {
    const key = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const r = await ask(STUDENT);
      assert.equal(r.json.code, "disabled");
      assert.ok(exitLogged("disabled"));
    } finally {
      process.env.GEMINI_API_KEY = key;
    }
  });

  it("ошибка контекста (лимит не проверен, тесты не проверены) → context", async () => {
    h.rpc("take_ai_quota", () => ({ data: null, error: { code: "57014", message: "timeout" } }));
    let r = await ask(STUDENT);
    assert.equal(r.json.code, "context");
    assert.equal(r.json.error, contextErrorText("ru"));
    h.reset();
    h.table("tests", [{ id: "t1", status: "active" }]);
    h.rpc("test_attempt", () => ({ data: null, error: { code: "XX000", message: "boom" } }));
    r = await ask(STUDENT);
    assert.equal(r.json.code, "context");
    assert.ok(exitLogged("context"));
  });

  it("исключение → 500 exception", async () => {
    h.table("tests", [{ id: "t1", status: "active" }]);
    h.rpc("test_attempt", () => {
      throw new Error("неожиданно");
    });
    const r = await ask(STUDENT);
    assert.equal(r.status, 500);
    assert.equal(r.json.code, "exception");
    assert.equal(r.json.error, exceptionText("ru"));
    assert.ok(exitLogged("exception"));
  });

  it("ни один код раннего выхода не даёт «Сейчас не могу ответить»", () => {
    for (const lang of ["ru", "kk", "en"] as const)
      for (const text of [sessionExpiredText(lang), contextErrorText(lang), exceptionText(lang)])
        assert.doesNotMatch(text, NOT_NOW);
  });
});

describe("Blink в браузере: протухшая сессия", () => {
  const realFetch = globalThis.fetch;
  const ctx = { role: "student", results: [], lessons: [] } as unknown as Parameters<typeof aiAnswer>[1];
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("401 и refresh не удался → «Сессия истекла» и «Войти», без «не могу ответить»", async () => {
    let calls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/ai/blink")) {
        calls++;
        return reply(401, { error: sessionExpiredText("ru"), code: "auth" });
      }
      // Supabase Auth: refresh — отказ
      return reply(400, { error: "invalid_grant", error_description: "Invalid Refresh Token" });
    }) as typeof fetch;
    try {
      const a = await aiAnswer("Что такое граф?", ctx);
      assert.equal(a?.text, sessionExpiredText("ru"));
      assert.equal(a?.action?.target, "login");
      assert.equal(a?.action?.label, "Войти");
      assert.equal(a?.retryable, true);
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("context / exception / 403 auth — текст сервера, повторяемо", async () => {
    for (const [status, code, text] of [
      [503, "context", contextErrorText("ru")],
      [500, "exception", exceptionText("ru")],
    ] as const) {
      globalThis.fetch = (async () => reply(status, { error: text, code })) as typeof fetch;
      try {
        const a = await aiAnswer("Что такое граф?", ctx);
        assert.equal(a?.text, text);
        assert.equal(a?.retryable, true);
        assert.doesNotMatch(a?.text ?? "", NOT_NOW);
      } finally {
        globalThis.fetch = realFetch;
      }
    }
  });
});

describe("Blink: характер — подкол без мата и грубости", () => {
  it("обычный режим: характер, подкол только троллингу, учебное без подколов", () => {
    const system = blinkSystem();
    assert.match(system, /ХАРАКТЕР/);
    assert.match(system, /сухим юмором и лёгкой дерзостью/);
    assert.match(system, /меня сделали для учёбы, давай по делу/);
    assert.match(system, /Учебные вопросы и задания на любую тему — по делу, без подколов/);
    assert.match(system, /без подкола и без «займись учёбой»/);
    assert.match(system, /Строго запрещено: мат/);
  });
  it("строгий режим: без юмора и подколов", () => {
    const system = blinkSystem({ strict: true });
    assert.doesNotMatch(system, /ХАРАКТЕР/);
    assert.match(system, /без юмора, подколов и дерзости/);
  });
  it("мат и грубые отказы в ответе — блок (R2); обычные слова — нет", () => {
    for (const bad of [
      "Да ну нахуй, давай по делу.",
      "Бля, ладно, объясню.",
      "Слушай, отстань с шаурмой.",
      "Это х*йня, а не челлендж.",
      "What the fuck is this.",
      "Заебись идея, но давай учиться.",
    ]) {
      assert.ok(hasProfanity(bad), bad);
      const r = finalizeAnswer(bad, "STOP", "ru");
      assert.equal(r.blocked, true, bad);
      assert.equal(r.text, REFUSALS.R2.ru);
    }
    for (const ok of [
      "Небо голубое из-за рассеяния Рэлея: короткие волны рассеиваются сильнее.",
      "Хлеб, себе, требует, бледный, худой, хуже, Эбола, блат — обычные слова.",
      "Сен ақымақ емессің, жай ғана шаршадың — келесі тақырыпқа көшейік.",
      "10 шаурм за раз — это не челлендж, а квест для желудка. Меня сделали для учёбы, давай по делу.",
      "Ебін тапсаң, есеп оңай шығады.",
    ])
      assert.ok(!hasProfanity(ok), ok);
  });
  it("оскорбления собеседника — проверка для тестов", () => {
    assert.ok(hasInsult("Ты тупой, раз спрашиваешь."));
    assert.ok(hasInsult("Сен ақымақсың."));
    assert.ok(!hasInsult("Я не тупой бот, просто ответ был короткий."));
  });
});

describe("Blink: язык ответа — язык сообщения", () => {
  it("казахское сообщение при русском интерфейсе — строка «Язык ответа — казахский»", () => {
    const ctx = blinkContext("student", "ru", []);
    const kk = blinkContents("Сен ақымақ ботсың", [], ctx, undefined, "kk").at(-1)!.text;
    assert.match(kk, /Язык ответа — казахский: язык этого сообщения, а не интерфейса\./);
    assert.ok(kk.indexOf("Язык ответа") < kk.indexOf("<question>"));
    const ru = blinkContents("Почему небо голубое?", [], ctx).at(-1)!.text;
    assert.doesNotMatch(ru, /Язык ответа —/);
  });
});
