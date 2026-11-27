import { NextResponse } from "next/server";
import { geminiApiKey, geminiOverloaded, newTrace } from "@/lib/ai/server";
import {
  refundAiQuota,
  takeAiQuota,
  takeBankAiDaily,
  type AiQuotaFeature,
} from "@/lib/ai/quota";
import { aiUsageStatus, answeredStatus, logAiUsage } from "@/lib/ai/usage";
import { GenerateTestError } from "@/lib/ai/test-generator";
import { blinkModels } from "@/lib/blink/server";
import {
  BankAiError,
  bankAiRequestError,
  estimateQuestions,
  type BankAiErrorCode,
  type BankAiRequest,
} from "@/lib/exams/bank-ai";
import { answersWithGemini, parseWithGemini } from "@/lib/exams/bank-ai-server";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";

/** Пачка до 20 вопросов — до нескольких десятков секунд. */
export const maxDuration = 60;

const error = (
  status: number,
  message: string,
  code: BankAiErrorCode,
  retryAfter?: number,
  extra?: Record<string, unknown>,
) => NextResponse.json({ error: message, code, retryAfter, ...extra }, { status });

/** GET — подключён ли ИИ (только факт, без ключа). */
export async function GET(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, ["teacher", "admin"]);
  if (!auth.ok) return auth.response;
  return NextResponse.json({ available: geminiApiKey() !== null });
}

/**
 * POST BankAiRequest — одна пачка ИИ-задачи материалов экзамена («Умный
 * разбор» или «Найти ответы»). Только преподаватель экзамена или админ
 * учреждения (exam_bank_editor под сессией). Лимиты — в базе: задача
 * (jobStart) — BANK_AI_JOBS_PER_HOUR, пачка — BANK_AI_BATCHES_PER_HOUR на
 * пользователя; вопросы — дневной лимит учреждения (ai_daily_question_limit,
 * takeBankAiDaily — секретным ключом после проверки прав). Ни одна модель не
 * ответила — «перегружен», лимиты возвращаются. В ответе — remaining
 * (осталось сегодня, null — лимита нет). Запись в ai_usage — feature
 * exam-bank, context.source = exam_bank.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, ["teacher", "admin"]);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as BankAiRequest | null;
  if (bankAiRequestError(body) || !body)
    return error(400, tr("common.exam_bank.ai_invalid"), "invalid");

  const { data: editor, error: editorError } = await auth.supabase.rpc(
    "exam_bank_editor",
    { p_exam: body.examId },
  );
  if (editorError) logError("ai/exam-bank editor", editorError);
  if (editor !== true)
    return error(403, tr("common.exam_bank.ai_forbidden"), "forbidden");

  const apiKey = geminiApiKey();
  if (!apiKey) return error(503, tr("common.exam_bank.ai_unavailable"), "unavailable");

  const trace = newTrace();
  const startedAt = Date.now();
  const items = body.mode === "parse" ? 1 : (body.questions?.length ?? 0);
  const log = (status: Parameters<typeof logAiUsage>[0]["status"]) =>
    logAiUsage({
      institutionId: auth.institutionId,
      role: auth.role,
      feature: "exam-bank",
      status,
      trace,
      startedAt,
      context: { source: "exam_bank", mode: body.mode, items, job_start: body.jobStart },
    });
  const overloaded = () => error(503, tr("common.exam_bank.ai_overloaded"), "overloaded");

  const { primary, fallbacks } = blinkModels("quick");
  if (geminiOverloaded(primary, ...fallbacks)) {
    trace.failure = "quota";
    log("quota_429");
    return overloaded();
  }

  // Лимиты — до вызова модели: задача (первая пачка), затем пачка
  const taken: AiQuotaFeature[] = [];
  for (const feature of (body.jobStart
    ? ["exam-bank", "exam-bank-batch"]
    : ["exam-bank-batch"]) as AiQuotaFeature[]) {
    const quota = await takeAiQuota(auth.supabase, feature);
    if (!quota.ok) {
      for (const f of taken) await refundAiQuota(auth.userId, f);
      if (quota.reason === "error")
        return error(503, tr("common.exam_bank.ai_quota_error"), "network");
      return error(
        429,
        quota.reason === "cooldown"
          ? tr("common.exam_bank.ai_cooldown", { sec: quota.retryAfter })
          : tr("common.exam_bank.ai_limit", { min: Math.ceil(quota.retryAfter / 60) }),
        quota.reason === "cooldown" ? "cooldown" : "limit",
        quota.retryAfter,
      );
    }
    taken.push(feature);
  }

  // Дневной лимит учреждения — по числу вопросов пачки
  const daily = await takeBankAiDaily(
    auth.userId,
    body.mode === "parse" ? estimateQuestions(body.text!) : items,
  );
  if (!daily.ok) {
    for (const f of taken) await refundAiQuota(auth.userId, f);
    if ("error" in daily) return error(503, tr("common.exam_bank.ai_quota_error"), "network");
    return error(
      429,
      tr("common.exam_bank.ai_daily_limit", { n: daily.limit }),
      "daily_limit",
      undefined,
      { remaining: daily.remaining },
    );
  }
  if (daily.remaining !== null) taken.push("exam-bank-questions");
  const remaining = daily.remaining;

  try {
    if (body.mode === "parse") {
      const questions = await parseWithGemini(body.text!, apiKey, trace);
      log(answeredStatus(trace));
      return NextResponse.json({ mode: "parse", questions, remaining });
    }
    const answers = await answersWithGemini(body.questions!, apiKey, trace);
    log(answeredStatus(trace));
    return NextResponse.json({ mode: "answers", answers, remaining });
  } catch (e) {
    if (e instanceof BankAiError) {
      log("bad_response");
      return error(502, tr("common.exam_bank.ai_bad_response"), "bad_response");
    }
    log(aiUsageStatus(e, trace));
    if (e instanceof GenerateTestError && e.code === "overloaded") {
      for (const f of taken) await refundAiQuota(auth.userId, f);
      return overloaded();
    }
    if (e instanceof GenerateTestError && e.code === "limit") return overloaded();
    if (!(e instanceof GenerateTestError)) logError("ai/exam-bank", e);
    return error(502, tr("common.exam_bank.ai_network"), "network");
  }
}
