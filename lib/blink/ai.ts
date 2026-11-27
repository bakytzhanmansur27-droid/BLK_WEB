import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  BLINK_MAX_HISTORY,
  BLINK_MAX_QUESTION,
  cooldownText,
  detectLanguage,
  sessionExpiredText,
  signInLabel,
} from "./refusals";
import { slots } from "@/lib/data/calendar";
import type { BlinkAnswer, BlinkCard, BlinkContext } from "./types";

/**
 * Blink + Gemini: вопросы, которые локальный движок не распознал, уходят в
 * POST /api/ai/blink. В модель — только текст вопроса, последние сообщения
 * диалога с ИИ, роль, язык и названия своих дисциплин; никаких ФИО, ИИН,
 * оценок, посещаемости и email.
 */

/** Не чаще одного вопроса к ИИ за столько секунд на пользователя. */
export const BLINK_COOLDOWN_SEC = 3;
/** Длина списка дисциплин, которую принимает маршрут. */
export const BLINK_MAX_SUBJECTS = 30;
/** Сколько строк «показано на экране» принимает маршрут и их длина. */
export const BLINK_MAX_SHOWN = 10;
export const BLINK_MAX_SHOWN_CHARS = 160;
/** Карточки скольких последних ответов попадают в shownCards. */
const SHOWN_LOOKBACK = 3;
export { BLINK_MAX_QUESTION };

/** Сообщение диалога с ИИ (в модель — последние BLINK_MAX_HISTORY). */
export type BlinkHistoryTurn = { role: "user" | "assistant"; text: string };

/** Тело POST /api/ai/blink. Роль и язык маршрут берёт из профиля. */
export type BlinkAiRequest = {
  question: string;
  subjects: string[];
  history?: BlinkHistoryTurn[];
  /**
   * Что Blink только что показал карточкой (shownCards): названия заданий и
   * дисциплин — чтобы «как подготовиться к этим задачам» не переспрашивал.
   */
  shown?: string[];
  /** Вложения сообщения: уже в своей папке бакета blink-attachments */
  attachments?: { path: string; name: string }[];
  /**
   * Последние вложения диалога (прикреплены раньше): уходят с каждым
   * следующим вопросом, пока не прикрепят новые или не очистят чат —
   * «объясни, что на картинке» видит ту же картинку
   */
  earlierAttachments?: { path: string; name: string }[];
  /** Ответ потоком (SSE, BlinkStreamEvent) — текст по мере генерации */
  stream?: boolean;
};

/**
 * Ошибки маршрута: attachment — файл не принят (формат, размер, не найден;
 * error — готовый текст), test_in_progress — у студента идёт тест (R5), cooldown —
 * чаще BLINK_COOLDOWN_SEC, limit — исчерпан лимит в час / за сутки (R4,
 * take_ai_quota), too_long — длиннее BLINK_MAX_QUESTION (R6), overloaded —
 * не ответила ни основная, ни запасная модель (лимит не списан),
 * unavailable — нет ключа Gemini (отвечает локальный движок), остальное —
 * «Сейчас не могу ответить». У test_in_progress / limit / too_long /
 * overloaded / cooldown error — готовый текст для экрана.
 * Ранние выходы (пилот 27.11 — «Сейчас не могу ответить» на протухшую
 * сессию): auth — нет сессии или профиля (клиент обновит сессию и повторит,
 * иначе «Сессия истекла» и «Войти»), disabled — ИИ выключен (как
 * unavailable), context — не удалось собрать данные (тесты, лимит, файлы),
 * exception — непредвиденная ошибка; у всех error — готовый текст.
 */
export type BlinkAiErrorCode =
  | "auth"
  | "disabled"
  | "context"
  | "exception"
  | "test_in_progress"
  | "overloaded"
  | "cooldown"
  | "limit"
  | "too_long"
  | "attachment"
  | "unavailable"
  | "network"
  | "invalid";

/** Событие стриминга (stream: true): весь проверенный текст, итог или ошибка. */
export type BlinkStreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; text: string }
  | { type: "error"; error: string; code: BlinkAiErrorCode }
  /** После done: память Blink добавила факты (пометка «Blink запомнил») */
  | { type: "memory"; added: number };

export type BlinkAiResponse =
  { text: string } | { error: string; code: BlinkAiErrorCode };

const ROUTE = "/api/ai/blink";
/** Дольше maxDuration маршрута: ответ сервера о таймауте понятнее. */
const TIMEOUT_MS = 35_000;
/** С вложениями маршрут работает дольше (maxDuration 60 с). */
const FILES_TIMEOUT_MS = 65_000;

/**
 * Сессия истекла: обновить токены один раз (refresh); получилось — запрос
 * повторяется. Без сети или с отозванной сессией — false.
 */
async function refreshSession(): Promise<boolean> {
  try {
    const { data, error } = await createClient().auth.refreshSession();
    return !error && !!data.session;
  } catch {
    return false;
  }
}

/**
 * «Войти» под «Сессия истекла»: выйти только из сессии этого устройства
 * (история чата blk:* остаётся — сообщение пользователя не теряется) и на
 * вход с возвратом сюда.
 */
export async function signInAgain() {
  try {
    await createClient().auth.signOut({ scope: "local" });
  } catch {
    // Токены и так недействительны — вход всё равно нужен
  }
  const here = `${window.location.pathname}${window.location.hash}`;
  window.location.replace(`/login?next=${encodeURIComponent(here)}`);
}

/** Кнопка под ответом, пока тест идёт: открыть идущий тест (mobile-app.tsx). */
export const CONTINUE_TEST = {
  label: "Продолжить тест",
  target: "test",
} as const;

/** Названия своих дисциплин — из того же снимка, что и локальные ответы. */
export function contextSubjects(ctx: BlinkContext): string[] {
  const names =
    ctx.role === "student"
      ? ctx.results.map((r) => r.subject)
      : ctx.groups.map((g) => g.subject);
  for (const l of ctx.lessons) names.push(l.subject);
  return [...new Set(names.filter((n) => n && n !== "—"))].slice(
    0,
    BLINK_MAX_SUBJECTS,
  );
}

/** Сводка карточки для истории модели — не длиннее этого. */
export const CARD_SUMMARY_MAX = 1500;

/**
 * Что показала карточка — одной строкой для истории модели («Показал: …»),
 * чтобы «вот по этим предметам» после «Пары завтра» понималось без
 * переспроса. В UI не видна. Только своё: пары, оценки, задания и модули
 * пользователя; ФИО студентов (отсутствовавшие, авторы сдач, успеваемость
 * группы у преподавателя) не уходят — только числа и названия.
 */
export function cardSummary(card: BlinkCard): string {
  const time = (slot: number) => {
    const s = slots()[slot];
    return s ? `${s.start}–${s.end}` : `пара ${slot + 1}`;
  };
  let text: string;
  switch (card.kind) {
    case "lessons":
      text = `Показал: ${card.title}: ${card.lessons
        .map(
          (l) =>
            `${time(l.slot)} ${l.subject}, ${l.type}, ауд. ${l.room}, ${card.who === "group" ? `группа ${l.group}` : l.teacher}`,
        )
        .join("; ")}`;
      break;
    case "late":
      text = `Показал пару: ${time(card.lesson.slot)} ${card.lesson.subject}, ауд. ${card.lesson.room}`;
      break;
    case "grades":
      text = `Показал оценки: ${card.results
        .map(
          (r) =>
            `${r.subject} — РК1 ${r.rk1 ?? "—"}, РК2 ${r.rk2 ?? "—"}, экзамен ${r.exam ?? "—"}, итог ${r.final ?? "—"}, текущий ${r.current ?? "—"}`,
        )
        .join("; ")}`;
      break;
    case "deadlines":
      text = `Показал задания: ${card.items
        .map(
          (d) =>
            `«${d.title}» (${d.subject}${d.module ? `, модуль «${d.module}»` : ""}) — срок ${d.deadline}${d.overdue ? ", просрочено" : ""}`,
        )
        .join("; ")}`;
      break;
    case "modules":
      text = `Показал модули: ${card.items
        .map(
          (m) =>
            `«${m.title}» (${m.subject}${card.who === "teacher" ? `, группа ${m.group}` : ""})`,
        )
        .join("; ")}`;
      break;
    case "groups":
      text = `Показал успеваемость: ${card.items
        .map((g) => `${g.group} — ${g.subject}, средний ${g.average ?? "—"}`)
        .join("; ")}`;
      break;
    case "submissions":
      text = `Показал работы на проверке: ${card.items.length} (${[
        ...new Set(card.items.map((s) => `«${s.assignment}»`)),
      ].join(", ")})`;
      break;
    case "absent":
      text = `Показал отсутствовавших: ${card.title}, ${card.students.length} чел.`;
      break;
  }
  return text.replace(/s+/g, " ").trim().slice(0, CARD_SUMMARY_MAX);
}

/**
 * История для модели из диалога на экране: обмены с ИИ (вопрос и ответ
 * source = "ai") и локальные ответы с карточкой — сводкой показанного
 * (cardSummary: только свои данные, без ФИО других людей). Прочие локальные
 * ответы не уходят. Не больше BLINK_MAX_HISTORY - 1 последних.
 */
export function aiHistory(
  dialog: { question: string; answer: BlinkAnswer }[],
): BlinkHistoryTurn[] {
  const turns: BlinkHistoryTurn[] = [];
  for (const { question, answer } of dialog) {
    const reply =
      answer.source === "ai"
        ? answer.text
        : answer.card
          ? cardSummary(answer.card)
          : null;
    if (reply)
      turns.push(
        { role: "user", text: question.slice(0, BLINK_MAX_QUESTION) },
        { role: "assistant", text: reply },
      );
  }
  return turns.slice(-(BLINK_MAX_HISTORY - 1));
}

/**
 * Карточка последнего ответа с карточкой (среди SHOWN_LOOKBACK последних) —
 * строками для модели: названия заданий и дисциплин. Без ФИО (отсутствующие,
 * авторы сдач), оценок и id: у карточек «grades» и «groups» — только
 * названия дисциплин, «absent» не уходит совсем.
 */
export function shownCards(
  dialog: { question: string; answer: BlinkAnswer }[],
): string[] {
  const card = dialog
    .slice(-SHOWN_LOOKBACK)
    .reverse()
    .find((d) => d.answer.card)?.answer.card;
  if (!card) return [];
  let lines: string[];
  switch (card.kind) {
    case "deadlines":
      lines = card.items.map(
        (d) =>
          `Задание «${d.title}»${d.module ? ` (модуль «${d.module}»)` : ""} — ${d.subject}${d.overdue ? " (просрочено)" : ""}`,
      );
      break;
    case "modules":
      lines = card.items.map((m) => `Модуль «${m.title}» — ${m.subject}`);
      break;
    case "lessons":
      lines = card.lessons.map((l) => `Пара: ${l.subject}`);
      break;
    case "late":
      lines = [`Пара: ${card.lesson.subject}`];
      break;
    case "grades":
      lines = card.results.map((r) => `Дисциплина: ${r.subject}`);
      break;
    case "groups":
      lines = card.items.map((g) => `Дисциплина: ${g.subject}`);
      break;
    case "submissions":
      lines = card.items.map((s) => `Работы по заданию «${s.assignment}»`);
      break;
    case "absent":
      lines = [];
      break;
  }
  return [
    ...new Set(
      lines.map((l) =>
        l.replace(/\s+/g, " ").trim().slice(0, BLINK_MAX_SHOWN_CHARS),
      ),
    ),
  ]
    .filter(Boolean)
    .slice(0, BLINK_MAX_SHOWN);
}

/**
 * Ответ ИИ на вопрос; null — ИИ не подключён (демо без Supabase или нет
 * ключа Gemini), тогда остаётся локальный ответ.
 */
export async function aiAnswer(
  question: string,
  ctx: BlinkContext,
  history: BlinkHistoryTurn[] = [],
  shown: string[] = [],
  attachments: { path: string; name: string }[] = [],
  earlier: { path: string; name: string }[] = [],
  /** Текст ответа по мере генерации (стриминг); без него — ответ целиком */
  onText?: (textSoFar: string) => void,
  /** Уже после ответа: Blink запомнил новый факт (событие memory потока) */
  onMemory?: () => void,
): Promise<BlinkAnswer | null> {
  // Новые файлы заменяют прежние
  const previous = attachments.length ? [] : earlier;
  if (!isSupabaseConfigured) return null;
  // Сбой, после которого можно повторить тот же вопрос (с теми же файлами)
  const failed: BlinkAnswer = {
    text: "Сейчас не могу ответить, попробуй позже.",
    retryable: true,
  };

  const lang = detectLanguage(question, "ru");
  let data: BlinkAiResponse | null = null;
  const send = () =>
    fetch(ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        subjects: contextSubjects(ctx),
        history: history.slice(-(BLINK_MAX_HISTORY - 1)),
        shown: shown.slice(0, BLINK_MAX_SHOWN),
        ...(attachments.length
          ? {
              attachments: attachments.map(({ path, name }) => ({
                path,
                name,
              })),
            }
          : {}),
        ...(previous.length
          ? {
              earlierAttachments: previous.map(({ path, name }) => ({
                path,
                name,
              })),
            }
          : {}),
        ...(onText ? { stream: true } : {}),
      } satisfies BlinkAiRequest),
      signal: AbortSignal.timeout(
        attachments.length || previous.length ? FILES_TIMEOUT_MS : TIMEOUT_MS,
      ),
    });
  try {
    let res = await send();
    // Протухшая сессия: один refresh и повтор; не вышло — «Сессия истекла»
    if (res.status === 401) {
      if (!(await refreshSession()))
        return {
          text: sessionExpiredText(lang),
          action: { label: signInLabel(lang), target: "login" },
          retryable: true,
        };
      res = await send();
      if (res.status === 401)
        return {
          text: sessionExpiredText(lang),
          action: { label: signInLabel(lang), target: "login" },
          retryable: true,
        };
    }
    data = res.headers.get("content-type")?.includes("text/event-stream")
      ? await readStream(res, onText, onMemory)
      : ((await res.json().catch(() => null)) as BlinkAiResponse | null);
  } catch {
    return failed;
  }
  if (!data) return failed;
  if ("text" in data) return { text: data.text, source: "ai" };
  switch (data.code) {
    case "unavailable":
    case "disabled":
      return null;
    case "auth":
      // 403: профиль или роль — войти заново под нужным аккаунтом
      return {
        text: data.error || sessionExpiredText(lang),
        action: { label: signInLabel(lang), target: "login" },
        retryable: true,
      };
    case "context":
    case "exception":
      return { text: data.error, retryable: true };
    case "test_in_progress":
      // R5 — текст сервера
      return { text: data.error, action: CONTINUE_TEST };
    case "cooldown":
      return {
        text: data.error || cooldownText(lang),
        retryable: true,
      };
    case "overloaded":
      // «Перегружен» / квота — текст сервера; лимит не списан, можно повторить
      return { text: data.error, retryable: true };
    case "limit":
    case "too_long":
    case "attachment":
      // R4 / R6 / файл не принят — текст сервера
      return { text: data.error };
    default:
      return failed;
  }
}

/**
 * Поток маршрута (BlinkStreamEvent): delta — весь текст на данный момент,
 * done — итог (после фильтра выхода сервера, может отличаться от потока),
 * error — как JSON-ошибка. Оборвался без done — null («не могу ответить»).
 * Ответ отдаётся сразу на done: поток дочитывается фоном — после ответа
 * сервер может прислать memory (Blink запомнил факт).
 */
function readStream(
  res: Response,
  onText?: (textSoFar: string) => void,
  onMemory?: () => void,
): Promise<BlinkAiResponse | null> {
  const reader = res.body?.getReader();
  if (!reader) return Promise.resolve(null);
  const decoder = new TextDecoder();
  let buffer = "";
  let result: BlinkAiResponse | null = null;
  let settle: (r: BlinkAiResponse | null) => void = () => {};
  const answered = new Promise<BlinkAiResponse | null>((r) => (settle = r));
  const handle = (event: string) => {
    const data = event
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("");
    if (!data) return;
    let e: BlinkStreamEvent;
    try {
      e = JSON.parse(data) as BlinkStreamEvent;
    } catch {
      return;
    }
    if (e.type === "delta") onText?.(e.text);
    else if (e.type === "memory") {
      if (e.added > 0) onMemory?.();
    } else {
      result =
        e.type === "done" ? { text: e.text } : { error: e.error, code: e.code };
      settle(result);
    }
  };
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let at: number;
        while ((at = buffer.indexOf("\n\n")) >= 0) {
          handle(buffer.slice(0, at));
          buffer = buffer.slice(at + 2);
        }
      }
      handle(buffer);
    } catch {
      // Обрыв после ответа — ответ уже отдан; до ответа — null
    }
    settle(result);
  })();
  return answered;
}
