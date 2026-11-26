import "server-only";

import {
  BLINK_MAX_OUTPUT_TOKENS,
  BLINK_SYSTEM,
  blinkContents,
  blinkContext,
  finalizeAnswer,
  type BlinkFiles,
  type BlinkTurn,
} from "@/lib/ai/blink-rules";
import {
  geminiFallbackModel,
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
 * названия своих дисциплин и разделы приложения. Правила — lib/ai/blink-rules.ts.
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
  /** Вложения сообщения (attachments-server.ts: loadAttachments) */
  files?: BlinkFiles;
};

/**
 * Порядок моделей Blink — обратный генерации тестов: первой идёт быстрая
 * GEMINI_FALLBACK_MODEL (flash-lite, ответ за 1,5–7 с; правила Blink — 23/23
 * в docs/blink-eval.md), GEMINI_MODEL (3.8-flash) — запасная: при 429 /
 * 503 / таймауте первой. Раньше каждый вопрос сначала ждал 3.8-flash до 15 с
 * (она почти не отвечала), и ответ приходил через 12–22 с.
 */
export const blinkModels = () => ({
  primary: geminiFallbackModel(),
  secondary: geminiModel(),
});

/** Короткий ответ — бюджет меньше, чем у теста (maxDuration маршрута 30 с). */
const BLINK_CALL: GeminiCall = {
  system: BLINK_SYSTEM,
  timeoutMs: 25_000,
  primaryBudgetMs: 15_000,
  retryMinLeftMs: 10_000,
  maxOutputTokens: BLINK_MAX_OUTPUT_TOKENS,
};

/**
 * С вложениями — дольше: модель читает фото и PDF (maxDuration маршрута 60 с).
 */
const BLINK_FILES_CALL: GeminiCall = {
  ...BLINK_CALL,
  timeoutMs: 50_000,
  primaryBudgetMs: 28_000,
};

export type BlinkAiResult = {
  text: string;
  /** Фильтр выхода заменил ответ на R2 (ai_usage.status = blocked) */
  blocked: boolean;
};

export async function blinkWithGemini(
  input: BlinkAiInput,
  apiKey: string,
  trace?: GeminiTrace,
  models = blinkModels(),
): Promise<BlinkAiResult> {
  const res = await requestGemini(
    blinkContents(
      input.question,
      input.history ?? [],
      blinkContext(
        input.role,
        input.language,
        input.subjects,
        input.shown,
      ),
      input.files,
    ),
    apiKey,
    models.primary,
    models.secondary,
    input.files?.files.length ? BLINK_FILES_CALL : BLINK_CALL,
    trace,
  );
  const answer = finalizeAnswer(
    res.text,
    res.finishReason,
    detectLanguage(input.question, input.language),
  );
  if (!answer.text)
    throw new GenerateTestError("ИИ вернул пустой ответ", "bad_response");
  return answer;
}
