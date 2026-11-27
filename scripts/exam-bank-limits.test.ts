/**
 * Большие банки вопросов: нарезка ИИ-задачи на пачки, дневной лимит
 * учреждения, запись порциями, настройки учреждения и часовые лимиты
 * (константы кода = take_ai_quota в миграции 20261130130000_exam_bank_limits).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  BANK_AI_BATCH,
  BANK_AI_BATCHES_PER_HOUR,
  BANK_AI_JOBS_PER_HOUR,
  BankAiError,
  chunk,
  chunkText,
  estimateQuestions,
  validateAnswers,
} from "../lib/exams/bank-ai";
import { findAnswersJob } from "../lib/exams/bank-ai-client";
import { BANK_IMPORT_CHUNK, BankImportError, bankApi } from "../lib/exams/bank-client";
import { BANK_DEFAULTS, type BankQuestionDraft } from "../lib/exams/bank-import";
import { bankSettingsErrors } from "../lib/exams/bank-settings";

const MIGRATION = readFileSync(
  join(__dirname, "..", "supabase", "migrations", "20261130130000_exam_bank_limits.sql"),
  "utf8",
);
const EXAM = "33333333-3333-4333-8333-333333333333";

const draft = (n: number): BankQuestionDraft => ({
  text: `Вопрос ${n}?`,
  options: ["a", "b"],
  correct: 0,
  topic: "",
  explanation: "",
  answerSource: "file",
  aiConfidence: null,
});

describe("банк: лимиты", () => {
  it("часовые лимиты в коде = take_ai_quota в миграции", () => {
    assert.match(MIGRATION, new RegExp(`'exam-bank' and v_role in \\('teacher', 'admin'\\) then\\s+v_cooldown := 2; v_per_hour := ${BANK_AI_JOBS_PER_HOUR};`));
    assert.match(MIGRATION, new RegExp(`'exam-bank-batch' and v_role in \\('teacher', 'admin'\\) then\\s+v_cooldown := 1; v_per_hour := ${BANK_AI_BATCHES_PER_HOUR};`));
  });

  it("значения по умолчанию = default колонок в миграции", () => {
    assert.match(MIGRATION, new RegExp(`exam_bank_max_questions integer not null default ${BANK_DEFAULTS.maxQuestions}`));
    assert.match(MIGRATION, new RegExp(`exam_bank_max_file_mb integer not null default ${BANK_DEFAULTS.maxFileMb}`));
    assert.match(MIGRATION, new RegExp(`ai_daily_question_limit integer not null default ${BANK_DEFAULTS.aiDailyLimit}`));
  });

  it("настройки учреждения: пределы полей как check в базе", () => {
    assert.deepEqual(bankSettingsErrors(BANK_DEFAULTS), {});
    const bad = bankSettingsErrors({ maxQuestions: 50, maxFileMb: 0, aiDailyLimit: -1 });
    assert.deepEqual(Object.keys(bad).sort(), ["aiDailyLimit", "maxFileMb", "maxQuestions"]);
    assert.deepEqual(bankSettingsErrors({ ...BANK_DEFAULTS, aiDailyLimit: 0 }), {});
    assert.ok(bankSettingsErrors({ ...BANK_DEFAULTS, maxFileMb: 1.5 }).maxFileMb);
  });

  it("ответ ИИ сверяется с текстом варианта: сбился с номера — без ответа", () => {
    const qs = [
      { text: "2+2?", options: ["3", "4", "5"] },
      { text: "Столица?", options: ["Астана", "Алматы"] },
      { text: "1+1?", options: ["2", "3"] },
    ];
    const res = validateAnswers(
      {
        answers: [
          { index: 0, correct: 1, answer: "4", confidence: "high", explanation: "x" },
          // индекс не тот, текст — вариант этого вопроса: берём по тексту
          { index: 1, correct: 1, answer: "Астана", confidence: "high", explanation: "" },
          // текст — от другого вопроса: без ответа
          { index: 2, correct: 0, answer: "Алматы", confidence: "high", explanation: "" },
        ],
      },
      qs,
    );
    assert.deepEqual(res.map((r) => [r.correct, r.confidence]), [[1, "high"], [0, "high"], [null, "low"]]);
  });

  it("нарезка: 1000 вопросов → 50 пачек по 20, порядок сохранён", () => {
    const list = Array.from({ length: 1000 }, (_, i) => i);
    const parts = chunk(list, BANK_AI_BATCH);
    assert.equal(parts.length, 50);
    assert.ok(parts.every((p) => p.length === 20));
    assert.deepEqual(parts.flat(), list);
    assert.deepEqual(chunk(list.slice(0, 45), BANK_AI_BATCH).map((p) => p.length), [20, 20, 5]);
  });

  it("Умный разбор: Платонус одной строкой режется по <question>, не посреди вопроса", () => {
    const text = Array.from(
      { length: 300 },
      (_, i) => `<question1> Вопрос ${i} про что-то важное? <variantright> да ${i} <variant> нет ${i} <variant> может быть ${i}`,
    ).join(" ");
    const parts = chunkText(text);
    assert.ok(parts.length > 1);
    assert.ok(parts.every((p) => /^<question1>/.test(p) && p.length <= 4000));
    assert.equal(estimateQuestions(parts[0]), Math.min(50, (parts[0].match(/<question1>/g) ?? []).length));
    assert.equal(estimateQuestions("просто текст"), 1);
  });

  it("ИИ-задача без потолка: 400 вопросов — 20 пачек, остаток сегодня — из ответа", async () => {
    const calls: number[] = [];
    const realFetch = globalThis.fetch;
    let left = 1000;
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { questions: unknown[]; jobStart: boolean };
      calls.push(body.questions.length);
      left -= body.questions.length;
      return new Response(
        JSON.stringify({
          mode: "answers",
          answers: body.questions.map(() => ({ correct: 1, confidence: "high", explanation: "" })),
          remaining: left,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const saved: string[] = [];
      let last: number | null | undefined;
      const res = await findAnswersJob({
        examId: EXAM,
        questions: Array.from({ length: 400 }, (_, i) => ({ id: `q${i}`, text: `q${i}?`, options: ["a", "b"] })),
        onBatch: async (answers) => {
          saved.push(...answers.map((a) => a.id));
        },
        onProgress: (p) => (last = p.remaining),
      });
      assert.equal(calls.length, 20);
      assert.ok(calls.every((n) => n === 20));
      assert.equal(res.done, 400);
      assert.equal(saved.length, 400);
      assert.equal(last, 600);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("дневной лимит кончился посреди задачи — daily_limit, сделанное сохранено", async () => {
    const realFetch = globalThis.fetch;
    let n = 0;
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { questions: unknown[] };
      n++;
      if (n > 2)
        return new Response(
          JSON.stringify({ error: "Дневной лимит ИИ для вашего учреждения исчерпан (40).", code: "daily_limit", remaining: 0 }),
          { status: 429 },
        );
      return new Response(
        JSON.stringify({
          mode: "answers",
          answers: body.questions.map(() => ({ correct: 0, confidence: "high", explanation: "" })),
          remaining: 40 - n * 20,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const saved: string[] = [];
      await assert.rejects(
        findAnswersJob({
          examId: EXAM,
          questions: Array.from({ length: 100 }, (_, i) => ({ id: `q${i}`, text: `q${i}?`, options: ["a", "b"] })),
          onBatch: async (answers) => {
            saved.push(...answers.map((a) => a.id));
          },
        }),
        (e: unknown) => e instanceof BankAiError && e.code === "daily_limit" && /исчерпан \(40\)/.test(e.message),
      );
      assert.equal(saved.length, 40);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("запись порциями по 500: первая с заменой, обрыв — сколько уже записано", async () => {
    const real = bankApi.import;
    const parts: { n: number; replace: boolean }[] = [];
    let fail = -1;
    bankApi.import = (async (_exam: string, drafts: BankQuestionDraft[], replace = false) => {
      if (parts.length === fail) throw new Error("network");
      parts.push({ n: drafts.length, replace });
      return { added: drafts.length, status: "draft" as const };
    }) as typeof bankApi.import;
    try {
      const drafts = Array.from({ length: 1234 }, (_, i) => draft(i));
      const progress: number[] = [];
      const res = await bankApi.importChunked(EXAM, drafts, {
        replace: true,
        onProgress: (done) => progress.push(done),
      });
      assert.equal(BANK_IMPORT_CHUNK, 500);
      assert.deepEqual(parts, [
        { n: 500, replace: true },
        { n: 500, replace: false },
        { n: 234, replace: false },
      ]);
      assert.deepEqual(progress, [0, 500, 1000, 1234]);
      assert.equal(res.added, 1234);

      parts.length = 0;
      fail = 1;
      await assert.rejects(
        bankApi.importChunked(EXAM, drafts),
        (e: unknown) => e instanceof BankImportError && e.done === 500,
      );
      // Продолжение — с оставшихся
      fail = -1;
      const rest = await bankApi.importChunked(EXAM, drafts.slice(500));
      assert.equal(rest.added, 734);
    } finally {
      bankApi.import = real;
    }
  });
});
