import "server-only";

import { after } from "next/server";
import type { Role } from "@/lib/supabase/home";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { afterAiUsage } from "@/lib/telegram-notify/alerts";
import type { GeminiAttempt, GeminiTrace } from "./server";
import { GenerateTestError } from "./test-generator";

export type AiFeature = "blink" | "generate-test" | "blink-memory" | "exam-bank";

/** Контекст задачи материалов экзамена: режим и размер пачки, без текстов. */
export type ExamBankContext = {
  source: "exam_bank";
  mode: "parse" | "answers";
  items: number;
  job_start: boolean;
};

/**
 * Источники контекста вопроса Blink — колонка ai_usage.context (миграция
 * 20261127120000_ai_usage_context): только флаги и счётчики, без текстов.
 */
export type AiContextFlags = {
  /** «Данные студента / преподавателя» и список дисциплин ушли в модель */
  platform_data: boolean;
  /** Сообщений истории диалога в запросе (до BLINK_MAX_HISTORY - 1) */
  history_n: number;
  /** Вложений этого сообщения */
  attachments_n: number;
  /** Прежних вложений диалога */
  earlier_n: number;
  /** Память Blink: on — включена, off — выключена, none — нет в базе */
  memory: "on" | "off" | "none";
  memory_n: number;
  /** Короткое продолжение («да», «ещё») — с подсказкой темы */
  continuation: boolean;
  strict: boolean;
};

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

/** Тип неудачной попытки → статус журнала: 429 — quota_429, 500/503 и таймаут — overloaded. */
const attemptStatus = (a: GeminiAttempt): AiUsageStatus =>
  a.kind === "quota" ? "quota_429" : "overloaded";

/**
 * Обработанные ошибки вызова — попытки, после которых ответила следующая
 * модель или повтор (при неудаче всего вызова последняя попытка — это сама
 * строка вызова). Каждая — своя строка журнала: тип и модель, чтобы панель
 * показывала реальные отказы моделей, а не только итог.
 */
export function handledAttempts(
  status: AiUsageStatus,
  trace: GeminiTrace,
): { model: string; status: AiUsageStatus; latencyMs: number }[] {
  const answered =
    status === "ok" || status === "fallback" || status === "blocked";
  const handled = answered ? trace.attempts : trace.attempts.slice(0, -1);
  return handled.map((a) => ({
    model: a.model,
    status: attemptStatus(a),
    latencyMs: a.ms,
  }));
}

/**
 * Строка в ai_usage — после ответа (after), секретным ключом: клиенту таблица
 * закрыта. Без пользователя и текстов: учреждение (фильтр панели), роль,
 * функция, модель, статус, задержка, длины и число ответов 429. Отказ
 * «перегружен» без запроса (все модели на паузе после 429) — тоже строка,
 * model = null. Плюс по строке на обработанную ошибку (handledAttempts:
 * fallback_used = true, длины и http_429 — 0, их считает строка вызова).
 * Сбой записи не влияет на ответ.
 */
export function logAiUsage(entry: {
  institutionId: string;
  role: Role;
  feature: AiFeature;
  status: AiUsageStatus;
  trace: GeminiTrace;
  startedAt: number;
  /** Источники контекста (Blink); без колонки — запись без них */
  context?: AiContextFlags | ExamBankContext;
}) {
  if (!isSupabaseConfigured || !process.env.SUPABASE_SECRET_KEY) return;
  const latency = Math.max(0, Date.now() - entry.startedAt);
  after(async () => {
    try {
      const base = {
        institution_id: entry.institutionId,
        role: entry.role,
        feature: entry.feature,
      };
      const rows = (withContext: boolean) => [
        {
          ...base,
          ...(withContext && entry.context ? { context: entry.context } : {}),
          model: entry.trace.model,
          fallback_used: entry.trace.fallbackUsed,
          status: entry.status,
          latency_ms: latency,
          input_chars: entry.trace.inputChars,
          output_chars: entry.trace.outputChars,
          http_429: entry.trace.http429,
        },
        ...handledAttempts(entry.status, entry.trace).map((a) => ({
          ...base,
          model: a.model,
          fallback_used: true,
          status: a.status,
          latency_ms: Math.max(0, Math.round(a.latencyMs)),
          input_chars: 0,
          output_chars: 0,
          http_429: 0,
        })),
      ];
      const admin = createAdminClient();
      let { error } = await admin.from("ai_usage").insert(rows(true));
      // Колонки context ещё нет (код раньше миграции) — без неё
      if (error && entry.context && /PGRST204|42703/.test(error.code ?? ""))
        ({ error } = await admin.from("ai_usage").insert(rows(false)));
      if (error) console.warn("[ai/usage]", error.message);
      // «Telegram-дежурный»: доля ошибок ИИ за 15 мин (без бота — ничего)
      else await afterAiUsage(admin);
    } catch (e) {
      console.warn("[ai/usage]", (e as Error).message);
    }
  });
}
