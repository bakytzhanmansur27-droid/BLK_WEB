/**
 * ИИ для материалов экзамена — общее для браузера, сервера и тестов
 * (scripts/exam-bank.test.ts): запрос и ответ маршрута /api/ai/exam-bank,
 * нарезка задачи на пачки, разбор и проверка JSON модели.
 *
 * Режимы:
 *   parse   — «Умный разбор»: кривой текст → вопросы с вариантами; ответ —
 *             только если он явно есть в тексте (answer_source = file);
 *   answers — «Найти правильные ответы»: для вопросов без ключа вариант,
 *             пояснение и уверенность (answer_source = ai, не подтверждён);
 *             не уверен — без ответа с low.
 * Задача — любого размера: клиент сам режет её на пачки по BANK_AI_BATCH
 * вопросов (или куски текста по BANK_AI_TEXT_CHUNK). Ограничители — дневной
 * лимит ИИ учреждения (ai_daily_question_limit, take_exam_bank_ai) и часовые
 * лимиты пользователя (take_ai_quota: BANK_AI_JOBS_PER_HOUR,
 * BANK_AI_BATCHES_PER_HOUR).
 */
import {
  BANK_LIMITS,
  cleanBankText,
  questionKey,
  type AiConfidence,
  type BankQuestionDraft,
} from "./bank-import";

/** Вопросов в одной пачке (один запрос к модели). */
export const BANK_AI_BATCH = 20;
/** Символов текста в пачке «Умного разбора» (≈ 20 вопросов). */
export const BANK_AI_TEXT_CHUNK = 4000;
/**
 * Часовые лимиты одного пользователя — те же числа в take_ai_quota
 * (миграция 20261130130000_exam_bank_limits; сверяет
 * scripts/exam-bank-limits.test.ts): ИИ-задач и пачек в час.
 */
export const BANK_AI_JOBS_PER_HOUR = 30;
export const BANK_AI_BATCHES_PER_HOUR = 300;
/** Защита маршрута от мусора: размер задачи в запросе (вопросов или кусков). */
export const BANK_AI_JOB_SANITY = 100_000;

/**
 * Сколько вопросов списать с дневного лимита за кусок текста «Умного
 * разбора»: по строкам-началам вопросов (и тегам Платонуса), 1…50.
 */
export function estimateQuestions(text: string): number {
  let lines = 0;
  for (const line of text.split("\n")) if (QUESTION_START.test(line)) lines++;
  const tags = (text.match(/<\s*question\s*\d*\s*>/gi) ?? []).length;
  return Math.max(1, Math.min(50, Math.max(lines, tags)));
}
/** Пояснение ИИ — 1–2 предложения. */
export const BANK_AI_EXPLANATION_MAX = 300;

export type BankAiMode = "parse" | "answers";

/** Вопрос для «Найти ответы»: только текст и варианты (без id и ФИО). */
export type BankAiQuestion = { text: string; options: string[] };

export type BankAiRequest = {
  examId: string;
  mode: BankAiMode;
  /** Первая пачка задачи — списывается лимит задач (10 в час) */
  jobStart: boolean;
  /** Сколько вопросов (answers) или пачек текста (parse) во всей задаче */
  jobSize: number;
  /** parse: кусок текста */
  text?: string;
  /** answers: вопросы пачки */
  questions?: BankAiQuestion[];
};

export type BankAiAnswer = {
  /** null — ИИ не уверен и ответа не даёт */
  correct: number | null;
  confidence: AiConfidence;
  explanation: string;
};

/** remaining — осталось сегодня вопросов ИИ-обработки учреждения (null — лимита нет). */
export type BankAiResponse = { remaining?: number | null } & (
  | { mode: "parse"; questions: BankQuestionDraft[] }
  | { mode: "answers"; answers: BankAiAnswer[] }
);

export type BankAiErrorCode =
  | "invalid"
  | "forbidden"
  | "unavailable"
  | "overloaded"
  | "cooldown"
  | "limit"
  | "daily_limit"
  | "bad_response"
  | "network"
  | "cancelled";

export class BankAiError extends Error {
  constructor(
    message: string,
    readonly code: BankAiErrorCode,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

// ─── Пачки ──────────────────────────────────────────────────────────────────

export function chunk<T>(items: T[], size: number = BANK_AI_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Начало нового вопроса в тексте: «12.», «12)», «Вопрос 3». */
const QUESTION_START =
  /^\s*(?:(?:вопрос|question|сұрақ)\s*)?(?:№\s*)?\d{1,4}\s*[.)\]:]|^\s*<\s*question\s*\d*\s*>/i;

/**
 * Текст → куски до max символов. Режем перед строкой нового вопроса или по
 * пустой строке; строка длиннее max — по символам. Пустые куски не нужны.
 */
export function chunkText(text: string, max: number = BANK_AI_TEXT_CHUNK): string[] {
  // Блоки: вопрос целиком (от строки с номером или пустой строки до следующей)
  const blocks: string[][] = [[]];
  // Платонус одной строкой: каждый <question…> — с новой строки
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/(<\s*question\s*\d*\s*>)/gi, "\n$1")
    .split("\n");
  for (const raw of lines) {
    if (QUESTION_START.test(raw) || !raw.trim()) blocks.push([]);
    for (let i = 0; i < Math.max(1, Math.ceil(raw.length / max)); i++)
      blocks[blocks.length - 1].push(raw.slice(i * max, (i + 1) * max));
  }
  const out: string[] = [];
  let cur: string[] = [];
  const size = (lines: string[]) => lines.join("\n").length;
  const flush = () => {
    const t = cur.join("\n").trim();
    if (t) out.push(t);
    cur = [];
  };
  for (const block of blocks) {
    if (size([...cur, ...block]) <= max) {
      cur.push(...block);
      continue;
    }
    flush();
    // Блок длиннее предела — по строкам
    for (const line of block) {
      if (size([...cur, line]) > max) flush();
      cur.push(line);
    }
  }
  flush();
  return out;
}

// ─── Разбор ответа модели ───────────────────────────────────────────────────

/**
 * JSON из ответа модели: код-блок «```json», текст вокруг объекта — режем
 * до первой «{» и последней «}». Пусто или не JSON — BankAiError
 * bad_response (маршрут повторяет запрос один раз).
 */
export function parseModelJson(text: string): unknown {
  const t = (text ?? "").trim();
  if (!t) throw new BankAiError("empty", "bad_response");
  const from = t.indexOf("{");
  const to = t.lastIndexOf("}");
  if (from < 0 || to <= from) throw new BankAiError("no json", "bad_response");
  try {
    return JSON.parse(t.slice(from, to + 1));
  } catch {
    throw new BankAiError("broken json", "bad_response");
  }
}

const str = (v: unknown, max: number) =>
  typeof v === "string" ? cleanBankText(v).slice(0, max) : "";

const index = (v: unknown, length: number): number | null => {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n < length ? n : null;
};

/**
 * «Умный разбор»: { questions: [{text, options, correct, topic,
 * explanation}] } → вопросы. Без текста или с < 2 вариантами — отброшены,
 * пустые и повторные варианты убраны, лишние после 6 — тоже; правильный вне
 * вариантов — null. Источник ответа — file (ответ взят из текста).
 */
export function validateParsed(data: unknown): BankQuestionDraft[] {
  const list = (data as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(list)) throw new BankAiError("no questions", "bad_response");
  const out: BankQuestionDraft[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const text = str(r.text, BANK_LIMITS.text);
    const rawOptions = Array.isArray(r.options) ? r.options : [];
    const seen = new Set<string>();
    const options: string[] = [];
    const map = new Map<number, number>();
    rawOptions.forEach((o, i) => {
      const v = str(o, BANK_LIMITS.option);
      const key = questionKey(v);
      if (!v || seen.has(key) || options.length >= BANK_LIMITS.maxOptions) return;
      seen.add(key);
      map.set(i, options.length);
      options.push(v);
    });
    if (!text || options.length < BANK_LIMITS.minOptions) continue;
    const at = index(r.correct, rawOptions.length);
    const correct = at === null ? null : (map.get(at) ?? null);
    out.push({
      text,
      options,
      correct,
      topic: str(r.topic, BANK_LIMITS.topic),
      explanation: str(r.explanation, BANK_LIMITS.explanation),
      answerSource: "file",
      aiConfidence: null,
    });
  }
  return out;
}

const CONFIDENCE: AiConfidence[] = ["high", "medium", "low"];

/**
 * «Найти ответы»: { answers: [{index, correct, confidence, explanation}] }
 * → по ответу на каждый вопрос пачки (по порядку). Нет ответа на вопрос,
 * индекс вне вариантов — без ответа и low; low без ответа — так и
 * остаётся; ответ без уверенности — low. answer — текст выбранного
 * варианта (модель повторяет его дословно): не совпал с вариантом по
 * индексу — берём вариант с этим текстом, такого нет — ответ от другого
 * вопроса пачки (модель сбилась с номера), без ответа и low.
 */
export function validateAnswers(
  data: unknown,
  questions: BankAiQuestion[],
): BankAiAnswer[] {
  const list = (data as { answers?: unknown } | null)?.answers;
  if (!Array.isArray(list)) throw new BankAiError("no answers", "bad_response");
  const byIndex = new Map<number, Record<string, unknown>>();
  list.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return;
    const r = raw as Record<string, unknown>;
    const at = index(r.index, questions.length) ?? (r.index === undefined ? i : null);
    if (at !== null && !byIndex.has(at)) byIndex.set(at, r);
  });
  return questions.map((q, i) => {
    const r = byIndex.get(i);
    if (!r) return { correct: null, confidence: "low", explanation: "" };
    let correct = index(r.correct, q.options.length);
    let unsure = false;
    if (correct !== null && typeof r.answer === "string" && r.answer.trim()) {
      const key = questionKey(r.answer);
      if (questionKey(q.options[correct]) !== key) {
        const byText = q.options.findIndex((o) => questionKey(o) === key);
        if (byText >= 0) correct = byText;
        else {
          correct = null;
          unsure = true;
        }
      }
    }
    if (unsure) return { correct: null, confidence: "low", explanation: "" };
    const confidence =
      correct === null
        ? "low"
        : CONFIDENCE.includes(r.confidence as AiConfidence)
          ? (r.confidence as AiConfidence)
          : "low";
    return {
      correct,
      confidence,
      explanation: correct === null ? "" : str(r.explanation, BANK_AI_EXPLANATION_MAX),
    };
  });
}

/** Проверка тела запроса маршрута; null — всё в порядке. */
export function bankAiRequestError(body: unknown): string | null {
  const b = body as Partial<BankAiRequest> | null;
  if (!b || typeof b !== "object") return "body";
  if (typeof b.examId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.examId)) return "examId";
  if (b.mode !== "parse" && b.mode !== "answers") return "mode";
  if (typeof b.jobStart !== "boolean") return "jobStart";
  if (typeof b.jobSize !== "number" || !Number.isInteger(b.jobSize) || b.jobSize < 1) return "jobSize";
  if (b.jobSize > BANK_AI_JOB_SANITY) return "jobSize";
  if (b.mode === "parse") {
    if (typeof b.text !== "string" || !b.text.trim() || b.text.length > BANK_AI_TEXT_CHUNK * 1.5)
      return "text";
    return null;
  }
  const qs = b.questions;
  if (!Array.isArray(qs) || !qs.length || qs.length > BANK_AI_BATCH) return "questions";
  for (const q of qs) {
    if (!q || typeof q.text !== "string" || !q.text.trim() || q.text.length > BANK_LIMITS.text)
      return "questions";
    if (
      !Array.isArray(q.options) ||
      q.options.length < BANK_LIMITS.minOptions ||
      q.options.length > BANK_LIMITS.maxOptions ||
      q.options.some((o) => typeof o !== "string" || o.length > BANK_LIMITS.option)
    )
      return "questions";
  }
  return null;
}
