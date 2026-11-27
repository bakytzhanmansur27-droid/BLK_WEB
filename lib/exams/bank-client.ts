/**
 * Материалы к экзамену из браузера: сводка, вопросы, импорт, правка,
 * подтверждение ответов ИИ, публикация. Права — RLS (exam_bank_editor:
 * назначенный преподаватель или админ); правило публикации и «ответ ИИ не
 * подтверждён» — триггеры базы. Без Supabase — демо в localStorage
 * (DEMO_KEY, не blk:* — переживает выход) с теми же правилами.
 */
import { DataError } from "@/lib/data/api";
import { readAllPages } from "@/lib/data/pagination";
import { SchemaPendingError, toDataError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";
import {
  bankCounts,
  canPublish,
  type Bank,
  type BankQuestion,
  type BankStats,
  type BankStatus,
} from "./bank";
import type { BankAiAnswer } from "./bank-ai";
import { type BankQuestionDraft } from "./bank-import";
import type { DemoBank } from "./demo";

type QuestionRow = {
  id: string;
  position: number;
  text: string;
  options: unknown;
  correct: number | null;
  topic: string;
  explanation: string;
  answer_source: BankQuestion["answerSource"];
  ai_confidence: BankQuestion["aiConfidence"];
  confirmed: boolean;
};

const QUESTION_COLUMNS =
  "id, position, text, options, correct, topic, explanation, answer_source, ai_confidence, confirmed";

const mapQuestion = (r: QuestionRow): BankQuestion => ({
  id: r.id,
  position: r.position,
  text: r.text,
  options: Array.isArray(r.options) ? r.options.map(String) : [],
  correct: r.correct,
  topic: r.topic ?? "",
  explanation: r.explanation ?? "",
  answerSource: r.answer_source,
  aiConfidence: r.ai_confidence,
  confirmed: r.confirmed,
});

const draftRow = (q: BankQuestionDraft) => ({
  text: q.text,
  options: q.options,
  correct: q.correct,
  topic: q.topic,
  explanation: q.explanation,
  answer_source: q.answerSource,
  ai_confidence: q.aiConfidence,
});

function dataError(e: unknown) {
  const { message = "", code = "" } =
    (e as { message?: string; code?: string } | null) ?? {};
  if (code === "PGRST202" || code === "42883" || code === "PGRST205" || code === "42P01")
    return new SchemaPendingError();
  return /[а-яё]/i.test(message) && !/row-level security/i.test(message)
    ? new DataError(message)
    : toDataError(e);
}

async function run<T>(
  query: PromiseLike<{ data: T | null; error: unknown }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw dataError(error);
  return data as T;
}

const client = () => createClient();

// ─── Демо ───────────────────────────────────────────────────────────────────

const DEMO_KEY = "blk-exam-banks-demo";
type DemoState = Record<string, DemoBank>;

const demoId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `demo-${Date.now()}-${Math.round(Math.random() * 1e9)}`;

/** Демо-банки. seed — опубликованные банки по умолчанию (демо-экзамены). */
let demoSeed: () => DemoState = () => ({});
export function setDemoBankSeed(seed: () => DemoState) {
  demoSeed = seed;
}

export function readDemoBanks(): DemoState {
  try {
    const raw = window.localStorage.getItem(DEMO_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // нет хранилища — демо-набор заново
  }
  return demoSeed();
}

function writeDemo(state: DemoState) {
  try {
    window.localStorage.setItem(DEMO_KEY, JSON.stringify(state));
  } catch {
    // в памяти до перезагрузки
  }
}

/** Как триггер exam_bank_questions_guard: новый / заменённый ответ ИИ — не подтверждён. */
function demoGuard(q: BankQuestion, prev?: BankQuestion): BankQuestion {
  if (q.answerSource !== "ai") return { ...q, aiConfidence: null, confirmed: true };
  if (!prev || prev.correct !== q.correct) return { ...q, confirmed: false };
  return q;
}

function demoChange(examId: string, change: (bank: DemoBank) => DemoBank) {
  const state = readDemoBanks();
  const bank = state[examId] ?? {
    id: demoId(),
    examId,
    status: "draft" as BankStatus,
    publishedAt: null,
    questions: [],
  };
  const next = change(bank);
  if (next.status === "published") {
    const c = bankCounts(next.questions);
    if (!canPublish(c)) throw new DataError(tr("common.exam_bank.publish_blocked"));
  }
  writeDemo({ ...state, [examId]: next });
  return next;
}

// ─── API ────────────────────────────────────────────────────────────────────

/** Вопросов в одной порции записи. */
export const BANK_IMPORT_CHUNK = 500;

/** Импорт оборвался: done — сколько вопросов уже записано. */
export class BankImportError extends Error {
  constructor(
    readonly cause: unknown,
    readonly done: number,
  ) {
    super((cause as Error | null)?.message ?? "import");
  }
}

export type LoadedBank = { bank: Bank | null; questions: BankQuestion[] };

export const bankApi = {
  /** Сводка по экзаменам (что видно по правам). */
  async stats(examIds: string[]): Promise<Map<string, BankStats>> {
    const out = new Map<string, BankStats>();
    if (!examIds.length) return out;
    if (!isSupabaseConfigured) {
      const state = readDemoBanks();
      for (const id of examIds) {
        const b = state[id];
        if (b)
          out.set(id, {
            bankId: b.id,
            status: b.status,
            publishedAt: b.publishedAt,
            ...bankCounts(b.questions),
          });
      }
      return out;
    }
    const rows = await run<
      {
        exam_id: string;
        bank_id: string;
        status: BankStatus;
        total: number;
        no_answer: number;
        pending: number;
        published_at: string | null;
      }[]
    >(client().rpc("exam_bank_stats", { p_exams: examIds }));
    for (const r of rows ?? [])
      out.set(r.exam_id, {
        bankId: r.bank_id,
        status: r.status,
        total: r.total,
        noAnswer: r.no_answer,
        pending: r.pending,
        publishedAt: r.published_at,
      });
    return out;
  },

  async load(examId: string): Promise<LoadedBank> {
    if (!isSupabaseConfigured) {
      const b = readDemoBanks()[examId];
      if (!b) return { bank: null, questions: [] };
      const { questions, ...bank } = b;
      return { bank, questions: [...questions].sort((x, y) => x.position - y.position) };
    }
    const banks = await run<{ id: string; exam_id: string; status: BankStatus; published_at: string | null }[]>(
      client().from("exam_banks").select("id, exam_id, status, published_at").eq("exam_id", examId),
    );
    const b = banks[0];
    if (!b) return { bank: null, questions: [] };
    // Банк бывает на тысячи вопросов: PostgREST отдаёт ≤ 1000 строк за раз
    const rows = await readAllPages<QuestionRow>((from, to) =>
      client()
        .from("exam_bank_questions")
        .select(QUESTION_COLUMNS)
        .eq("bank_id", b.id)
        .order("position")
        .order("id")
        .range(from, to),
    ).catch((e) => {
      throw dataError(e);
    });
    return {
      bank: { id: b.id, examId: b.exam_id, status: b.status, publishedAt: b.published_at },
      questions: rows.map(mapQuestion),
    };
  },

  /**
   * Импорт (добавить или заменить целиком). Неготовые вопросы в
   * опубликованном банке снимают его с публикации — как в базе.
   */
  async import(
    examId: string,
    drafts: BankQuestionDraft[],
    replace = false,
  ): Promise<{ added: number; status: BankStatus }> {
    if (!isSupabaseConfigured) {
      const bank = demoChange(examId, (b) => {
        const base = replace ? [] : b.questions;
        let pos = base.reduce((m, q) => Math.max(m, q.position), 0);
        const added = drafts.map((d) =>
          demoGuard({ ...d, id: demoId(), position: ++pos, confirmed: true }),
        );
        const questions = [...base, ...added];
        const unready = !canPublish(bankCounts(added.length ? added : []));
        return {
          ...b,
          status: replace || (unready && added.length) ? "draft" : b.status,
          questions,
        };
      });
      return { added: drafts.length, status: bank.status };
    }
    const res = await run<{ added: number; status: BankStatus }>(
      client().rpc("exam_bank_import", {
        p_exam: examId,
        p_questions: drafts.map(draftRow),
        p_replace: replace,
      }),
    );
    return res;
  },

  /**
   * Импорт порциями по BANK_IMPORT_CHUNK (большие файлы: запрос и вставка не
   * упираются в размер и время). Первая порция с replace — замена, дальше —
   * добавление. onProgress — после каждой порции. Обрыв на порции — ошибка
   * с done: сколько уже записано (вызывающий продолжит с drafts.slice(done)).
   */
  async importChunked(
    examId: string,
    drafts: BankQuestionDraft[],
    opts: {
      replace?: boolean;
      onProgress?: (done: number, total: number) => void;
      signal?: AbortSignal;
    } = {},
  ): Promise<{ added: number; status: BankStatus | null; done: number }> {
    let done = 0;
    let status: BankStatus | null = null;
    opts.onProgress?.(0, drafts.length);
    for (let i = 0; i < drafts.length; i += BANK_IMPORT_CHUNK) {
      if (opts.signal?.aborted) break;
      const part = drafts.slice(i, i + BANK_IMPORT_CHUNK);
      try {
        const res = await bankApi.import(examId, part, !!opts.replace && i === 0);
        status = res.status;
      } catch (e) {
        throw new BankImportError(e, done);
      }
      done += part.length;
      opts.onProgress?.(done, drafts.length);
    }
    return { added: done, status, done };
  },

  async update(examId: string, id: string, draft: BankQuestionDraft): Promise<void> {
    if (!isSupabaseConfigured) {
      demoChange(examId, (b) => ({
        ...b,
        questions: b.questions.map((q) => (q.id === id ? demoGuard({ ...q, ...draft }, q) : q)),
      }));
      return;
    }
    const rows = await run<{ id: string }[]>(
      client().from("exam_bank_questions").update(draftRow(draft)).eq("id", id).select("id"),
    );
    if (!rows.length) throw new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
  },

  async remove(examId: string, id: string): Promise<void> {
    if (!isSupabaseConfigured) {
      demoChange(examId, (b) => ({ ...b, questions: b.questions.filter((q) => q.id !== id) }));
      return;
    }
    await run(client().from("exam_bank_questions").delete().eq("id", id));
  },

  /** Подтвердить ответы ИИ. */
  async confirm(examId: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    if (!isSupabaseConfigured) {
      const set = new Set(ids);
      demoChange(examId, (b) => ({
        ...b,
        questions: b.questions.map((q) => (set.has(q.id) ? { ...q, confirmed: true } : q)),
      }));
      return;
    }
    await run(client().from("exam_bank_questions").update({ confirmed: true }).in("id", ids));
  },

  /** Ответы ИИ одной пачки: правильный, уверенность, пояснение (если своего нет). */
  async saveAiAnswers(
    examId: string,
    answers: (BankAiAnswer & { id: string })[],
    current: Map<string, BankQuestion>,
  ): Promise<void> {
    const rows = answers
      .map((a) => {
        const q = current.get(a.id);
        if (!q) return null;
        return {
          id: a.id,
          patch: {
            correct: a.correct,
            answer_source: "ai" as const,
            ai_confidence: a.confidence,
            explanation: q.explanation || a.explanation,
          },
        };
      })
      .filter((r): r is NonNullable<typeof r> => !!r);
    if (!isSupabaseConfigured) {
      const byId = new Map(rows.map((r) => [r.id, r.patch]));
      demoChange(examId, (b) => ({
        ...b,
        questions: b.questions.map((q) => {
          const p = byId.get(q.id);
          return p
            ? demoGuard(
                {
                  ...q,
                  correct: p.correct,
                  answerSource: "ai",
                  aiConfidence: p.ai_confidence,
                  explanation: p.explanation,
                },
                { ...q, correct: -1 },
              )
            : q;
        }),
      }));
      return;
    }
    await Promise.all(
      rows.map((r) => run(client().from("exam_bank_questions").update(r.patch).eq("id", r.id))),
    );
  },

  async setStatus(examId: string, bankId: string, status: BankStatus): Promise<void> {
    if (!isSupabaseConfigured) {
      demoChange(examId, (b) => ({
        ...b,
        status,
        publishedAt: status === "published" ? new Date().toISOString() : b.publishedAt,
      }));
      return;
    }
    const rows = await run<{ id: string }[]>(
      client().from("exam_banks").update({ status }).eq("id", bankId).select("id"),
    );
    if (!rows.length) throw new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
  },
};
