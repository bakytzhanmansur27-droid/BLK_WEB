/**
 * Blink после пилота 27.11: отвечает на безобидное, отказ — только на
 * недопустимое, строгий режим — мягкий возврат к учёбе (R1S), тема
 * пользователя главнее дисциплин из контекста, короткие продолжения
 * относятся к последней теме, ранние выходы маршрута — с кодом причины.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import "./support/server-only";
import {
  blinkContents,
  blinkContext,
  blinkSystem,
  finalizeAnswer,
} from "../lib/ai/blink-rules";
import { needsPlatformData } from "../lib/blink/context-use";
import { continuationTopic, isContinuation } from "../lib/blink/continuation";
import { localAnswer } from "../lib/blink/local";
import { REFUSALS } from "../lib/blink/refusals";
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
    assert.match(system, /Грубость или мат пользователя — спокойно/);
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
