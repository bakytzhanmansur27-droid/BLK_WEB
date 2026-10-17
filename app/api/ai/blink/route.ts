import { NextResponse } from "next/server";
import type { BlinkTurn } from "@/lib/ai/blink-rules";
import { refundAiQuota, takeAiQuota } from "@/lib/ai/quota";
import {
  geminiApiKey,
  geminiFallbackModel,
  geminiModel,
  geminiOverloaded,
  newTrace,
} from "@/lib/ai/server";
import { aiUsageStatus, answeredStatus, logAiUsage } from "@/lib/ai/usage";
import { GenerateTestError } from "@/lib/ai/test-generator";
import {
  BLINK_MAX_SHOWN,
  BLINK_MAX_SHOWN_CHARS,
  BLINK_MAX_SUBJECTS,
  type BlinkAiErrorCode,
  type BlinkAiResponse,
} from "@/lib/blink/ai";
import {
  BLINK_MAX_QUESTION,
  REFUSALS,
  cooldownText,
  detectLanguage,
  limitText,
  overloadedText,
  testText,
} from "@/lib/blink/refusals";
import { blinkWithGemini } from "@/lib/blink/server";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";

/** Короткий ответ: бюджет Gemini — 25 с (BLINK_CALL). */
export const maxDuration = 30;

/** Сколько сообщений истории примем (в модель уйдут последние — blinkContents). */
const MAX_HISTORY_IN = 50;

const error = (status: number, message: string, code: BlinkAiErrorCode) =>
  NextResponse.json<BlinkAiResponse>({ error: message, code }, { status });

type Supabase = Extract<
  Awaited<ReturnType<typeof requireRole>>,
  { ok: true }
>["supabase"];

/**
 * Сколько минут осталось в идущем тесте студента: start_test вызван,
 * результата нет, время не вышло (0 — теста нет). tests по RLS студента —
 * активные тесты его группы; остальное проверяет test_attempt() (null — не
 * начат или сдан, remaining_sec — по часам сервера). null — проверить не удалось.
 */
async function testMinutesLeft(supabase: Supabase): Promise<number | null> {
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
  const sec = Math.max(
    0,
    ...attempts.map(
      (a) => (a.data as { remaining_sec?: number } | null)?.remaining_sec ?? 0,
    ),
  );
  return sec > 0 ? Math.ceil(sec / 60) : 0;
}

/** История из тела: только { role: user | assistant, text }, иначе null. */
function parseHistory(raw: unknown): BlinkTurn[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_HISTORY_IN) return null;
  const out: BlinkTurn[] = [];
  for (const t of raw) {
    const turn = t as { role?: unknown; text?: unknown } | null;
    if (
      !turn ||
      (turn.role !== "user" && turn.role !== "assistant") ||
      typeof turn.text !== "string" ||
      turn.text.length > BLINK_MAX_QUESTION * 4
    )
      return null;
    if (turn.text.trim()) out.push({ role: turn.role, text: turn.text.trim() });
  }
  return out;
}

/**
 * POST BlinkAiRequest — ответ Gemini на вопрос, который не распознал
 * локальный движок Blink. Студент или преподаватель; роль и язык — из
 * профиля. Без вызова ИИ: длина > BLINK_MAX_QUESTION — R6, идёт тест — R5,
 * лимит — R4 (шаблоны — lib/blink/refusals.ts). В модель уходят только
 * вопрос, история диалога с ИИ, роль, язык, названия дисциплин и разделы.
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, ["student", "teacher"]);
  if (!auth.ok) return auth.response;
  const role = auth.role === "student" ? "student" : "teacher";

  const body = (await request.json().catch(() => null)) as {
    question?: unknown;
    subjects?: unknown;
    history?: unknown;
    shown?: unknown;
  } | null;
  const subjects = body?.subjects;
  const shown = body?.shown ?? [];
  const history = parseHistory(body?.history);
  if (
    !body ||
    typeof body.question !== "string" ||
    !body.question.trim() ||
    !Array.isArray(subjects) ||
    subjects.length > BLINK_MAX_SUBJECTS * 2 ||
    subjects.some((s) => typeof s !== "string" || s.length > 200) ||
    !Array.isArray(shown) ||
    shown.length > BLINK_MAX_SHOWN ||
    shown.some(
      (s) => typeof s !== "string" || s.length > BLINK_MAX_SHOWN_CHARS,
    ) ||
    !history
  )
    return error(400, "Неверный запрос", "invalid");
  const question = body.question.trim();

  const { data: profile } = await auth.supabase
    .from("profiles")
    .select("settings")
    .eq("id", auth.userId)
    .maybeSingle();
  const settings = profile?.settings as { language?: unknown } | null;
  const language = settings?.language === "kk" ? "kk" : "ru";
  const lang = detectLanguage(question, language);

  // R6 — до всего остального: длинное сообщение не тратит лимит
  if (question.length > BLINK_MAX_QUESTION)
    return error(413, REFUSALS.R6[lang], "too_long");

  const apiKey = geminiApiKey();
  if (!apiKey) return error(503, "ИИ не подключён", "unavailable");

  if (role === "student") {
    const minutes = await testMinutesLeft(auth.supabase);
    if (minutes === null)
      return error(503, "Не удалось проверить тесты", "network");
    if (minutes > 0)
      return error(403, testText(lang, minutes), "test_in_progress");
  }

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

  // Обе модели на паузе после 429 — «перегружен» сразу: без запроса к
  // Google и без списания лимита пользователя
  if (geminiOverloaded(geminiModel(), geminiFallbackModel())) {
    trace.failure = "quota";
    log("quota_429");
    return error(503, overloadedText(lang), "overloaded");
  }

  // Лимит — в базе, до Gemini: превышение не тратит запрос к Google
  const quota = await takeAiQuota(auth.supabase, "blink");
  if (!quota.ok) {
    if (quota.reason === "error")
      return error(503, "Не удалось проверить лимит", "network");
    if (quota.reason === "cooldown")
      return error(429, cooldownText(lang), "cooldown");
    return error(429, limitText(lang, quota.retryAfter), "limit");
  }

  try {
    const answer = await blinkWithGemini(
      {
        question,
        role,
        language,
        subjects: (subjects as string[])
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, BLINK_MAX_SUBJECTS),
        history,
        shown: (shown as string[]).map((s) => s.trim()).filter(Boolean),
      },
      apiKey,
      trace,
    );
    // Фильтр выхода заменил ответ на R2 — в журнале blocked
    log(answer.blocked ? "blocked" : answeredStatus(trace));
    return NextResponse.json<BlinkAiResponse>({ text: answer.text });
  } catch (e) {
    log(aiUsageStatus(e, trace));
    // Ни одна модель не ответила (429 / 503 / таймаут) — лимит вернуть
    if (e instanceof GenerateTestError && e.code === "overloaded") {
      await refundAiQuota(auth.userId, "blink");
      return error(503, overloadedText(lang), "overloaded");
    }
    // Ключ задан, но Google отказал — «Сейчас не могу ответить»
    // (unavailable здесь означал бы локальный ответ вместо ИИ)
    if (e instanceof GenerateTestError) return error(502, e.message, "network");
    logError("blink: gemini", e);
    return error(502, "ИИ не ответил", "network");
  }
}
