/**
 * Генерация теста по материалу — «Создать с ИИ» во вкладке «Тесты».
 *
 * Экран берёт движок getGenerator() и зовёт generateTest() /
 * regenerateQuestion(). Движков два: aiEngine — POST /api/ai/generate-test
 * (Gemini, ключ — только на сервере, lib/ai/server.ts) и demoEngine — вопросы
 * из самого текста, без внешних API. ИИ — если сервер ответил, что ключ есть;
 * иначе (и без Supabase) — демо. Тот же модуль пригодится Blink (lib/blink).
 */

import { isSupabaseConfigured } from "@/lib/supabase/env";

export type Difficulty = "easy" | "medium" | "hard";
export type TestLanguage = "ru" | "kk";
/** Пока только один правильный ответ. */
export type QuestionType = "single";

export const DIFFICULTIES: { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Лёгкий" },
  { id: "medium", label: "Средний" },
  { id: "hard", label: "Сложный" },
];
export const TEST_LANGUAGES: { id: TestLanguage; label: string }[] = [
  { id: "ru", label: "Русский" },
  { id: "kk", label: "Қазақша" },
];

export const MIN_QUESTIONS = 5;
export const MAX_QUESTIONS = 30;
/** Короче — не из чего составить вопросы. */
export const MIN_SOURCE_CHARS = 300;
/** Длиннее обрезается: и для демо, и как предел запроса к модели. */
export const MAX_SOURCE_CHARS = 50_000;
/** Не чаще одной генерации теста / замены вопроса на преподавателя. */
export const GENERATE_COOLDOWN_SEC = 10;
export const REGENERATE_COOLDOWN_SEC = 3;
export const OPTIONS_PER_QUESTION = 4;

export type GenerateTestInput = {
  sourceText: string;
  /** Название дисциплины — контекст для модели */
  subject: string;
  count: number;
  difficulty: Difficulty;
  language: TestLanguage;
  type: QuestionType;
};

export type GeneratedQuestion = {
  text: string;
  options: string[];
  /** Индекс правильного варианта */
  correct: number;
};

export type GenerateTestResult = {
  questions: GeneratedQuestion[];
  /** Например: материала хватило не на все вопросы */
  notice?: string;
};

/** Для чьей группы × дисциплины тест: сервер проверяет teaches_subject. */
export type GenerateScope = { groupId: string; subjectId: string };

export interface TestGenerator {
  /** demo — без ИИ (в UI пометка «Демо-режим») */
  readonly kind: "demo" | "ai";
  generate(
    input: GenerateTestInput,
    scope: GenerateScope,
  ): Promise<GenerateTestResult>;
  /** Новый вариант вопроса index, не повторяющий остальные. */
  regenerate(
    input: GenerateTestInput,
    current: GeneratedQuestion[],
    index: number,
    scope: GenerateScope,
  ): Promise<GeneratedQuestion>;
}

/**
 * Причина ошибки — по ней экран решает, предложить ли демо-режим:
 * overloaded — ни основная, ни запасная модель не ответили (429 / 503 /
 * таймаут), limit — прежний код 429, cooldown — чаще GENERATE_COOLDOWN_SEC,
 * network — нет связи / таймаут / сбой Google, unavailable — нет ключа или
 * модели, blocked — фильтр безопасности, bad_response — ответ без пригодных
 * вопросов, invalid / forbidden — неверный запрос / чужая группа.
 */
export type GenerateErrorCode =
  | "overloaded"
  | "limit"
  | "cooldown"
  | "network"
  | "unavailable"
  | "blocked"
  | "bad_response"
  | "invalid"
  | "forbidden";

export class GenerateTestError extends Error {
  constructor(
    message: string,
    readonly code: GenerateErrorCode = "invalid",
    /** cooldown: через сколько секунд можно снова */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

/** Ошибки, при которых предлагаем «Сгенерировать в демо-режиме». */
export const canFallbackToDemo = (e: unknown): e is GenerateTestError =>
  e instanceof GenerateTestError &&
  [
    "overloaded",
    "limit",
    "network",
    "unavailable",
    "blocked",
    "bad_response",
  ].includes(e.code);

/** Тема в названии теста — не длиннее (слов и символов). */
const TITLE_TOPIC_WORDS = 6;
const TITLE_TOPIC_CHARS = 80;

/** «Тема:», «Лекция 3.», «1.», «§2» в начале строки — не часть темы. */
const TOPIC_PREFIX =
  /^(?:(?:тема|тақырып|topic)\s*[:.—-]\s*|(?:лекция|дәріс|занятие|сабақ|глава|раздел|lecture)\s*№?\s*\d+\s*[:.—-]?\s*|§\s*\d+[.:]?\s*|\d+(?:\.\d+)*[.)]\s+)/i;

const cleanTopic = (line: string) =>
  line
    .replace(TOPIC_PREFIX, "")
    .replace(/[\s.:;,—-]+$/, "")
    .trim();

/**
 * Тема материала: строка «Тема: …», иначе первая строка-заголовок (короткая,
 * без точки в конце), иначе первые слова текста. Пусто — темы нет.
 */
export function materialTopic(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => /\p{L}/u.test(l));
  const head = lines.slice(0, 10);
  const marked = head.find((l) => /^(тема|тақырып|topic)\s*[:.—-]/i.test(l));
  const heading = head.find((l) => {
    const t = cleanTopic(l);
    return (
      t.length >= 3 &&
      t.length <= TITLE_TOPIC_CHARS &&
      !/[.!?]$/.test(l) &&
      /\p{L}{3}/u.test(t)
    );
  });
  const topic = cleanTopic(marked ?? heading ?? "");
  if (topic && topic.length <= TITLE_TOPIC_CHARS) return capitalize(topic);

  const words = cleanTopic(lines.join(" ").split(/(?<=[.!?])\s/)[0] ?? "")
    .split(" ")
    .filter(Boolean);
  if (!words.length) return "";
  let out = words.slice(0, TITLE_TOPIC_WORDS).join(" ");
  if (out.length > TITLE_TOPIC_CHARS)
    out = out.slice(0, TITLE_TOPIC_CHARS).replace(/\s+\S*$/, "");
  out = out.replace(/[\s.,:;—-]+$/, "");
  return capitalize(words.length > TITLE_TOPIC_WORDS ? `${out}…` : out);
}

/** Название теста по умолчанию: «Дисциплина: тема материала». */
export function defaultTestTitle(subject: string, sourceText: string): string {
  const topic = materialTopic(sourceText);
  const name = subject || "Тест";
  return topic ? `${name}: ${topic}` : `${name}: тест`;
}

/** Проверка входа — одна и та же в браузере и в Route Handler. */
export function generateTestInputError(
  input: GenerateTestInput,
): string | null {
  const text = input.sourceText.trim();
  if (!text) return "Добавьте материал или вставьте текст";
  if (text.length < MIN_SOURCE_CHARS)
    return `Слишком мало текста: нужно хотя бы ${MIN_SOURCE_CHARS} символов`;
  if (
    !Number.isInteger(input.count) ||
    input.count < MIN_QUESTIONS ||
    input.count > MAX_QUESTIONS
  )
    return `Вопросов — от ${MIN_QUESTIONS} до ${MAX_QUESTIONS}`;
  if (!DIFFICULTIES.some((d) => d.id === input.difficulty))
    return "Неизвестная сложность";
  if (!TEST_LANGUAGES.some((l) => l.id === input.language))
    return "Неизвестный язык";
  if (input.type !== "single") return "Неизвестный тип вопросов";
  return null;
}

let generator: Promise<TestGenerator> | null = null;

/**
 * Движок: ИИ, если сервер ответил, что ключ задан, иначе демо. Ответ
 * запоминается до перезагрузки страницы; при сбое проверки — демо, а при
 * следующем открытии мастера спросим снова.
 */
export function getGenerator(): Promise<TestGenerator> {
  if (!isSupabaseConfigured) return Promise.resolve(demoEngine);
  generator ??= fetch(AI_ROUTE, { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { available?: unknown };
      return body.available === true ? aiEngine : demoEngine;
    })
    .catch(() => {
      generator = null;
      return demoEngine;
    });
  return generator;
}

const clip = (input: GenerateTestInput): GenerateTestInput => ({
  ...input,
  sourceText: input.sourceText.slice(0, MAX_SOURCE_CHARS),
});

export async function generateTest(
  engine: TestGenerator,
  input: GenerateTestInput,
  scope: GenerateScope,
): Promise<GenerateTestResult> {
  const error = generateTestInputError(input);
  if (error) throw new GenerateTestError(error);
  return engine.generate(clip(input), scope);
}

export function regenerateQuestion(
  engine: TestGenerator,
  input: GenerateTestInput,
  current: GeneratedQuestion[],
  index: number,
  scope: GenerateScope,
): Promise<GeneratedQuestion> {
  return engine.regenerate(clip(input), current, index, scope);
}

// ─── ИИ-движок ─────────────────────────────────────────────────────────────

const AI_ROUTE = "/api/ai/generate-test";
/** Дольше maxDuration маршрута: ответ сервера о таймауте понятнее. */
const AI_TIMEOUT_MS = 75_000;

/**
 * Тело POST /api/ai/generate-test: параметры, текст материала и, для замены
 * вопроса, тексты текущих вопросов. Никаких ФИО, ИИН и оценок.
 */
export type AiGenerateRequest = GenerateTestInput &
  GenerateScope &
  ({ mode: "generate" } | { mode: "regenerate"; current: string[] });

async function postAi<T>(body: AiGenerateRequest): Promise<T> {
  let res: Response;
  try {
    res = await fetch(AI_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch {
    throw new GenerateTestError(
      "Нет связи с ИИ — проверьте интернет и попробуйте ещё раз",
      "network",
    );
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; code?: GenerateErrorCode; retryAfter?: number })
    | null;
  if (!res.ok || !data)
    throw new GenerateTestError(
      data?.error ?? "ИИ не ответил — попробуйте ещё раз",
      data?.code ?? (res.status >= 500 ? "network" : "invalid"),
      data?.retryAfter,
    );
  return data;
}

export const aiEngine: TestGenerator = {
  kind: "ai",

  generate(input, scope) {
    return postAi<GenerateTestResult>({ ...input, ...scope, mode: "generate" });
  },

  async regenerate(input, current, index, scope) {
    void index; // заменяемый вопрос тоже в current — модель его не повторит
    const { question } = await postAi<{ question: GeneratedQuestion }>({
      ...input,
      ...scope,
      mode: "regenerate",
      current: current.map((q) => q.text.trim()).filter(Boolean),
    });
    return question;
  },
};

// ─── Демо-движок ───────────────────────────────────────────────────────────
//
// Факты из текста: определения («X — это Y», «X называется Y», «X дегеніміз —
// Y»), предложения с ключевым словом (термин, который повторяется в тексте,
// или число). Из них — вопросы четырёх видов; неверные варианты — другие
// термины / определения / числа того же текста. Формулировки вопросов — на
// выбранном языке, содержимое — на языке материала (перевод сделает ИИ).

type Rng = () => number;

/** mulberry32 — детерминированный ГСЧ от числа. */
function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shuffle<T>(items: T[], random: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const WORD = /[\p{L}][\p{L}\p{N}-]*/gu;
const NUMBER = /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?(?![\p{L}\p{N}])/u;

/** Служебные слова — не годятся в ключевые. */
const STOP = new Set(
  (
    "который которая которые которое также поэтому однако является являются " +
    "можно нужно должен должна должны может могут между после перед через " +
    "благодаря используется используют например помощью другой других " +
    "каждый каждого многие несколько всегда обычно только этого этому этими " +
    "сондай-ақ сондықтан алайда арқылы немесе және бірақ мысалы болып " +
    "табылады қолданылады кейін бұрын арасында барлық әрбір"
  ).split(" "),
);

const clean = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—•*·\d.)]+(?=\p{L})/u, "")
    .trim();

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const trimEnd = (s: string) => s.replace(/[\s.;:,!?…]+$/u, "");

function sentencesOf(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/\n{2,}|(?<=[.!?…])\s+(?=[\p{Lu}\d«"])/u)
    .flatMap((p) => p.split(/\n(?=[\p{Lu}\-–—•*·\d])/u))
    .map(clean)
    .filter((s) => s.length >= 25 && s.length <= 320);
}

type Definition = { term: string; definition: string; sentence: string };
type Cloze = { sentence: string; answer: string; kind: "word" | "number" };

const DEFINITION_PATTERNS: {
  re: RegExp;
  pick: (m: RegExpMatchArray) => [string, string];
}[] = [
  // «Стек — это структура данных…», «Стек — структура…», «Стек дегеніміз — …».
  // «называется»/«является» не берём: термин там в творительном падеже
  // («сортировкой»), а склонять без ИИ ненадёжно.
  {
    re: /^(.{2,60}?)\s+(?:дегеніміз\s*)?[—–-]\s+(?:это\s+)?(.{12,})$/u,
    pick: (m) => [m[1], m[2]],
  },
  {
    re: /^(.{2,60}?)\s+дегеніміз\s+(.{12,})$/u,
    pick: (m) => [m[1], m[2]],
  },
];

function definitionsOf(sentences: string[]): Definition[] {
  const out: Definition[] = [];
  const seen = new Set<string>();
  for (const sentence of sentences) {
    for (const { re, pick } of DEFINITION_PATTERNS) {
      const m = trimEnd(sentence).match(re);
      if (!m) continue;
      const [term, definition] = pick(m).map((x) => trimEnd(x.trim()));
      // Термин — короткая именная группа, не придаточное
      if (term.split(" ").length > 6 || /[,:;]/.test(term)) continue;
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ term, definition, sentence });
      break;
    }
  }
  return out;
}

/** Ключевые слова: длинные, повторяются в тексте, не служебные. */
function keywordsOf(sentences: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of sentences)
    for (const w of s.match(WORD) ?? []) {
      const key = w.toLowerCase();
      if (key.length < 6 || STOP.has(key)) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return counts;
}

function clozesOf(sentences: string[], keywords: Map<string, number>): Cloze[] {
  const out: Cloze[] = [];
  for (const sentence of sentences) {
    const number = sentence.match(NUMBER);
    if (number && sentence.length <= 220) {
      out.push({ sentence, answer: number[0], kind: "number" });
      continue;
    }
    // Самое «весомое» слово предложения: частое в тексте и длинное
    let best: string | null = null;
    let bestScore = 0;
    for (const w of sentence.match(WORD) ?? []) {
      const n = keywords.get(w.toLowerCase()) ?? 0;
      const score = n >= 2 ? n * 2 + w.length / 4 : 0;
      if (score > bestScore) {
        best = w;
        bestScore = score;
      }
    }
    // Не первое слово — иначе «пропуск» в начале читается плохо
    if (best && sentence.indexOf(best) > 0)
      out.push({ sentence, answer: best, kind: "word" });
  }
  return out;
}

/** Похожесть для сложного уровня: та же длина и начало слова. */
function closeness(a: string, b: string) {
  const prefix = a.slice(0, 2).toLowerCase() === b.slice(0, 2).toLowerCase();
  return Math.abs(a.length - b.length) + (prefix ? 0 : 4);
}

/**
 * n неверных вариантов: сначала из pool (того же рода, что ответ), затем —
 * из fallback (ключевые слова текста), если своих не хватило.
 */
function pickDistractors(
  answer: string,
  pool: string[],
  n: number,
  difficulty: Difficulty,
  random: Rng,
  fallback: string[] = [],
): string[] {
  const norm = (s: string) => s.toLowerCase().trim();
  // Одно слово с тем же началом — скорее всего та же лексема в другом падеже
  const stem = (s: string) =>
    /s/.test(s.trim()) ? norm(s) : norm(s).slice(0, 5);
  const taken = new Set([norm(answer)]);
  const answerStem = stem(answer);
  const out: string[] = [];
  for (const source of [pool, fallback]) {
    const unique = [
      ...new Map(
        source
          .filter(
            (p) => p.trim() && !taken.has(norm(p)) && stem(p) !== answerStem,
          )
          .map((p) => [norm(p), p]),
      ).values(),
    ];
    let ordered = shuffle(unique, random);
    // Средний/сложный — ближе к правильному ответу
    if (difficulty !== "easy") {
      ordered.sort((a, b) => closeness(answer, a) - closeness(answer, b));
      if (difficulty === "medium")
        ordered = shuffle(ordered.slice(0, n * 2), random);
    }
    for (const p of ordered) {
      if (out.length >= n) break;
      out.push(p);
      taken.add(norm(p));
    }
  }
  return out;
}

/** Неверные числа рядом с правильным. */
function numberDistractors(answer: string, random: Rng, n: number): string[] {
  const value = Number(answer.replace(",", "."));
  const decimals = (answer.split(/[.,]/)[1] ?? "").length;
  const sep = answer.includes(",") ? "," : ".";
  const out = new Set<string>();
  const factors = [0.5, 0.75, 1.25, 1.5, 2, 10, 0.1];
  for (let i = 0; out.size < n && i < 40; i++) {
    let v: number;
    if (Number.isInteger(value) && value < 50)
      v = value + Math.round((random() - 0.5) * 10) || value + 1;
    else v = value * factors[Math.floor(random() * factors.length)];
    if (v < 0) continue;
    const s = v.toFixed(decimals).replace(".", sep);
    if (s !== answer) out.add(s);
  }
  return [...out];
}

const T = {
  ru: {
    whatIs: (term: string) => `Что такое «${term}»?`,
    whichTerm: (def: string) => `Как называется ${def}?`,
    whichTermDef: (def: string) =>
      `Какому понятию соответствует определение: «${def}»?`,
    cloze: (s: string) => `Вставьте пропущенное: «${s}»`,
    clozeNumber: (s: string) => `Какое число пропущено: «${s}»?`,
    trueStatement: "Какое утверждение верно?",
    notice: (n: number, total: number) =>
      `В материале нашлось содержания на ${n} вопр. из ${total} — добавьте текст или допишите вопросы вручную`,
  },
  kk: {
    whatIs: (term: string) => `«${term}» дегеніміз не?`,
    whichTerm: (def: string) => `${capitalize(def)} қалай аталады?`,
    whichTermDef: (def: string) => `Қай ұғымға сәйкес келеді: «${def}»?`,
    cloze: (s: string) => `Бос орынды толтырыңыз: «${s}»`,
    clozeNumber: (s: string) => `Қай сан түсіп қалды: «${s}»?`,
    trueStatement: "Қай тұжырым дұрыс?",
    notice: (n: number, total: number) =>
      `Материалдан ${total} сұрақтың ${n}-не ғана мазмұн табылды — мәтін қосыңыз немесе сұрақтарды қолмен жазыңыз`,
  },
} satisfies Record<TestLanguage, unknown>;

const BLANK = "_____";

type Candidate = { build: (random: Rng) => GeneratedQuestion | null };

function withOptions(
  text: string,
  answer: string,
  distractors: string[],
  random: Rng,
): GeneratedQuestion | null {
  if (distractors.length < 2) return null;
  const options = shuffle(
    [answer, ...distractors.slice(0, OPTIONS_PER_QUESTION - 1)],
    random,
  ).map((o) => capitalize(trimEnd(o)));
  return {
    text,
    options,
    correct: options.indexOf(capitalize(trimEnd(answer))),
  };
}

function candidatesOf(input: GenerateTestInput): Candidate[] {
  const t = T[input.language];
  const sentences = sentencesOf(input.sourceText);
  const definitions = definitionsOf(sentences);
  const keywords = keywordsOf(sentences);
  const clozes = clozesOf(
    sentences.filter((s) => !definitions.some((d) => d.sentence === s)),
    keywords,
  );
  const terms = definitions.map((d) => d.term);
  const defs = definitions.map((d) => d.definition);
  const words = [...keywords.entries()]
    .filter(([, n]) => n >= 2)
    .map(([w]) => w);
  const n = OPTIONS_PER_QUESTION - 1;
  const { difficulty } = input;
  const out: Candidate[] = [];

  for (const d of definitions) {
    const shortDef = d.definition.length <= 140;
    // Лёгкий: по определению — термин; сложный: по термину — определение
    if (difficulty !== "hard" || defs.length < 3)
      out.push({
        build: (r) =>
          withOptions(
            shortDef
              ? t.whichTerm(trimEnd(d.definition))
              : t.whichTermDef(trimEnd(d.definition).slice(0, 140) + "…"),
            d.term,
            pickDistractors(d.term, terms, n, difficulty, r, words),
            r,
          ),
      });
    if (difficulty !== "easy" && defs.length >= 3)
      out.push({
        build: (r) =>
          withOptions(
            t.whatIs(d.term),
            d.definition,
            pickDistractors(d.definition, defs, n, difficulty, r),
            r,
          ),
      });
  }

  for (const c of clozes) {
    const text = c.sentence.replace(c.answer, BLANK);
    out.push({
      build: (r) =>
        c.kind === "number"
          ? withOptions(
              t.clozeNumber(trimEnd(text)),
              c.answer,
              numberDistractors(c.answer, r, n),
              r,
            )
          : withOptions(
              t.cloze(trimEnd(text)),
              c.answer.toLowerCase(),
              pickDistractors(
                c.answer.toLowerCase(),
                words,
                n,
                difficulty,
                r,
                terms,
              ),
              r,
            ),
    });
  }

  // Сложный: «какое утверждение верно» — термин с чужими определениями
  if (difficulty === "hard" && defs.length >= 3)
    for (const d of definitions)
      out.push({
        build: (r) =>
          withOptions(
            t.trueStatement,
            `${d.term} — ${d.definition}`,
            pickDistractors(d.definition, defs, n, "hard", r).map(
              (other) => `${d.term} — ${other}`,
            ),
            r,
          ),
      });

  return out;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const demoEngine: TestGenerator = {
  kind: "demo",

  async generate(input) {
    // Как будто ждём модель — экран загрузки не мелькает
    await delay(1600 + Math.random() * 900);
    const random = rng(hash(input.sourceText) ^ input.count);
    const candidates = shuffle(candidatesOf(input), random);
    const questions: GeneratedQuestion[] = [];
    for (const c of candidates) {
      if (questions.length >= input.count) break;
      const q = c.build(random);
      if (q && !questions.some((x) => x.text === q.text)) questions.push(q);
    }
    if (questions.length === 0)
      throw new GenerateTestError(
        "Не удалось составить вопросы: в тексте не нашлось определений и терминов. Попробуйте другой материал",
      );
    return {
      questions,
      notice:
        questions.length < input.count
          ? T[input.language].notice(questions.length, input.count)
          : undefined,
    };
  },

  async regenerate(input, current, index) {
    await delay(600 + Math.random() * 400);
    const random = rng(Date.now());
    const taken = new Set(current.map((q) => q.text));
    // Сначала — ещё не использованные факты, затем — те же с другими вариантами
    for (const c of shuffle(candidatesOf(input), random)) {
      const q = c.build(random);
      if (q && !taken.has(q.text)) return q;
    }
    const same = current[index];
    const answer = same.options[same.correct];
    const options = shuffle(same.options, random);
    return { ...same, options, correct: options.indexOf(answer) };
  },
};
