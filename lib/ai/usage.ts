import "server-only";

import { after } from "next/server";
import type { Role } from "@/lib/supabase/home";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { GeminiTrace } from "./server";
import { GenerateTestError } from "./test-generator";

export type AiFeature = "blink" | "generate-test" | "blink-memory";

/**
 * Итог вызова — колонка ai_usage.status (check — миграция
 * 20261104120000_ai_fallback): ok — ответила основная модель, fallback —
 * запасная; quota_429 / overloaded — не ответила ни одна (последняя — 429
 * или 500/503/таймаут), пользователю — «ИИ сейчас перегружен»; limit —
 * прежние строки с 429 (новых нет).
 */
export type AiUsageStatus =
  | "ok"
  | "fallback"
  | "quota_429"
  | "overloaded"
  | "limit"
  | "network"
  | "unavailable"
  | "blocked"
  | "bad_response";

/** Ответ получен: от основной модели — ok, от запасной — fallback. */
export const answeredStatus = (trace: GeminiTrace): AiUsageStatus =>
  trace.fallbackUsed ? "fallback" : "ok";

/** Статус по ошибке вызова. */
export function aiUsageStatus(e: unknown, trace: GeminiTrace): AiUsageStatus {
  if (e instanceof GenerateTestError && e.code === "overloaded")
    return trace.failure === "quota" ? "quota_429" : "overloaded";
  if (trace.httpStatus === 500 || trace.httpStatus === 503) return "overloaded";
  if (!(e instanceof GenerateTestError)) return "network";
  switch (e.code) {
    case "limit":
    case "unavailable":
    case "blocked":
    case "bad_response":
      return e.code;
    default:
      return "network";
  }
}

/**
 * Строка в ai_usage — после ответа (after), секретным ключом: клиенту таблица
 * закрыта. Без пользователя и текстов: учреждение (фильтр панели), роль,
 * функция, модель, статус, задержка, длины и число ответов 429. Отказ
 * «перегружен» без запроса (все модели на паузе после 429) — тоже строка,
 * model = null. Сбой записи не влияет на ответ.
 */
export function logAiUsage(entry: {
  institutionId: string;
  role: Role;
  feature: AiFeature;
  status: AiUsageStatus;
  trace: GeminiTrace;
  startedAt: number;
}) {
  if (!isSupabaseConfigured || !process.env.SUPABASE_SECRET_KEY) return;
  const latency = Math.max(0, Date.now() - entry.startedAt);
  after(async () => {
    try {
      const { error } = await createAdminClient().from("ai_usage").insert({
        institution_id: entry.institutionId,
        role: entry.role,
        feature: entry.feature,
        model: entry.trace.model,
        fallback_used: entry.trace.fallbackUsed,
        status: entry.status,
        latency_ms: latency,
        input_chars: entry.trace.inputChars,
        output_chars: entry.trace.outputChars,
        http_429: entry.trace.http429,
      });
      if (error) console.warn("[ai/usage]", error.message);
    } catch (e) {
      console.warn("[ai/usage]", (e as Error).message);
    }
  });
}
