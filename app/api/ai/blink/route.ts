import { NextResponse } from "next/server";
import { takeAiQuota, waitText } from "@/lib/ai/quota";
import { geminiApiKey, newTrace } from "@/lib/ai/server";
import { aiUsageStatus, logAiUsage } from "@/lib/ai/usage";
import { GenerateTestError } from "@/lib/ai/test-generator";
import {
  BLINK_MAX_QUESTION,
  BLINK_MAX_SUBJECTS,
  type BlinkAiErrorCode,
  type BlinkAiResponse,
} from "@/lib/blink/ai";
import { blinkWithGemini } from "@/lib/blink/server";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";

/** Короткий ответ: бюджет Gemini — 25 с (BLINK_CALL). */
export const maxDuration = 30;

const error = (status: number, message: string, code: BlinkAiErrorCode) =>
  NextResponse.json<BlinkAiResponse>({ error: message, code }, { status });

type Supabase = Extract<
  Awaited<ReturnType<typeof requireRole>>,
  { ok: true }
>["supabase"];

/**
 * Идёт ли у студента тест: start_test вызван, результата нет, время не
 * вышло. tests по RLS студента — активные тесты его группы; остальное
 * проверяет test_attempt() (null — не начат или сдан, remaining_sec —
 * по часам сервера). null — проверить не удалось.
 */
async function testInProgress(supabase: Supabase): Promise<boolean | null> {
  const { data: tests, error: e } = await supabase
    .from("tests")
    .select("id")
    .eq("status", "active")
    .limit(50);
  if (e) {
    logError("blink: tests", e);
    return null;
  }
  const attempts = await Promise.all(
    (tests ?? []).map((t) => supabase.rpc("test_attempt", { p_test_id: t.id })),
  );
  if (attempts.some((a) => a.error)) {
    logError("blink: test_attempt", attempts.find((a) => a.error)?.error);
    return null;
  }
  return attempts.some(
    (a) =>
      ((a.data as { remaining_sec?: number } | null)?.remaining_sec ?? 0) > 0,
  );
}

/**
 * POST BlinkAiRequest — ответ Gemini на вопрос, который не распознал
 * локальный движок Blink. Студент или преподаватель; роль и язык — из
 * профиля. В модель уходят только вопрос, роль, язык и названия дисциплин.
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, ["student", "teacher"]);
  if (!auth.ok) return auth.response;
  const role = auth.role === "student" ? "student" : "teacher";

  const body = (await request.json().catch(() => null)) as {
    question?: unknown;
    subjects?: unknown;
  } | null;
  const subjects = body?.subjects;
  if (
    !body ||
    typeof body.question !== "string" ||
    !body.question.trim() ||
    body.question.length > BLINK_MAX_QUESTION * 2 ||
    !Array.isArray(subjects) ||
    subjects.length > BLINK_MAX_SUBJECTS * 2 ||
    subjects.some((s) => typeof s !== "string" || s.length > 200)
  )
    return error(400, "Неверный запрос", "invalid");

  const apiKey = geminiApiKey();
  if (!apiKey) return error(503, "ИИ не подключён", "unavailable");

  if (role === "student") {
    const busy = await testInProgress(auth.supabase);
    if (busy === null)
      return error(503, "Не удалось проверить тесты", "network");
    if (busy)
      return error(
        403,
        "Во время теста ИИ-помощник недоступен",
        "test_in_progress",
      );
  }

  // Лимит — в базе, до Gemini: превышение не тратит запрос к Google
  const quota = await takeAiQuota(auth.supabase, "blink");
  if (!quota.ok) {
    if (quota.reason === "error")
      return error(503, "Не удалось проверить лимит", "network");
    if (quota.reason === "cooldown")
      return error(429, `Подождите ${quota.retryAfter} с`, "cooldown");
    return error(
      429,
      quota.reason === "hour"
        ? `Лимит вопросов на час исчерпан — снова через ${waitText(quota.retryAfter)}`
        : `Лимит вопросов на сегодня исчерпан — снова через ${waitText(quota.retryAfter)}`,
      "limit",
    );
  }

  const { data: profile } = await auth.supabase
    .from("profiles")
    .select("settings")
    .eq("id", auth.userId)
    .maybeSingle();
  const settings = profile?.settings as { language?: unknown } | null;

  const trace = newTrace();
  const startedAt = Date.now();
  const log = (status: Parameters<typeof logAiUsage>[0]["status"]) =>
    logAiUsage({
      institutionId: auth.institutionId,
      role: auth.role,
      feature: "blink",
      status,
      trace,
      startedAt,
    });
  try {
    const text = await blinkWithGemini(
      {
        question: body.question.trim().slice(0, BLINK_MAX_QUESTION),
        role,
        language: settings?.language === "kk" ? "kk" : "ru",
        subjects: (subjects as string[])
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, BLINK_MAX_SUBJECTS),
      },
      apiKey,
      trace,
    );
    log("ok");
    return NextResponse.json<BlinkAiResponse>({ text });
  } catch (e) {
    log(aiUsageStatus(e, trace));
    // Ключ задан, но Google не отвечает или отказал — «Сейчас не могу
    // ответить» (unavailable здесь означал бы локальный ответ вместо ИИ)
    if (e instanceof GenerateTestError)
      return error(e.code === "limit" ? 429 : 502, e.message, "network");
    logError("blink: gemini", e);
    return error(500, "ИИ не ответил", "network");
  }
}
