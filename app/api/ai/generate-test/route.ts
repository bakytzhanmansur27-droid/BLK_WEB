import { NextResponse } from "next/server";
import {
  generateWithGemini,
  geminiApiKey,
  newTrace,
  regenerateWithGemini,
} from "@/lib/ai/server";
import { takeAiQuota } from "@/lib/ai/quota";
import {
  generateTestInputError,
  GenerateTestError,
  MAX_QUESTIONS,
  MAX_SOURCE_CHARS,
  type AiGenerateRequest,
  type GenerateTestInput,
} from "@/lib/ai/test-generator";
import { aiUsageStatus, logAiUsage } from "@/lib/ai/usage";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";

/** Ответ Gemini на 30 вопросов — до нескольких десятков секунд. */
export const maxDuration = 60;

const error = (
  status: number,
  message: string,
  code: GenerateTestError["code"],
  retryAfter?: number,
) => NextResponse.json({ error: message, code, retryAfter }, { status });

/** GET — подключён ли ИИ (только факт, без ключа). Клиент: getGenerator(). */
export async function GET(request: Request) {
  const auth = await requireRole(request, "teacher");
  if (!auth.ok) return auth.response;
  return NextResponse.json({ available: geminiApiKey() !== null });
}

/**
 * POST AiGenerateRequest — вопросы теста от Gemini. Только преподаватель и
 * только для своей группы × дисциплины (teaches_subject, как RLS тестов).
 * В модель уходят лишь текст материала, название дисциплины и параметры;
 * groupId/subjectId — только для проверки прав.
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, "teacher");
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as Partial<
    Record<keyof AiGenerateRequest | "current", unknown>
  > | null;
  const current = body?.current;
  if (
    !body ||
    typeof body.groupId !== "string" ||
    typeof body.subjectId !== "string" ||
    typeof body.sourceText !== "string" ||
    typeof body.subject !== "string" ||
    (body.mode !== "generate" && body.mode !== "regenerate") ||
    body.sourceText.length > MAX_SOURCE_CHARS * 2 ||
    (body.mode === "regenerate" &&
      (!Array.isArray(current) ||
        current.length > MAX_QUESTIONS * 2 ||
        current.some((t) => typeof t !== "string" || t.length > 2000)))
  )
    return error(400, "Неверный запрос", "invalid");

  const input: GenerateTestInput = {
    sourceText: body.sourceText.slice(0, MAX_SOURCE_CHARS),
    subject: body.subject.slice(0, 200),
    count: Number(body.count),
    difficulty: body.difficulty as GenerateTestInput["difficulty"],
    language: body.language as GenerateTestInput["language"],
    type: body.type as GenerateTestInput["type"],
  };
  const invalid = generateTestInputError(input);
  if (invalid) return error(400, invalid, "invalid");

  const { data: teaches } = await auth.supabase.rpc("teaches_subject", {
    p_group_id: body.groupId,
    p_subject_id: body.subjectId,
  });
  if (teaches !== true)
    return error(
      403,
      "Вы не ведёте эту дисциплину у выбранной группы",
      "forbidden",
    );

  const apiKey = geminiApiKey();
  if (!apiKey) return error(503, "ИИ не подключён на сервере", "unavailable");

  // Лимит — в базе (общий для всех инстансов), до вызова Gemini
  const quota = await takeAiQuota(auth.supabase, body.mode);
  if (!quota.ok) {
    if (quota.reason === "error")
      return error(503, "Не удалось проверить лимит — попробуйте ещё раз", "network");
    return error(
      429,
      `Подождите ${quota.retryAfter} с перед следующей генерацией`,
      "cooldown",
      quota.retryAfter,
    );
  }

  const trace = newTrace();
  const startedAt = Date.now();
  const log = (status: Parameters<typeof logAiUsage>[0]["status"]) =>
    logAiUsage({
      institutionId: auth.institutionId,
      role: auth.role,
      feature: "generate-test",
      status,
      trace,
      startedAt,
    });
  try {
    if (body.mode === "regenerate") {
      const question = await regenerateWithGemini(
        input,
        current as string[],
        apiKey,
        trace,
      );
      log("ok");
      return NextResponse.json({ question });
    }
    const result = await generateWithGemini(input, apiKey, trace);
    log("ok");
    return NextResponse.json(result);
  } catch (e) {
    log(aiUsageStatus(e, trace));
    if (e instanceof GenerateTestError)
      return error(
        e.code === "limit" ? 429 : e.code === "unavailable" ? 503 : 502,
        e.message,
        e.code,
      );
    logError("ai/generate-test", e);
    return error(
      502,
      "Не удалось сгенерировать тест — попробуйте ещё раз",
      "network",
    );
  }
}
