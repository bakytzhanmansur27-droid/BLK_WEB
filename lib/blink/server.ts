import "server-only";

import {
  BLINK_DEEP_OUTPUT_TOKENS,
  BLINK_MAX_OUTPUT_TOKENS,
  MAX_ANSWER_CHARS,
  MAX_DEEP_ANSWER_CHARS,
  blinkContents,
  blinkContext,
  blinkSystem,
  checkOutput,
  finalizeAnswer,
  plainAnswer,
  type BlinkFiles,
  type BlinkTurn,
} from "@/lib/ai/blink-rules";
import {
  geminiFallbackModel,
  geminiLiteFallbackModel,
  geminiModel,
  requestGemini,
  type GeminiCall,
  type GeminiTrace,
} from "@/lib/ai/server";
import { GenerateTestError } from "@/lib/ai/test-generator";
import { detectLanguage, type BlinkLang } from "./refusals";
import type { BlinkRole } from "./types";

/**
 * Blink на Gemini — то, что локальный движок не распознал. В модель уходят
 * только вопрос, последние сообщения диалога с ИИ, роль, язык интерфейса,
 * названия своих дисциплин, разделы приложения и вложения. Правила —
 * lib/ai/blink-rules.ts.
 */
export type BlinkAiInput = {
  question: string;
  role: BlinkRole;
  /** Язык интерфейса (profiles.settings.language) */
  language: BlinkLang;
  subjects: string[];
  history?: BlinkTurn[];
  /** Названия с последних карточек (shownCards) */
  shown?: string[];
  /** Вложения сообщения или последние вложения диалога (loadAttachments) */
  files?: BlinkFiles;
  /** Строгий режим учреждения (institution_settings.blink_strict) */
  strict?: boolean;
  /**
   * Память Blink: факты пользователя (null — выключена им или учреждением,
   * undefined — не поддерживается базой)
   */
  memory?: string[] | null;
  /**
   * Данные платформы о самом пользователе (расписание, оценки, задания,
   * модули, посещаемость — platform-context.ts); null — нет
   */
  platform?: string | null;
};

/**
 * Режим ответа: quick — обычный вопрос без вложений, в том числе по данным
 * платформы («на завтра надо подготовиться», «оценки по философии»): сразу
 * быстрая модель, первый символ за 1–4 с. deep — только вложения, явный
 * разбор (реши, разбери, код, лаба, домашка, подробно) или длинный вопрос:
 * сильная модель и больше места под ответ.
 */
export type BlinkMode = "quick" | "deep";

const DEEP_WORDS =
  /разбер|разбор|подробн|домашк|задач[уиае]|лаб|реши|решени|код|програм|отлад|талда|есеп|зертхана|solve|homework|exercise|debug|code|lab\b/i;

export function blinkMode(input: Pick<BlinkAiInput, "question" | "files">): BlinkMode {
  if (input.files?.files.length) return "deep";
  if (input.question.length > 280) return "deep";
  return DEEP_WORDS.test(input.question) ? "deep" : "quick";
}

/**
 * Модели Blink — единственное место выбора. quick: цепочка лёгких моделей —
 * GEMINI_FALLBACK_MODEL (flash-lite 3.5, 1,5–7 с), затем
 * GEMINI_LITE_FALLBACK_MODEL (flash-lite 3.1): у каждой свой лимит
 * бесплатного ключа. deep: первой GEMINI_MODEL (flash) — лучше читает фото,
 * PDF и код и держит длинный разбор, затем те же лёгкие. 429 / 503 — один
 * короткий повтор (SHORT_RETRY_MAX_MS), затем следующая модель; таймаут —
 * сразу следующая (lib/ai/server.ts).
 */
export type BlinkModels = { primary: string; fallbacks: string[] };

export const blinkModels = (mode: BlinkMode = "quick"): BlinkModels =>
  mode === "deep"
    ? {
        primary: geminiModel(),
        fallbacks: [geminiFallbackModel(), geminiLiteFallbackModel()],
      }
    : { primary: geminiFallbackModel(), fallbacks: [geminiLiteFallbackModel()] };

/**
 * 429 / 503: один повтор той же модели, если Google просит подождать не
 * дольше стольких мс (retryDelay / Retry-After); дольше — следующая модель.
 */
export const SHORT_RETRY_MAX_MS = 3_000;

/** Короткий ответ (maxDuration маршрута 60 с). */
const QUICK_CALL: Omit<GeminiCall, "system"> = {
  timeoutMs: 25_000,
  // У каждой модели цепочки, кроме последней
  primaryBudgetMs: 10_000,
  retryMinLeftMs: 10_000,
  maxOutputTokens: BLINK_MAX_OUTPUT_TOKENS,
  shortRetryMaxMs: SHORT_RETRY_MAX_MS,
};

/**
 * Разбор: модель читает фото и PDF и пишет подробно. Бюджет первой модели —
 * до первого байта ответа (стриминг), дальше — общий.
 */
const DEEP_CALL: Omit<GeminiCall, "system"> = {
  timeoutMs: 55_000,
  // Бюджет основной модели до первого символа: 8 с (было 25, затем 15 —
  // 3.8-flash в замерах не отвечала: таймаут, 429, 503;
  // docs/perf/blink-models-*.json). Не успела — запасная, и 5 минут
  // (SLOW_PAUSE_SEC в lib/ai/server.ts) основная первой не ставится
  primaryBudgetMs: 8_000,
  retryMinLeftMs: 6_000,
  maxOutputTokens: BLINK_DEEP_OUTPUT_TOKENS,
  shortRetryMaxMs: SHORT_RETRY_MAX_MS,
};

export type BlinkAiResult = {
  text: string;
  /** Фильтр выхода заменил ответ на R2 (ai_usage.status = blocked) */
  blocked: boolean;
  mode: BlinkMode;
};

/** Столько символов в конце ответа не показываем до проверки целиком (телефон, email). */
const STREAM_HOLD = 32;

export async function blinkWithGemini(
  input: BlinkAiInput,
  apiKey: string,
  trace?: GeminiTrace,
  models?: BlinkModels,
  /**
   * Стриминг: проверенный текст ответа на данный момент. Фильтр выхода
   * (checkOutput) — на каждом шаге; не прошёл — дальше ничего не
   * показывается, итог — R2. Последние STREAM_HOLD символов ждут проверки.
   */
  onText?: (safeTextSoFar: string) => void,
): Promise<BlinkAiResult> {
  const mode = blinkMode(input);
  const chosen = models ?? blinkModels(mode);
  const lang = detectLanguage(input.question, input.language);
  let stopped = false;
  let shown = 0;
  const stream = onText
    ? (raw: string) => {
        if (stopped) return;
        const text = plainAnswer(raw);
        if (!checkOutput(text).ok) {
          stopped = true;
          return;
        }
        const safe = text.slice(0, Math.max(0, text.length - STREAM_HOLD));
        if (safe.length > shown) {
          shown = safe.length;
          onText(safe);
        }
      }
    : undefined;
  const res = await requestGemini(
    blinkContents(
      input.question,
      input.history ?? [],
      blinkContext(
        input.role,
        input.language,
        input.subjects,
        input.shown,
        input.memory,
        input.platform,
      ),
      input.files,
      // Язык сообщения не совпал с интерфейсом — модель сказать явно
      lang !== input.language ? lang : undefined,
    ),
    apiKey,
    chosen.primary,
    chosen.fallbacks,
    {
      system: blinkSystem({ strict: !!input.strict }),
      ...(mode === "deep" ? DEEP_CALL : QUICK_CALL),
    },
    trace,
    stream,
  );
  const answer = finalizeAnswer(
    res.text,
    res.finishReason === "INTERRUPTED" ? "MAX_TOKENS" : res.finishReason,
    lang,
    mode === "deep" ? MAX_DEEP_ANSWER_CHARS : MAX_ANSWER_CHARS,
  );
  if (!answer.text)
    throw new GenerateTestError("ИИ вернул пустой ответ", "bad_response");
  return { ...answer, mode };
}
