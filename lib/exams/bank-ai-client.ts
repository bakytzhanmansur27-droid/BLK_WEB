/**
 * ИИ-задача материалов экзамена из браузера: пачки по очереди в
 * /api/ai/exam-bank, прогресс, отмена (AbortSignal), сохранение каждой пачки
 * колбэком onBatch — прервалось, а сделанное уже в черновике банка.
 */
import { tr } from "@/lib/i18n";
import {
  BANK_AI_BATCH,
  BankAiError,
  chunk,
  chunkText,
  type BankAiAnswer,
  type BankAiErrorCode,
  type BankAiQuestion,
  type BankAiRequest,
  type BankAiResponse,
} from "./bank-ai";
import type { BankQuestionDraft } from "./bank-import";

const ENDPOINT = "/api/ai/exam-bank";

/** Подключён ли ИИ на сервере (без Supabase и ключа — нет). */
export async function bankAiAvailable(): Promise<boolean> {
  try {
    const res = await fetch(ENDPOINT, { method: "GET" });
    if (!res.ok) return false;
    return (await res.json())?.available === true;
  } catch {
    return false;
  }
}

async function post(body: BankAiRequest, signal?: AbortSignal): Promise<BankAiResponse> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw new BankAiError(tr("common.exam_bank.ai_cancelled"), "cancelled");
    void e;
    throw new BankAiError(tr("common.exam_bank.ai_network"), "network");
  }
  const json = (await res.json().catch(() => null)) as
    | (BankAiResponse & { error?: string; code?: BankAiErrorCode; retryAfter?: number })
    | null;
  if (!res.ok || !json || json.error)
    throw new BankAiError(
      json?.error ?? tr("common.exam_bank.ai_network"),
      json?.code ?? "network",
      json?.retryAfter,
    );
  return json;
}

/** remaining — осталось сегодня вопросов ИИ-обработки учреждения (после пачки). */
/**
 * Пачка с повтором после короткой паузы между запросами (cooldown базы —
 * 1–2 с): ответ модели бывает быстрее, задача не должна обрываться.
 */
async function postBatch(body: BankAiRequest, signal?: AbortSignal): Promise<BankAiResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await post(body, signal);
    } catch (e) {
      if (!(e instanceof BankAiError) || e.code !== "cooldown" || attempt >= 3) throw e;
      const wait = Math.min(10, Math.max(1, e.retryAfter ?? 1)) * 1000;
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, wait);
        signal?.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new BankAiError(tr("common.exam_bank.ai_cancelled"), "cancelled"));
        });
      });
    }
  }
}

export type JobProgress = { done: number; total: number; remaining?: number | null };

/**
 * «Найти правильные ответы»: все вопросы (с id в банке) пачками по 20.
 * onBatch получает ответы пачки вместе с id — сохраняет их в черновик.
 * Дневной лимит учреждения кончился посреди задачи — BankAiError
 * daily_limit: сделанное уже сохранено.
 */
export async function findAnswersJob(opts: {
  examId: string;
  questions: (BankAiQuestion & { id: string })[];
  onBatch: (answers: (BankAiAnswer & { id: string })[]) => Promise<void>;
  onProgress?: (p: JobProgress) => void;
  signal?: AbortSignal;
}): Promise<JobProgress> {
  const list = opts.questions;
  const batches = chunk(list, BANK_AI_BATCH);
  const progress = { done: 0, total: list.length };
  opts.onProgress?.(progress);
  for (const [i, batch] of batches.entries()) {
    if (opts.signal?.aborted) break;
    const res = await postBatch(
      {
        examId: opts.examId,
        mode: "answers",
        jobStart: i === 0,
        jobSize: list.length,
        questions: batch.map(({ text, options }) => ({ text, options })),
      },
      opts.signal,
    );
    if (res.mode !== "answers") throw new BankAiError(tr("common.exam_bank.ai_bad_response"), "bad_response");
    await opts.onBatch(res.answers.map((a, k) => ({ ...a, id: batch[k].id })));
    progress.done += batch.length;
    opts.onProgress?.({ ...progress, remaining: res.remaining });
  }
  return progress;
}

/**
 * «Умный разбор»: текст по кускам ~4000 символов. onBatch получает вопросы
 * куска — их сразу импортируют в черновик. Прогресс — в кусках.
 */
export async function smartParseJob(opts: {
  examId: string;
  text: string;
  onBatch: (questions: BankQuestionDraft[]) => Promise<void>;
  onProgress?: (p: JobProgress) => void;
  signal?: AbortSignal;
}): Promise<JobProgress & { questions: number }> {
  const parts = chunkText(opts.text);
  const progress = { done: 0, total: parts.length, questions: 0 };
  opts.onProgress?.(progress);
  for (const [i, text] of parts.entries()) {
    if (opts.signal?.aborted) break;
    const res = await postBatch(
      { examId: opts.examId, mode: "parse", jobStart: i === 0, jobSize: parts.length, text },
      opts.signal,
    );
    if (res.mode !== "parse") throw new BankAiError(tr("common.exam_bank.ai_bad_response"), "bad_response");
    await opts.onBatch(res.questions);
    progress.done += 1;
    progress.questions += res.questions.length;
    opts.onProgress?.({ ...progress, remaining: res.remaining });
  }
  return progress;
}
