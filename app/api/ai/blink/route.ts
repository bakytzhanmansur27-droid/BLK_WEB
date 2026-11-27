import { after, NextResponse } from "next/server";
import type { BlinkTurn } from "@/lib/ai/blink-rules";
import { refundAiQuota, takeAiQuota } from "@/lib/ai/quota";
import { geminiApiKey, geminiOverloaded, newTrace } from "@/lib/ai/server";
import { aiUsageStatus, answeredStatus, logAiUsage } from "@/lib/ai/usage";
import { GenerateTestError } from "@/lib/ai/test-generator";
import {
  BLINK_MAX_SHOWN,
  BLINK_MAX_SHOWN_CHARS,
  BLINK_MAX_SUBJECTS,
  type BlinkAiErrorCode,
  type BlinkAiResponse,
  type BlinkStreamEvent,
} from "@/lib/blink/ai";
import {
  BLINK_MAX_HISTORY,
  BLINK_MAX_QUESTION,
  REFUSALS,
  contextErrorText,
  cooldownText,
  detectLanguage,
  exceptionText,
  sessionExpiredText,
  limitText,
  overloadedText,
  testText,
} from "@/lib/blink/refusals";
import {
  blinkMode,
  blinkModels,
  blinkWithGemini,
  type BlinkAiInput,
} from "@/lib/blink/server";
import {
  BLINK_ATTACH_MAX,
  aboutFiles,
  isOwnAttachmentPath,
} from "@/lib/blink/attachments";
import {
  AttachmentError,
  loadAttachments,
  removeOldAttachments,
  type LoadedAttachments,
} from "@/lib/blink/attachments-server";
import {
  loadMemory,
  memoryDue,
  rememberExchange,
  type MemoryState,
} from "@/lib/blink/memory-server";
import { buildPlatformContext } from "@/lib/blink/platform-server";
import { isContinuation } from "@/lib/blink/continuation";
import { needsExamData, needsPlatformData } from "@/lib/blink/context-use";
import type { AiContextFlags } from "@/lib/ai/usage";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";
import { enterRequestLocale, requestLocale } from "@/lib/i18n/server";

/**
 * Короткий ответ: бюджет Gemini — 25 с (BLINK_CALL); с вложениями — 50 с
 * (BLINK_FILES_CALL) и скачивание файлов из Storage.
 */
export const maxDuration = 60;

/** Сколько сообщений истории примем (в модель уйдут последние — blinkContents). */
const MAX_HISTORY_IN = 50;

/**
 * Ответ без модели — ранний выход или сбой: код причины (auth, limit,
 * cooldown, disabled, context, exception, …) и строка в журнале сервера
 * (только код, статус и место — без вопроса, пользователя и текстов).
 */
function error(status: number, message: string, code: BlinkAiErrorCode) {
  console.warn("[blink: exit]", { code, status });
  return NextResponse.json<BlinkAiResponse>(
    { error: message, code },
    { status },
  );
}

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
 * Вложения из тела: не больше BLINK_ATTACH_MAX, только пути своей папки
 * ({institution_id}/{uid}/<uuid>.<ext> — учреждение и uid из сессии).
 * null — неверный запрос.
 */
function parseAttachments(
  raw: unknown,
  institutionId: string | null,
  uid: string,
): { path: string; name: string }[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > BLINK_ATTACH_MAX) return null;
  const out: { path: string; name: string }[] = [];
  for (const a of raw) {
    const file = a as { path?: unknown; name?: unknown } | null;
    if (
      !file ||
      typeof file.path !== "string" ||
      typeof file.name !== "string" ||
      file.name.length > 255 ||
      !isOwnAttachmentPath(file.path, institutionId, uid) ||
      out.some((f) => f.path === file.path)
    )
      return null;
    out.push({ path: file.path, name: file.name });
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
  enterRequestLocale(request);
  try {
    return await answerQuestion(request);
  } catch (e) {
    // Непредвиденное — код exception, не «Сейчас не могу ответить»
    logError("blink: exception", e);
    return error(500, exceptionText(requestLocale(request)), "exception");
  }
}

async function answerQuestion(request: Request) {
  const auth = await requireRole(request, ["student", "teacher"]);
  if (!auth.ok) {
    // Нет сессии (401: истекла, нужен код 2FA) или профиля / роли (403) —
    // код auth: клиент обновит сессию и повторит, иначе «Войти»
    const lang = requestLocale(request);
    const status = auth.response.status;
    const body = (await auth.response.json().catch(() => null)) as {
      error?: string;
    } | null;
    return error(
      status,
      status === 401
        ? sessionExpiredText(lang)
        : (body?.error ?? sessionExpiredText(lang)),
      "auth",
    );
  }
  const role = auth.role === "student" ? "student" : "teacher";

  const body = (await request.json().catch(() => null)) as {
    question?: unknown;
    subjects?: unknown;
    history?: unknown;
    shown?: unknown;
    attachments?: unknown;
    earlierAttachments?: unknown;
    stream?: unknown;
  } | null;
  const subjects = body?.subjects;
  const shown = body?.shown ?? [];
  const history = parseHistory(body?.history);
  const attachments = parseAttachments(
    body?.attachments,
    auth.institutionId,
    auth.userId,
  );
  // Прикреплённые раньше в диалоге: «на картинке», «это», «тут» — про них
  const earlier = parseAttachments(
    body?.earlierAttachments,
    auth.institutionId,
    auth.userId,
  );
  if (
    !body ||
    typeof body.question !== "string" ||
    !attachments ||
    !earlier ||
    // Без текста — только с файлами
    (!body.question.trim() && !attachments.length) ||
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
  const subjectList = (subjects as string[])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, BLINK_MAX_SUBJECTS);
  const shownList = (shown as string[]).map((s) => s.trim()).filter(Boolean);
  // Данные платформы и дисциплины — только когда вопрос про них (пилот 27.11:
  // «Да составь план» про Халка получил план «по философии»)
  // Экзамены (блок «Экзамены»: даты, готовность, вопросы модуля) — студенту,
  // только когда разговор про экзамены, сессию, подготовку или ошибки
  const useExams = role === "student" && needsExamData(question, history);
  const useData =
    useExams || needsPlatformData(question, history, subjectList, shownList);

  const language = requestLocale(request);
  const lang = detectLanguage(question, language);

  // R6 — до всего остального: длинное сообщение не тратит лимит
  if (question.length > BLINK_MAX_QUESTION)
    return error(413, REFUSALS.R6[lang], "too_long");

  const apiKey = geminiApiKey();
  // ИИ выключен (нет ключа) — клиент ответит локально
  if (!apiKey) return error(503, "ИИ не подключён", "disabled");

  if (role === "student") {
    const minutes = await testMinutesLeft(auth.supabase);
    if (minutes === null) return error(503, contextErrorText(lang), "context");
    if (minutes > 0)
      return error(403, testText(lang, minutes), "test_in_progress");
  }

  const trace = newTrace();
  const startedAt = Date.now();
  // Источники контекста — в журнал (флаги и счётчики, без текстов)
  const context: AiContextFlags = {
    platform_data: false,
    history_n: Math.min(history.length, BLINK_MAX_HISTORY - 1),
    attachments_n: attachments.length,
    earlier_n: 0,
    memory: "none",
    memory_n: 0,
    continuation: isContinuation(question),
    strict: false,
  };
  const log = (status: Parameters<typeof logAiUsage>[0]["status"]) =>
    logAiUsage({
      institutionId: auth.institutionId,
      role: auth.role,
      feature: "blink",
      status,
      trace,
      startedAt,
      context,
    });

  // Вложения — до лимита: неверный файл не тратит вопрос. Скачивание — под
  // сессией (RLS: только свои), тип — по содержимому
  let files: LoadedAttachments | undefined;
  if (attachments.length) {
    try {
      files = await loadAttachments(auth.supabase, attachments);
    } catch (e) {
      if (e instanceof AttachmentError)
        return error(e.status, e.message, "attachment");
      logError("blink: attachments", e);
      return error(502, contextErrorText(lang), "context");
    }
    // Файлы старше истории чата — после ответа
    const institutionId = auth.institutionId;
    if (institutionId)
      after(() =>
        removeOldAttachments(auth.supabase, institutionId, auth.userId),
      );
  } else if (
    earlier.length &&
    (aboutFiles(question) || isContinuation(question))
  ) {
    // Файлы прошлых сообщений — только если вопрос про них или продолжает
    // разговор о них; удалённые (7 дней) и неподходящие — без них
    try {
      const loaded = await loadAttachments(auth.supabase, earlier, {
        earlier: true,
      });
      if (loaded.files.length) {
        files = loaded;
        context.earlier_n = loaded.files.length;
      }
    } catch (e) {
      logError("blink: earlier attachments", e);
    }
  }

  // Все модели цепочки этого вопроса на паузе после 429 — «перегружен»
  // сразу: без запроса к Google и без списания лимита пользователя
  const chain = blinkModels(blinkMode({ question, files }));
  if (geminiOverloaded(chain.primary, ...chain.fallbacks)) {
    trace.failure = "quota";
    log("quota_429");
    return error(503, overloadedText(lang), "overloaded");
  }

  // Лимит — в базе, до Gemini: превышение не тратит запрос к Google
  const quota = await takeAiQuota(auth.supabase, "blink");
  if (!quota.ok) {
    if (quota.reason === "error")
      return error(503, contextErrorText(lang), "context");
    if (quota.reason === "cooldown")
      return error(429, cooldownText(lang), "cooldown");
    return error(429, limitText(lang, quota.retryAfter), "limit");
  }

  // Строгий режим учреждения: без готовых полных решений домашних заданий.
  // Колонки ещё нет (код раньше миграции) или ошибка — обычный режим.
  // Память Blink — только если включена у пользователя и в учреждении
  // Данные платформы — снимок кабинета под сессией пользователя (только своё)
  const [strict, memory, platform] = await Promise.all([
    blinkStrict(auth.supabase, auth.institutionId),
    loadMemory(auth.supabase, auth.userId, auth.institutionId).catch(
      (): MemoryState => ({ enabled: false, reason: "unavailable" }),
    ),
    useData
      ? buildPlatformContext(
          auth.supabase,
          role,
          auth.userId,
          new Date(),
          useExams ? { question } : undefined,
        )
      : Promise.resolve(null),
  ]);
  context.platform_data = useData;
  context.strict = strict;
  context.memory = memory.enabled
    ? "on"
    : memory.reason === "unavailable"
      ? "none"
      : "off";
  context.memory_n = memory.enabled ? memory.facts.length : 0;

  const userId = auth.userId;
  const input: BlinkAiInput = {
    question,
    role,
    language,
    subjects: useData ? subjectList : [],
    history,
    shown: shownList,
    files,
    strict,
    platform,
    memory: memory.enabled
      ? memory.facts.map((f) => f.fact)
      : memory.reason === "unavailable"
        ? undefined
        : null,
  };

  /**
   * Запомнить обмен (лёгкая модель → факты): после ответа, не дольше
   * оставшегося бюджета маршрута. Не при давлении на лимиты и не чаще раза
   * в 3 ответа, кроме «запомни …» (memoryDue). Сколько фактов добавлено.
   */
  const remember = async (answer: string) => {
    if (!memoryDue(userId, question)) return 0;
    const memoryTrace = newTrace();
    const memoryStarted = Date.now();
    let failed: unknown = null;
    return rememberExchange({
      memory,
      question,
      answer,
      userId,
      institutionId: auth.institutionId,
      apiKey,
      timeoutMs: Math.min(12_000, startedAt + 57_000 - Date.now()),
      trace: memoryTrace,
      onFailure: (e) => {
        failed = e;
      },
    }).then((added) => {
      // Сбой модели памяти — тоже строка журнала (тип и модель)
      if (memoryTrace.model)
        logAiUsage({
          institutionId: auth.institutionId,
          role: auth.role,
          feature: "blink-memory",
          status: failed
            ? aiUsageStatus(failed, memoryTrace)
            : answeredStatus(memoryTrace),
          trace: memoryTrace,
          startedAt: memoryStarted,
        });
      return added;
    });
  };

  /** Ошибка Gemini → ответ: код, текст и HTTP-статус. */
  async function failure(
    e: unknown,
  ): Promise<{ status: number; message: string; code: BlinkAiErrorCode }> {
    log(aiUsageStatus(e, trace));
    // Ни одна модель цепочки не ответила (429 / 503 / таймаут) — лимит
    // вернуть; на экране «Повторить» с тем же вопросом
    if (e instanceof GenerateTestError && e.code === "overloaded") {
      await refundAiQuota(userId, "blink");
      return { status: 503, message: overloadedText(lang), code: "overloaded" };
    }
    // Ключ задан, но Google отказал — «Сейчас не могу ответить»
    // (unavailable здесь означал бы локальный ответ вместо ИИ)
    if (e instanceof GenerateTestError)
      return { status: 502, message: e.message, code: "network" };
    logError("blink: gemini", e);
    return { status: 502, message: "ИИ не ответил", code: "network" };
  }

  // Стриминг (клиент просит stream: true): события SSE — delta (весь
  // проверенный текст на данный момент), done (итог после фильтра выхода),
  // error. Проверки выше отвечают обычным JSON, как раньше.
  if (body.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: BlinkStreamEvent) =>
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
          );
        let last = 0;
        try {
          const answer = await blinkWithGemini(
            input,
            apiKey,
            trace,
            undefined,
            (text) => {
              // Не чаще раза в 60 мс: на экране — плавно, по сети — немного
              const now = Date.now();
              if (now - last < 60) return;
              last = now;
              send({ type: "delta", text });
            },
          );
          log(answer.blocked ? "blocked" : answeredStatus(trace));
          send({ type: "done", text: answer.text });
          // Ответ уже на экране; поток ещё открыт — пометка «Blink запомнил»
          if (!answer.blocked && memory.enabled) {
            const added = await remember(answer.text);
            if (added > 0) send({ type: "memory", added });
          }
        } catch (e) {
          const f = await failure(e);
          send({ type: "error", error: f.message, code: f.code });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }

  try {
    const answer = await blinkWithGemini(input, apiKey, trace);
    // Фильтр выхода заменил ответ на R2 — в журнале blocked
    log(answer.blocked ? "blocked" : answeredStatus(trace));
    // Без потока — память фоном, после ответа
    if (!answer.blocked && memory.enabled) after(() => remember(answer.text));
    return NextResponse.json<BlinkAiResponse>({ text: answer.text });
  } catch (e) {
    const f = await failure(e);
    return error(f.status, f.message, f.code);
  }
}

/** institution_settings.blink_strict учреждения пользователя; нет — false. */
async function blinkStrict(
  supabase: Supabase,
  institutionId: string | null,
): Promise<boolean> {
  if (!institutionId) return false;
  const { data, error: e } = await supabase
    .from("institution_settings")
    .select("blink_strict")
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (e) return false;
  return (data as { blink_strict?: unknown } | null)?.blink_strict === true;
}
