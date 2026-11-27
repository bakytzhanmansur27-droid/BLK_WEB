import "server-only";

/**
 * Ключи и пояснения вопросов банка для Blink («Спроси меня как на
 * экзамене», «Разбери ошибки»). Студенту таблицы банка закрыты (RLS), поэтому
 * сервер читает их секретным ключом — только после того, как экзамен и его
 * опубликованный пул отдала база под сессией студента (platform-server.ts),
 * и только выбранные вопросы (ошибки студента и до 12 для опроса —
 * blinkBankSelection), не весь банк. В браузер ключи не уходят: только в
 * <context> модели, которой запрещено показывать ключ до ответа.
 */
import type { BankKey } from "@/lib/blink/exams-context";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";

export async function loadBankKeys(
  institutionId: string,
  examId: string,
  questionIds: string[],
): Promise<Record<string, BankKey>> {
  const ids = [...new Set(questionIds)].slice(0, 30);
  if (!ids.length || !process.env.SUPABASE_SECRET_KEY) return {};
  try {
    const admin = createAdminClient();
    const { data: bank, error: bankError } = await admin
      .from("exam_banks")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("exam_id", examId)
      .eq("status", "published")
      .maybeSingle();
    if (bankError || !bank) {
      if (bankError) logError("blink: bank keys", bankError);
      return {};
    }
    const { data, error } = await admin
      .from("exam_bank_questions")
      .select("id, correct, explanation")
      .eq("institution_id", institutionId)
      .eq("bank_id", bank.id)
      .in("id", ids);
    if (error) {
      logError("blink: bank keys", error);
      return {};
    }
    const out: Record<string, BankKey> = {};
    for (const r of (data ?? []) as { id: string; correct: number | null; explanation: string }[])
      if (r.correct !== null) out[r.id] = { correct: r.correct, explanation: r.explanation ?? "" };
    return out;
  } catch (e) {
    logError("blink: bank keys", e);
    return {};
  }
}
