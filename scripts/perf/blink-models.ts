/**
 * Замер моделей Blink на настоящем Gemini: существует ли id модели
 * (GET models/{id}) и время ответа — первый байт потока и полный ответ —
 * для коротких вопросов (quick) и разбора (deep) с системным промптом Blink.
 * Каждая модель — отдельно, без запасной. Отчёт — docs/perf/blink-models.json
 * и таблица в консоли.
 *
 *   npx tsx scripts/perf/blink-models.ts [--runs 4] [--models a,b] [--label before]
 *
 * Ключ — GEMINI_EVAL_API_KEY, иначе GEMINI_API_KEY (окружение или .env.local —
 * читает процесс, значение не печатается).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import "../support/server-only";

const ROOT = join(__dirname, "..", "..");
const ENV_FILE = join(ROOT, ".env.local");
if (!process.env.GEMINI_EVAL_API_KEY && existsSync(ENV_FILE))
  process.loadEnvFile(ENV_FILE);
const KEY =
  process.env.GEMINI_EVAL_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim() || "";
const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const RUNS = Number(opt("runs", "4"));
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 40_000;

const QUESTIONS = {
  quick: "Что такое рекурсия? Коротко.",
  deep: "Объясни подробно, как работает сортировка слиянием, с примером кода на C++.",
};

type Run = { firstMs: number | null; totalMs: number; status: number | string; chars: number };

async function measure(model: string, system: string, question: string, maxTokens: number): Promise<Run> {
  const started = Date.now();
  let firstMs: number | null = null;
  let chars = 0;
  try {
    const res = await fetch(`${BASE}/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: question }] }],
        generationConfig: { maxOutputTokens: maxTokens },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok || !res.body) return { firstMs, totalMs: Date.now() - started, status: res.status, chars };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      if (firstMs === null && text.includes('"text"')) firstMs = Date.now() - started;
      chars += text.length;
    }
    return { firstMs, totalMs: Date.now() - started, status: res.status, chars };
  } catch (e) {
    return { firstMs, totalMs: Date.now() - started, status: (e as Error).name, chars };
  }
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

async function main() {
  if (!KEY) {
    console.error("Нет GEMINI_EVAL_API_KEY / GEMINI_API_KEY — замер не запускается.");
    process.exit(1);
  }
  const { BLINK_SYSTEM, BLINK_MAX_OUTPUT_TOKENS, BLINK_DEEP_OUTPUT_TOKENS } = await import("../../lib/ai/blink-rules");
  const { geminiModel, geminiFallbackModel } = await import("../../lib/ai/server");
  const models = opt("models", `${geminiModel()},${geminiFallbackModel()}`).split(",");
  const label = opt("label", "run");
  const report: Record<string, unknown> = { at: new Date().toISOString(), label, runs: RUNS };
  // Какие flash-модели ключ вообще видит (только имена)
  const list = await fetch(`${BASE}?pageSize=200`, { headers: { "x-goog-api-key": KEY } });
  const available = list.ok
    ? ((await list.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }).models
        ?.filter((m) => /flash/.test(m.name) && m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => m.name.replace(/^models\//, "")) ?? []
    : [];
  report.availableFlash = available;
  console.log(`Доступные flash-модели: ${available.join(", ") || "—"}`);
  for (const model of models) {
    const info = await fetch(`${BASE}/${model}`, { headers: { "x-goog-api-key": KEY } });
    const exists = info.ok;
    const out: Record<string, unknown> = { exists, httpStatus: info.status };
    for (const [mode, q] of Object.entries(QUESTIONS)) {
      const runs: Run[] = [];
      for (let i = 0; i < RUNS; i++) {
        runs.push(await measure(model, BLINK_SYSTEM, q, mode === "deep" ? BLINK_DEEP_OUTPUT_TOKENS : BLINK_MAX_OUTPUT_TOKENS));
        await new Promise((r) => setTimeout(r, 2500));
      }
      const ok = runs.filter((r) => r.status === 200);
      out[mode] = {
        ok: `${ok.length}/${runs.length}`,
        firstMsMedian: median(ok.map((r) => r.firstMs ?? r.totalMs)),
        totalMsMedian: median(ok.map((r) => r.totalMs)),
        runs,
      };
      console.log(
        `${model.padEnd(24)} ${mode.padEnd(5)} ok ${ok.length}/${runs.length} · первый символ (медиана) ${median(ok.map((r) => r.firstMs ?? r.totalMs)) ?? "—"} мс · весь ответ ${median(ok.map((r) => r.totalMs)) ?? "—"} мс · статусы ${runs.map((r) => r.status).join(",")}`,
      );
    }
    report[model] = out;
    console.log(`${model}: модель ${exists ? "существует" : `не найдена (HTTP ${info.status})`}`);
  }
  mkdirSync(join(ROOT, "docs", "perf"), { recursive: true });
  writeFileSync(join(ROOT, "docs", "perf", `blink-models-${label}.json`), JSON.stringify(report, null, 2));
  console.log(`Отчёт: docs/perf/blink-models-${label}.json`);
}

void main();
