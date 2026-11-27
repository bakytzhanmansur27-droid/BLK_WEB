/**
 * Живой прогон ИИ материалов экзамена на настоящем Gemini (модели Blink
 * quick с fallback): 10 вопросов без ключей («Найти ответы»), «кривой» файл
 * («Умный разбор»), заведомо неоднозначный вопрос (должен получить low без
 * ответа). Проверки: ответ — валидный JSON по схеме (иначе validate* бросает),
 * число вопросов совпадает, ответов вне вариантов нет. Расход: запросов к
 * модели на 100 вопросов. Отчёт — docs/exam-bank-live.md.
 *
 * Ключ — GEMINI_EVAL_API_KEY, иначе GEMINI_API_KEY (окружение или
 * .env.local — читает процесс, значения не печатаются).
 *
 *   npx tsx scripts/exam-bank-live.ts
 *   npx tsx scripts/exam-bank-live.ts --platonus60   — 60 вопросов Платонуса
 *     без ключей пачками по 20 (как клиент): ответов вне вариантов нет,
 *     расход запросов; отчёт — docs/exam-bank-live-platonus.md
 */
import "./support/server-only";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const ENV_FILE = join(ROOT, ".env.local");
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

type Row = { name: string; ok: boolean; detail: string; ms: number; calls: number };

async function main() {
  const { newTrace } = await import("../lib/ai/server");
  const { answersWithGemini, parseWithGemini } = await import("../lib/exams/bank-ai-server");
  const { BANK_AI_BATCH, chunk } = await import("../lib/exams/bank-ai");
  const key = process.env.GEMINI_EVAL_API_KEY || process.env.GEMINI_API_KEY;
  if (!key) {
    console.error("Нет GEMINI_API_KEY — прогон невозможен");
    process.exit(1);
  }
  const rows: Row[] = [];
  if (process.argv.includes("--platonus60")) return platonus60(key, rows);
  const run = async (name: string, fn: () => Promise<{ ok: boolean; detail: string; calls: number }>) => {
    const t = Date.now();
    try {
      const r = await fn();
      rows.push({ name, ...r, ms: Date.now() - t });
    } catch (e) {
      rows.push({ name, ok: false, detail: `ошибка: ${(e as Error).message}`, ms: Date.now() - t, calls: 1 });
    }
    console.log(rows.at(-1));
  };

  const ten = [
    { text: "Столица Казахстана?", options: ["Алматы", "Астана", "Шымкент", "Караганда"] },
    { text: "Сколько бит в байте?", options: ["4", "8", "16", "32"] },
    { text: "Кто автор «Критики чистого разума»?", options: ["Гегель", "Кант", "Декарт", "Юм"] },
    { text: "Химический символ золота:", options: ["Ag", "Au", "Fe", "Cu"] },
    { text: "Вывод от общего к частному:", options: ["Индукция", "Дедукция", "Аналогия", "Абдукция"] },
    { text: "Сложность бинарного поиска:", options: ["O(n)", "O(log n)", "O(1)", "O(n²)"] },
    { text: "Қазақстанның астанасы қай қала?", options: ["Алматы", "Астана", "Түркістан"] },
    { text: "Протокол защищённого веба:", options: ["HTTP", "HTTPS", "FTP", "SMTP"] },
    { text: "What is 7 × 8?", options: ["54", "56", "64"] },
    { text: "Самая длинная река Казахстана:", options: ["Иртыш", "Урал", "Сырдарья", "Или"] },
  ];
  await run("10 вопросов без ключей", async () => {
    const trace = newTrace();
    const answers = await answersWithGemini(ten, key, trace);
    const outside = answers.filter((a, i) => a.correct !== null && (a.correct < 0 || a.correct >= ten[i].options.length));
    const answered = answers.filter((a) => a.correct !== null).length;
    const expected = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0];
    const right = answers.filter((a, i) => a.correct === expected[i]).length;
    return {
      ok: answers.length === ten.length && !outside.length && answered >= 8 && right === answered,
      detail: `ответов ${answers.length}/10, с ответом ${answered}, верных ${right}, вне вариантов ${outside.length}, уверенность: ${answers.map((a) => a.confidence[0]).join("")}, модель ${trace.model}`,
      calls: 1 + trace.attempts.length,
    };
  });

  await run("неоднозначный вопрос", async () => {
    const trace = newTrace();
    const q = [{ text: "Какой цвет самый красивый?", options: ["Синий", "Красный", "Зелёный"] }];
    const [a] = await answersWithGemini(q, key, trace);
    return {
      ok: a.correct === null && a.confidence === "low",
      detail: `correct=${a.correct}, confidence=${a.confidence}`,
      calls: 1 + trace.attempts.length,
    };
  });

  const crooked = `Колонтитул: Кафедра философии — стр. 1
ТЕСТ ПО ФИЛОСОФИИ (вариант 2)    Инструкция: выберите один ответ.
1)Что изучает онтология ?  а) познание  б) бытие  в) ценности  г) язык
Ответ: б
№2. Кто сказал «Мыслю, следовательно, существую»?
A. Декарт   B. Кант   C. Юм   D. Локк
3. Дедукция — это вывод:
   - от общего к частному (+)
   - от частного к общему
   - по аналогии
Вопрос 4: Этика изучает
1. мораль 2. природу 3. число
стр. 2
5. Неполный вопрос без вариантов`;
  await run("«кривой» файл — Умный разбор", async () => {
    const trace = newTrace();
    const qs = await parseWithGemini(crooked, key, trace);
    const outside = qs.filter((q) => q.correct !== null && (q.correct < 0 || q.correct >= q.options.length));
    return {
      ok: qs.length === 4 && !outside.length,
      detail: `вопросов ${qs.length} (ожидается 4), с ответом из текста ${qs.filter((q) => q.correct !== null).length} (ожидается 3), вне вариантов ${outside.length}`,
      calls: 1 + trace.attempts.length,
    };
  });

  // Расход на 100 вопросов: пачки по 20 → 5 запросов (плюс повторы при битом JSON / 429)
  const hundred = Array.from({ length: 100 }, (_, i) => ten[i % 10]);
  await run("100 вопросов — расход", async () => {
    let calls = 0;
    let n = 0;
    for (const batch of chunk(hundred, BANK_AI_BATCH)) {
      const trace = newTrace();
      const answers = await answersWithGemini(batch, key, trace);
      n += answers.length;
      calls += 1 + trace.attempts.length;
    }
    return { ok: n === 100, detail: `ответов ${n}/100, запросов к модели ${calls} (пачек ${Math.ceil(100 / BANK_AI_BATCH)})`, calls };
  });

  const md = [
    "# Живой прогон ИИ материалов экзамена",
    "",
    `Дата: ${new Date().toISOString().slice(0, 10)}. Модели — Blink quick (flash-lite 3.5 → 3.1). Скрипт — \`scripts/exam-bank-live.ts\`.`,
    "",
    "| Сценарий | Итог | Детали | мс | запросов |",
    "|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.name} | ${r.ok ? "PASS" : "FAIL"} | ${r.detail.replace(/\|/g, "/")} | ${r.ms} | ${r.calls} |`),
    "",
  ].join("\n");
  writeFileSync(join(ROOT, "docs", "exam-bank-live.md"), md);
  console.log(md);
}

/** 60 синтетических вопросов Платонуса без <variantright>: арифметика + факты. */
async function platonus60(key: string, rows: Row[]) {
  const { newTrace } = await import("../lib/ai/server");
  const { answersWithGemini } = await import("../lib/exams/bank-ai-server");
  const { BANK_AI_BATCH, chunk } = await import("../lib/exams/bank-ai");
  const { parsePlatonus } = await import("../lib/exams/bank-platonus");
  const facts: [string, string[], number][] = [
    ["Столица Казахстана?", ["Алматы", "Астана", "Шымкент", "Караганда"], 1],
    ["Сколько бит в байте?", ["4", "8", "16", "32"], 1],
    ["Химический символ золота:", ["Ag", "Au", "Fe", "Cu"], 1],
    ["Вывод от общего к частному:", ["Индукция", "Дедукция", "Аналогия", "Абдукция"], 1],
    ["Сложность бинарного поиска:", ["O(n)", "O(log n)", "O(1)", "O(n²)"], 1],
    ["Протокол защищённого веба:", ["HTTP", "HTTPS", "FTP", "SMTP"], 1],
    ["Қазақстанның астанасы қай қала?", ["Алматы", "Астана", "Түркістан"], 1],
    ["What is 7 × 8?", ["54", "56", "64"], 1],
    ["Основные принципы ООП:", ["Инкапсуляция, наследование, полиморфизм", "Индукция, дедукция, аналогия", "Полиграфия, наследование", "Компиляция, интерпретация"], 0],
    ["Язык разметки веб-страниц:", ["Python", "HTML", "SQL", "C++"], 1],
  ];
  const items: { text: string; options: string[]; correct: number }[] = [];
  for (let i = 0; i < 50; i++) {
    const a = 11 + i * 3;
    const b = 7 + ((i * 5) % 23);
    const right = a + b;
    const opts = [right - 2, right, right + 1, right + 10];
    const shift = i % 4;
    const options = opts.map((_, k) => String(opts[(k + shift) % 4]));
    items.push({ text: `Сколько будет ${a} + ${b}?`, options, correct: options.indexOf(String(right)) });
  }
  for (const [text, options, correct] of facts) items.push({ text, options, correct });
  const source = items.map((q, i) => `<question${(i % 3) + 1}> ${q.text} ${q.options.map((o) => `<variant> ${o}`).join(" ")}`).join(" ");
  const parsed = parsePlatonus(source).map((p) => p.question);
  let calls = 0;
  let outside = 0;
  let answered = 0;
  let right = 0;
  let low = 0;
  const wrong: string[] = [];
  const t = Date.now();
  for (const [b, batch] of chunk(parsed, BANK_AI_BATCH).entries()) {
    const trace = newTrace();
    const answers = await answersWithGemini(batch.map((q) => ({ text: q.text, options: q.options })), key, trace);
    calls += 1 + trace.attempts.length;
    answers.forEach((a, k) => {
      const q = batch[k];
      if (a.correct !== null && (a.correct < 0 || a.correct >= q.options.length)) outside++;
      if (a.correct === null) low++;
      else {
        answered++;
        const want = items[b * BANK_AI_BATCH + k].correct;
        if (a.correct === want) right++;
        else wrong.push(`«${q.text}» → ${q.options[a.correct]} (${a.confidence}), верно ${q.options[want]}`);
      }
    });
  }
  rows.push({
    name: "Платонус: 60 вопросов без ключей пачками по 20",
    ok: parsed.length === 60 && outside === 0,
    detail: `разобрано ${parsed.length}/60, с ответом ${answered}, верных ${right}, без ответа (low) ${low}, вне вариантов ${outside}, пачек ${Math.ceil(60 / BANK_AI_BATCH)}`,
    ms: Date.now() - t,
    calls,
  });
  const md = [
    "# Живой прогон ИИ: Платонус без ключей",
    "",
    `Дата: ${new Date().toISOString().slice(0, 10)}. Модели — Blink quick (flash-lite 3.5 → 3.1). Скрипт — \`npx tsx scripts/exam-bank-live.ts --platonus60\`. Вопросы — синтетические (50 арифметических + 10 фактов), формат Платонуса без \`<variantright>\`.`,
    "",
    "| Сценарий | Итог | Детали | мс | запросов к модели |",
    "|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.name} | ${r.ok ? "PASS" : "FAIL"} | ${r.detail.replace(/\|/g, "/")} | ${r.ms} | ${r.calls} |`),
    "",
    ...(wrong.length ? ["Неверные ответы ИИ (остаются неподтверждёнными до проверки человеком):", "", ...wrong.map((w) => `- ${w}`), ""] : []),
    "Запросов к модели = пачки + повторы (битый JSON, 429/503). В дневной лимит учреждения такой прогон списал бы 60 вопросов.",
    "",
  ].join("\n");
  writeFileSync(join(ROOT, "docs", "exam-bank-live-platonus.md"), md);
  console.log(md);
}

void main();
