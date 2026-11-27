import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";

/**
 * Лимиты ИИ — в базе (RPC take_ai_quota, миграция
 * 20261030120100_ai_quota), общие для всех инстансов Vercel:
 *   blink      — студент 30 в час и 100 за сутки, преподаватель 60 / 200,
 *                не чаще раза в BLINK_COOLDOWN_SEC = 3 с;
 *   generate   — не чаще раза в GENERATE_COOLDOWN_SEC = 10 с;
 *   regenerate — не чаще раза в REGENERATE_COOLDOWN_SEC = 3 с;
 *   exam-bank  — ИИ-задача материалов экзамена: 10 в час (преподаватель, админ);
 *   exam-bank-batch — пачка такой задачи: 150 в час (миграция 20261130120000).
 * Удачная проверка сразу записывает вызов; превышение — ответ без Gemini.
 */
export type AiQuotaFeature =
  | "blink"
  | "generate"
  | "regenerate"
  | "exam-bank"
  | "exam-bank-batch";

export type AiQuota =
  | { ok: true }
  | {
      ok: false;
      reason: "cooldown" | "hour" | "day" | "error";
      /** Через сколько секунд можно снова */
      retryAfter: number;
    };

export async function takeAiQuota(
  supabase: SupabaseClient,
  feature: AiQuotaFeature,
): Promise<AiQuota> {
  const { data, error } = await supabase.rpc("take_ai_quota", {
    p_feature: feature,
  });
  if (error || !data) {
    logError("ai/quota", error);
    return { ok: false, reason: "error", retryAfter: 0 };
  }
  const q = data as { ok: boolean; reason?: string; retry_after?: number };
  if (q.ok) return { ok: true };
  const reason =
    q.reason === "hour" || q.reason === "day" ? q.reason : "cooldown";
  return { ok: false, reason, retryAfter: Math.max(1, q.retry_after ?? 1) };
}

/** «через 12 мин», «через 3 ч» — для текста о лимите. */
export function waitText(sec: number) {
  if (sec < 60) return `${sec} с`;
  if (sec < 3600) return `${Math.ceil(sec / 60)} мин`;
  return `${Math.ceil(sec / 3600)} ч`;
}

/**
 * Вернуть вызов, списанный take_ai_quota, когда ИИ не ответил: ни основная,
 * ни запасная модель (429 / 503 / таймаут) — «перегружен», лимит
 * пользователя не тратится. RPC refund_ai_quota (миграция
 * 20261104120000_ai_fallback) — только секретным ключом: под сессией
 * пользователь вернул бы себе любой лимит. Удаляет последнюю запись функции
 * за 5 минут. Сбой — только в лог.
 */
export async function refundAiQuota(
  profileId: string,
  feature: AiQuotaFeature,
): Promise<void> {
  if (!process.env.SUPABASE_SECRET_KEY) return;
  try {
    const { error } = await createAdminClient().rpc("refund_ai_quota", {
      p_profile: profileId,
      p_feature: feature,
    });
    if (error) logError("ai/quota refund", error);
  } catch (e) {
    logError("ai/quota refund", e);
  }
}
