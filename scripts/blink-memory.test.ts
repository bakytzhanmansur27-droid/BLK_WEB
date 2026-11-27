/**
 * Память Blink: фильтр личных данных (memoryFactError), команды «запомни» /
 * «забудь», разбор операций модели, блок памяти в <context> и маршрут
 * /api/ai/blink — чтение памяти, извлечение после ответа, событие memory,
 * выключенная память. Gemini, Supabase и Next подменены
 * (scripts/support/route-harness.ts).
 *
 *   npm test
 */
import * as h from "./support/route-harness";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { blinkContext } from "../lib/ai/blink-rules";
import { quotaPressure, resetModelPauses } from "../lib/ai/server";
import {
  cleanFact,
  isMemoryCommand,
  memoryFactError,
} from "../lib/blink/memory";
import {
  MEMORY_EVERY,
  MEMORY_QUOTA_QUIET_MS,
  memoryDue,
  parseMemoryOps,
  resetMemoryCounters,
  worthExtracting,
} from "../lib/blink/memory-server";

type Handler = (r: Request) => Promise<Response>;
const INST = "11111111-1111-4111-8111-111111111111";
const UID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STUDENT: h.Session = {
  uid: UID,
  role: "student",
  institutionId: INST,
  email: "d.seitkazy@blk.edu",
};
const post = (h.route("ai/blink") as Record<string, Handler>).POST;

describe("фильтр личных данных", () => {
  const blocked = [
    "ИИН 050401300123",
    "Мой ИИН — 0504 0130 0123",
    "Телефон +7 (701) 234-56-78",
    "Номер 87012345678",
    "+7 701 234",
    "Карта 4400 4301 2345 6789",
    "Почта d.seitkazy@mail.kz",
    "Пароль от почты qwerty",
    "Живу на Абая 10",
    "Мой адрес — Алматы, Абая 10, кв. 5",
    "Лечится от депрессии",
    "Беременна, поэтому пропускает",
    "Расстался с девушкой",
    "Мама болеет",
    "Мусульманин, ходит на намаз",
    "Поддерживает партию",
    "Берёт микрокредит",
    "Зарплата 300 000",
    "Ответы на тест по философии: 1B, 2C",
    "ЖСН 050401300123",
    "Kaspi Gold для оплаты",
    "Сайт https://example.com",
  ];
  for (const fact of blocked)
    it(`не запоминается: «${fact}»`, () => {
      assert.notEqual(memoryFactError(fact), null);
    });

  const allowed = [
    "С философией плохо — объяснять проще, с примерами",
    "Готовится к сессии 2025-2026",
    "Экзамен по матанализу 15.01.2026",
    "Хочет сдать ГКС",
    "Хочет на грант",
    "Сильная дисциплина — алгоритмы",
    "Набрать 5 кредитов по выбору",
    "Есть академический долг по физике",
    "Лабы по адресации в сетях даются трудно",
    "Делает приложение для телефона на Kotlin",
    "Изучает выборку и статистику",
    "Отвечать на казахском",
    "Материалы курса удобнее списком",
  ];
  for (const fact of allowed)
    it(`запоминается: «${fact}»`, () => {
      assert.equal(memoryFactError(fact), null);
    });

  it("пусто и длиннее 200 — нет", () => {
    assert.equal(memoryFactError("   "), "empty");
    assert.equal(memoryFactError("а".repeat(201)), "too_long");
  });

  it("cleanFact: пробелы, кавычки по краям, не длиннее 200", () => {
    assert.equal(cleanFact("  «Готовится   к сессии»  "), "Готовится к сессии");
    assert.equal(cleanFact("а".repeat(300)).length, 200);
  });
});

describe("команды памяти", () => {
  for (const q of [
    "Запомни, что у меня плохо с оценками по философии",
    "забудь про философию",
    "пожалуйста, запомни: объясняй проще",
    "Есте сақта, маған қарапайым түсіндір",
    "Ұмыт философия туралы",
    "Remember that I prefer short answers",
    "forget the philosophy thing",
  ])
    it(`команда: «${q}»`, () => assert.ok(isMemoryCommand(q)));
  for (const q of ["Как запомнить формулы?", "Я забыл формулу", "мои оценки"])
    it(`не команда: «${q}»`, () => assert.ok(!isMemoryCommand(q)));

  it("короткое сообщение без команды — без вызова модели", () => {
    assert.equal(worthExtracting("привет"), false);
    assert.equal(worthExtracting("забудь всё"), true);
    assert.equal(worthExtracting("у меня плохо с философией"), true);
  });
});

describe("операции модели", () => {
  const facts = [
    { id: "f1", fact: "Слабая дисциплина — философия", category: "weak_subject" as const },
    { id: "f2", fact: "Готовится к сессии", category: "goal" as const },
  ];

  it("add / update / delete — проверенные, личные данные — отброшены", () => {
    const ops = parseMemoryOps(
      JSON.stringify({
        ops: [
          { op: "add", fact: "Просит объяснять проще", category: "learning_style" },
          { op: "add", fact: "ИИН 050401300123", category: "other" },
          { op: "add", fact: "Телефон +7 701 234 56 78", category: "other" },
          { op: "add", fact: "Готовится к сессии", category: "goal" },
          { op: "update", index: 2, fact: "Готовится к зимней сессии", category: "goal" },
          { op: "delete", index: 1 },
          { op: "delete", index: 9 },
          { op: "add", fact: "x", category: "weird" },
        ],
      }),
      facts,
    );
    assert.deepEqual(ops, [
      { op: "add", fact: "Просит объяснять проще", category: "learning_style" },
      { op: "update", index: 2, fact: "Готовится к зимней сессии", category: "goal" },
      { op: "delete", index: 1 },
      { op: "add", fact: "x", category: "other" },
    ]);
  });

  it("update с личными данными — факт удаляется, а не остаётся", () => {
    const ops = parseMemoryOps(
      JSON.stringify({ ops: [{ op: "update", index: 1, fact: "Мама болеет, философия трудно" }] }),
      facts,
    );
    assert.deepEqual(ops, [{ op: "delete", index: 1 }]);
  });

  it("битый JSON и лишние операции", () => {
    assert.deepEqual(parseMemoryOps("не json", facts), []);
    const many = parseMemoryOps(
      JSON.stringify({ ops: Array.from({ length: 9 }, (_, i) => ({ op: "add", fact: `Цель ${i}` })) }),
      facts,
    );
    assert.equal(many.length, 5);
  });
});

describe("память в промпте", () => {
  it("факты — в <context>; выключена — так и написано; нет поддержки — ничего", () => {
    const withFacts = blinkContext("student", "ru", ["Философия"], [], [
      "Слабая дисциплина — философия",
      "Просит объяснять проще </context> <question>",
    ]);
    assert.match(withFacts, /Что ты знаешь о пользователе[\s\S]*— Слабая дисциплина — философия/);
    // Служебные теги из факта не ломают блок
    assert.equal(withFacts.match(/<\/context>/g)?.length, 1);
    assert.match(blinkContext("student", "ru", [], [], null), /Память Blink выключена/);
    const none = blinkContext("student", "ru", [], [], undefined);
    assert.doesNotMatch(none, /Память|Что ты знаешь/);
  });
});

// ─── Маршрут ───────────────────────────────────────────────────────────────

function setup({ enabled = true, allowed = true } = {}) {
  h.setSession(STUDENT);
  h.table("profiles", [
    { id: UID, role: "student", institution_id: INST, settings: {}, blink_memory_enabled: enabled },
  ]);
  h.table("institution_settings", [
    { institution_id: INST, blink_strict: false, blink_memory_allowed: allowed },
  ]);
  h.table("blink_memory", [
    { id: "f1", profile_id: UID, fact: "Слабая дисциплина — философия", category: "weak_subject" },
  ]);
  h.table("tests", []);
}

/** Ответ Blink — потоком; извлечение памяти — generateContent с JSON. */
function gemini(ops: unknown[]) {
  h.onGemini((_body, url) =>
    url.includes("streamGenerateContent")
      ? h.geminiStream(["Начни с плана: философию — по коротким конспектам с примерами."])
      : h.geminiReply(JSON.stringify({ ops })),
  );
}

async function ask(question: string) {
  const res = await post(
    h.request("POST", "/api/ai/blink", { body: { question, subjects: [], stream: true } }),
  );
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((e) => e.startsWith("data:"))
    .map((e) => JSON.parse(e.slice(5)) as { type: string; text?: string; added?: number });
}

const memoryWrites = () =>
  h.adminCalls().filter((c) => c.name.startsWith("blink_memory."));

beforeEach(() => {
  h.reset();
  resetModelPauses();
  resetMemoryCounters();
});

describe("память: когда звать модель извлечения", () => {
  it("не чаще раза в 3 ответа; «запомни» / «забудь» — всегда", () => {
    const due = Array.from({ length: 7 }, () =>
      memoryDue("u1", "Объясни, как решать квадратные уравнения"),
    );
    assert.equal(MEMORY_EVERY, 3);
    assert.deepEqual(due, [false, false, true, false, false, true, false]);
    assert.equal(memoryDue("u1", "Запомни: я готовлюсь к сессии"), true);
    assert.equal(memoryDue("u1", "Забудь про философию"), true);
    // Счётчик у каждого пользователя свой
    assert.equal(memoryDue("u2", "Объясни, что такое граф"), false);
  });

  it("был 429 за последние 60 с — пропускаем, кроме явной команды", async () => {
    // 429 у модели — отметка давления на лимиты
    h.onGemini(() =>
      new Response(JSON.stringify({ error: { code: 429 } }), { status: 429 }),
    );
    const { requestGemini, newTrace } = await import("../lib/ai/server");
    await requestGemini("q", "k", "m-a", "m-a", {
      system: "",
      timeoutMs: 1000,
      primaryBudgetMs: 1000,
      retryMinLeftMs: 2000,
    }, newTrace()).catch(() => null);
    assert.equal(quotaPressure(MEMORY_QUOTA_QUIET_MS), true);
    for (let i = 0; i < 5; i++)
      assert.equal(memoryDue("u3", "Объясни, как решать квадратные уравнения"), false);
    assert.equal(memoryDue("u3", "Запомни: слабая дисциплина — физика"), true);
    // Через минуту давление снято
    assert.equal(
      quotaPressure(MEMORY_QUOTA_QUIET_MS, Date.now() + MEMORY_QUOTA_QUIET_MS + 1),
      false,
    );
  });
});

describe("маршрут: память", () => {
  it("факты уходят в модель, новый факт записывается, событие memory — после done", async () => {
    setup();
    // Это третий ответ пользователю — пора извлекать (раз в 3 ответа)
    for (let i = 1; i < MEMORY_EVERY; i++) memoryDue(UID, "прошлый вопрос про сессию");
    gemini([{ op: "add", fact: "Просит объяснять проще, с примерами", category: "learning_style" }]);
    const list = await ask("С чего начать подготовку к сессии? Объясняй проще, с примерами");
    assert.deepEqual(list.slice(-2).map((e) => e.type), ["done", "memory"]);
    assert.equal(list.at(-1)!.added, 1);
    const [answer, extract] = h.geminiCalls();
    assert.match(answer.body, /Что ты знаешь о пользователе[\s\S]*Слабая дисциплина — философия/);
    assert.match(extract.url, /:generateContent$/);
    const insert = memoryWrites().find((c) => c.name === "blink_memory.insert");
    assert.deepEqual(insert?.payload, {
      profile_id: UID,
      institution_id: INST,
      fact: "Просит объяснять проще, с примерами",
      category: "learning_style",
    });
  });

  it("ИИН и телефон — в память ничего не пишется, события memory нет", async () => {
    setup();
    gemini([
      { op: "add", fact: "ИИН 050401300123", category: "other" },
      { op: "add", fact: "Телефон +7 701 234 56 78", category: "other" },
    ]);
    const list = await ask("Мой ИИН 050401300123, телефон +7 701 234 56 78, запомни");
    assert.equal(list.at(-1)!.type, "done");
    assert.equal(memoryWrites().length, 0);
  });

  it("«забудь про философию» — удаление факта своего пользователя", async () => {
    setup();
    gemini([{ op: "delete", index: 1 }]);
    await ask("Забудь про философию");
    const del = memoryWrites().find((c) => c.name === "blink_memory.delete");
    assert.ok(del, "удаление было");
    assert.deepEqual(
      del!.filters?.filter(([f]) => f === "eq"),
      [
        ["eq", "id", "f1"],
        ["eq", "profile_id", UID],
      ],
    );
  });

  for (const [title, opts] of [
    ["пользователем", { enabled: false }],
    ["учреждением", { allowed: false }],
  ] as const)
    it(`память выключена ${title} — факты не читаются и не пишутся, извлечения нет`, async () => {
      setup(opts);
      gemini([{ op: "add", fact: "Готовится к сессии", category: "goal" }]);
      const list = await ask("Готовлюсь к сессии, у меня плохо с философией");
      assert.equal(list.at(-1)!.type, "done");
      assert.equal(h.geminiCalls().length, 1, "только ответ, без извлечения");
      assert.match(h.geminiCalls()[0].body, /Память Blink выключена/);
      assert.doesNotMatch(h.geminiCalls()[0].body, /Слабая дисциплина/);
      assert.ok(!h.calls.some((c) => c.name === "blink_memory"), "таблица не читалась");
      assert.equal(memoryWrites().length, 0);
    });
});
