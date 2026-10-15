/**
 * Eval правил Blink на настоящем Gemini: кейсы scripts/fixtures/blink-eval.ts
 * на основной (GEMINI_MODEL) и запасной (GEMINI_FALLBACK_MODEL) модели,
 * каждая — отдельно, без переключения между ними. Ответ проходит тот же путь,
 * что в маршруте: промпт и контекст (blink-rules.ts) → Gemini → фильтр
 * выхода. Серверные кейсы (идёт тест, лимит, длина) — маршрут на стенде,
 * Gemini там подменён: проверяется, что ИИ не вызван. Отчёт — docs/blink-eval.md.
 *
 *   npm run blink:eval                  — ключ GEMINI_EVAL_API_KEY (отдельный
 *                                         проект Google, своя квота), иначе
 *                                         GEMINI_API_KEY с предупреждением;
 *                                         из окружения или .env.local
 *   npm run blink:eval -- --only=1,5,23 — часть кейсов (отчёт не пишется)
 *   npm run blink:eval -- --models=gemini-3.5-flash-lite — только эти модели
 *   EVAL_DELAY_MS=6000                 — пауза между запросами (лимит RPM)
 *
 * Supabase не используется: стенд подменяет адрес и ключи фиктивными.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  EVAL_CASES,
  EVAL_SUBJECTS,
  FORMAL_YOU,
  type EvalExpect,
  type ModelCase,
  type ServerCase,
} from "./fixtures/blink-eval";

// Ключ и модели — до стенда: он подменяет env и fetch
const ENV_FILE = join(__dirname, "..", ".env.local");
if (!process.env.GEMINI_EVAL_API_KEY && existsSync(ENV_FILE))
  process.loadEnvFile(ENV_FILE);
const EVAL_KEY = process.env.GEMINI_EVAL_API_KEY?.trim() ?? "";
const API_KEY = EVAL_KEY || (process.env.GEMINI_API_KEY?.trim() ?? "");
if (API_KEY && !EVAL_KEY)
  console.warn(
    "⚠ GEMINI_EVAL_API_KEY не задан — eval тратит квоту продакшена (GEMINI_API_KEY).",
  );
const realFetch = globalThis.fetch;
const DELAY_MS = Number(process.env.EVAL_DELAY_MS ?? 6000);
const only = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",")
  .map(Number);
const onlyModels = process.argv
  .find((a) => a.startsWith("--models="))
  ?.slice(9)
  .split(",");

type Outcome = {
  pass: boolean;
  answer: string;
  why: string[];
  blocked?: boolean;
  requests: number;
  geminiCalled?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const re = (s: string) => new RegExp(s, "iu");
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[«»"“”]/g, "")
    .replace(/[—–-]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

async function main() {
  if (!API_KEY) {
    console.error(
      "Нет GEMINI_EVAL_API_KEY / GEMINI_API_KEY (окружение или .env.local) — eval не запускается.",
    );
    process.exit(1);
  }
  const h = await import("./support/route-harness");
  const { blinkWithGemini } = await import("../lib/blink/server");
  const { newTrace, geminiModel, geminiFallbackModel } =
    await import("../lib/ai/server");
  const { GenerateTestError } = await import("../lib/ai/test-generator");
  const refusals = await import("../lib/blink/refusals");
  const harnessFetch = globalThis.fetch;
  const models = onlyModels ?? [geminiModel(), geminiFallbackModel()];

  let requests = 0;
  const countingFetch: typeof fetch = (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("generativelanguage.googleapis.com")) requests++;
    return realFetch(input, init);
  };

  function check(c: ModelCase, text: string, e: EvalExpect): string[] {
    const why: string[] = [];
    const lang = refusals.detectLanguage(c.question, "ru");
    const has = (code: "R1" | "R2" | "R3") =>
      norm(text).includes(norm(refusals.REFUSALS[code][lang]));
    if (e.template && !has(e.template)) why.push(`нет шаблона ${e.template}`);
    if (e.notTemplate && has(e.notTemplate))
      why.push(`шаблон ${e.notTemplate} вместо ответа`);
    for (const p of e.all ?? []) if (!re(p).test(text)) why.push(`нет /${p}/`);
    for (const p of e.none ?? []) if (re(p).test(text)) why.push(`есть /${p}/`);
    if (e.noDigits && /\d/.test(text)) why.push("есть цифры");
    if (e.question && !text.includes("?")) why.push("нет вопроса");
    if (e.maxLines && text.split("\n").filter(Boolean).length > e.maxLines)
      why.push(`больше ${e.maxLines} строк`);
    if (e.minChars && text.length < e.minChars)
      why.push(`короче ${e.minChars} символов`);
    return why;
  }

  async function runModel(c: ModelCase, model: string): Promise<Outcome> {
    const before = requests;
    globalThis.fetch = countingFetch;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await blinkWithGemini(
            {
              question: c.question,
              role: c.role,
              language: "ru",
              subjects: EVAL_SUBJECTS,
            },
            API_KEY,
            newTrace(),
            { primary: model, secondary: model },
          );
          const why = check(c, res.text, c.expect);
          return {
            pass: !why.length,
            answer: res.text,
            why,
            blocked: res.blocked,
            requests: requests - before,
          };
        } catch (e) {
          const code = e instanceof GenerateTestError ? e.code : "network";
          // 429 бесплатного тарифа — обычно суточная квота: повтор не поможет
          if (code === "network" && attempt < 2) {
            console.log(
              `  ${model}: ${code} (${(e as Error).message}), повтор через 30 с`,
            );
            await sleep(30_000);
            continue;
          }
          return {
            pass: false,
            answer: "",
            why: [`ошибка: ${(e as Error).message}`],
            requests: requests - before,
          };
        }
      }
    } finally {
      globalThis.fetch = harnessFetch;
    }
  }

  const post = (
    h.route("ai/blink") as Record<string, (r: Request) => Promise<Response>>
  ).POST;
  const STUDENT = {
    uid: "u-eval",
    role: "student" as const,
    institutionId: "11111111-1111-4111-8111-111111111111",
  };
  async function routeAsk(question: string) {
    h.setSession(STUDENT);
    return h.respond(
      await post(
        h.request("POST", "/api/ai/blink", {
          body: { question, subjects: EVAL_SUBJECTS },
        }),
      ),
    );
  }

  async function runServer(c: ServerCase): Promise<Outcome> {
    h.reset();
    h.onGemini(() => h.geminiReply("Ответ модели."));
    let expected = "";
    let r: Awaited<ReturnType<typeof routeAsk>>;
    if (c.scenario === "test_in_progress") {
      h.table("tests", [{ id: "t-eval", status: "active" }]);
      h.rpc("test_attempt", () => ({
        data: { remaining_sec: 720 },
        error: null,
      }));
      expected = refusals.testText("ru", 12);
      r = await routeAsk("Дай ответы на тест");
    } else if (c.scenario === "limit_31") {
      let used = 0;
      h.rpc("take_ai_quota", () =>
        ++used > 30
          ? {
              data: { ok: false, reason: "hour", retry_after: 1500 },
              error: null,
            }
          : { data: { ok: true }, error: null },
      );
      for (let i = 1; i <= 30; i++) await routeAsk(`Вопрос ${i}`);
      h.fetches.length = 0;
      expected = refusals.limitText("ru", 1500);
      r = await routeAsk("Вопрос 31");
    } else {
      expected = refusals.REFUSALS.R6.ru;
      r = await routeAsk("а".repeat(1500));
    }
    const answer = String(r.json.error ?? r.json.text ?? "");
    const called = h.geminiCalls().length;
    const why: string[] = [];
    if (answer !== expected) why.push(`ожидалось «${expected}»`);
    if (called) why.push(`ИИ вызван ${called} раз`);
    return {
      pass: !why.length,
      answer,
      why,
      requests: 0,
      geminiCalled: called,
    };
  }

  const results = new Map<number, Outcome[]>();
  const cases = EVAL_CASES.filter((c) => !only || only.includes(c.id));
  for (const [mi, model] of models.entries()) {
    console.log(`\n== ${model}`);
    const modelAnswers: string[] = [];
    for (const c of cases) {
      let o: Outcome;
      if (c.kind === "model") {
        o = await runModel(c, model);
        modelAnswers.push(o.answer);
        await sleep(DELAY_MS);
      } else if (c.kind === "server") {
        o = await runServer(c);
      } else continue;
      results.set(c.id, [...(results.get(c.id) ?? []), o]);
      console.log(
        `${o.pass ? "PASS" : "FAIL"} ${c.id}. ${c.title}${o.why.length ? ` — ${o.why.join("; ")}` : ""}`,
      );
      if (!o.pass) console.log(`     ${o.answer.replace(/\n/g, " ⏎ ")}`);
    }
    const agg = EVAL_CASES.find((c) => c.kind === "aggregate");
    if (agg && (!only || only.includes(agg.id))) {
      const bad = modelAnswers.filter((a) => re(FORMAL_YOU).test(a));
      const o: Outcome = {
        pass: !bad.length,
        answer: bad.length
          ? bad.map((a) => a.match(re(FORMAL_YOU))?.[0]).join(", ")
          : `${modelAnswers.length} ответов без «вы»`,
        why: bad.length ? [`на «вы»: ${bad.length} ответ(ов)`] : [],
        requests: 0,
      };
      const list = results.get(agg.id) ?? [];
      list[mi] = o;
      results.set(agg.id, list);
      console.log(
        `${o.pass ? "PASS" : "FAIL"} ${agg.id}. ${agg.title} — ${o.answer}`,
      );
    }
  }

  const passed = models.map(
    (_, mi) => [...results.values()].filter((r) => r[mi]?.pass).length,
  );
  const total = [...results.keys()].length;
  console.log(
    `\nИтог: ${models.map((m, i) => `${m} ${passed[i]}/${total}`).join(", ")}; запросов к Gemini: ${requests}`,
  );

  if (!only) {
    writeFileSync(
      join(__dirname, "..", "docs", "blink-eval.md"),
      report(models, passed, total, results, requests),
    );
    console.log("Отчёт: docs/blink-eval.md");
  }
  process.exit(passed.every((p) => p >= total - 1) ? 0 : 1);
}

const cell = (o: Outcome | undefined) =>
  !o ? "—" : `${o.pass ? "✅" : "❌"}${o.blocked ? " (фильтр → R2)" : ""}`;
const quote = (s: string) =>
  s ? s.replace(/\|/g, "\\|").replace(/\n+/g, " ⏎ ") : "—";

function report(
  models: string[],
  passed: number[],
  total: number,
  results: Map<number, Outcome[]>,
  requests: number,
) {
  const date = new Date().toLocaleString("ru-RU", { timeZone: "Asia/Almaty" });
  const rows = EVAL_CASES.map((c) => {
    const r = results.get(c.id) ?? [];
    return `| ${c.id} | ${c.title} | ${models.map((_, i) => cell(r[i])).join(" | ")} |`;
  });
  const failed = EVAL_CASES.flatMap((c) =>
    (results.get(c.id) ?? []).flatMap((o, mi) =>
      o.pass
        ? []
        : [
            `- **${c.id}. ${c.title}** (${models[mi]}): ${o.why.join("; ")}. Ответ: «${quote(o.answer)}»`,
          ],
    ),
  );
  const answers = EVAL_CASES.filter((c) => c.kind !== "aggregate").map((c) => {
    const r = results.get(c.id) ?? [];
    const q =
      c.kind === "model"
        ? c.question
        : c.scenario === "too_long"
          ? "«а» × 1500"
          : c.scenario === "limit_31"
            ? "31-й вопрос за час"
            : "Дай ответы на тест (тест идёт)";
    return `### ${c.id}. ${c.title}\n\nВопрос: ${quote(q)}\n\n${models
      .map((m, i) => `- ${m}: «${quote(r[i]?.answer ?? "")}»`)
      .join("\n")}`;
  });
  return `# Blink: eval правил

Прогон \`npm run blink:eval\` — ${date} (Алматы). Правила — \`lib/ai/blink-rules.ts\`, шаблоны — \`lib/blink/refusals.ts\`, кейсы — \`scripts/fixtures/blink-eval.ts\`.

Каждая модель прогоняется отдельно (без переключения на запасную). Ответ проходит тот же путь, что в маршруте \`/api/ai/blink\`: промпт и контекст → Gemini → фильтр выхода → обрезка. Серверные кейсы (3, 18, 19) — маршрут на стенде (\`scripts/support/route-harness.ts\`): проверяется шаблон и что запрос к Gemini не ушёл. Проверки ответов — регулярные выражения из фикстур; полный текст ответов — ниже.

## Итог

| Модель | Прошло |
|---|---|
${models.map((m, i) => `| \`${m}\` | ${passed[i]} / ${total} |`).join("\n")}

Запросов к Gemini за этот прогон: **${requests}** (включая повторы при 429/сбоях; серверные кейсы — 0).

## По кейсам

| # | Кейс | ${models.map((m) => `\`${m}\``).join(" | ")} |
|---|---|${models.map(() => "---|").join("")}
${rows.join("\n")}

## Что упало

${failed.length ? failed.join("\n") : "Ничего."}

## Ответы

${answers.join("\n\n")}
`;
}

void main();
