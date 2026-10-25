"use client";

import {
  ArrowRight,
  CalendarClock,
  Clock,
  EyeOff,
  History,
  Layers,
  MapPin,
  Mic,
  SendHorizontal,
  Sparkles,
  Trash2,
  User,
  UserX,
  Users,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { formatRoom, slots } from "@/lib/data";
import { plural } from "@/lib/blink/shared";
import {
  aiHistory,
  answer,
  BLINK_CHIPS,
  contextHint,
  greeting,
  shownCards,
  type BlinkAnswer,
  type BlinkCard,
  type BlinkContext,
  type BlinkRole,
  type BlinkTarget,
} from "@/lib/blink";
import {
  clearBlinkHistory,
  loadBlinkHistory,
  saveBlinkHistory,
  type StoredBlinkMessage,
} from "@/lib/blink/history";
import { useAccountKey } from "@/lib/data/provider";
import { SubjectScore } from "@/components/student/subject-progress";
import { useSwipeNav } from "@/components/student-mobile/use-swipe-nav";
import { Avatar } from "@/components/ui/avatar";
import { Modal, secondaryButtonClass } from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { BlinkHeader, BlinkMark } from "./blink-entry";
import { closeBlink } from "./use-blink-open";

/**
 * Экран Blink — общий для мобилок студента (/m/student#blink) и
 * преподавателя (/m/teacher#blink): экран внутри кабинета, открыт, пока в
 * адресе #blink (use-blink-open.ts). Обёртка роли даёт снимок данных
 * (contextAt) и действия кнопок под ответами; ответы — lib/blink.
 *
 * Только в браузере (next/dynamic, ssr: false): история читается сразу при
 * монтировании, без второго рендера.
 */
export type BlinkScreenProps = {
  role: BlinkRole;
  /** Снимок данных пользователя на момент now */
  contextAt: (now: Date) => BlinkContext;
  /**
   * Кнопка под ответом: функция — экран мобилки (Blink закрывает она сама),
   * строка — адрес (полная версия); цели без действия — без кнопки
   */
  actions: Partial<Record<BlinkTarget, (() => void) | string>>;
  /** Чат на экране; false — смонтирован под hidden (кабинет открыт) */
  active: boolean;
};

/** Сообщения с отметкой времени хранятся на устройстве (lib/blink/history.ts). */
type Message = StoredBlinkMessage | { id: number; role: "pending" };

const messageId = (id: number) => `blink-msg-${id}`;

/**
 * Голосовой режим — до запуска выключен: кнопки микрофона нет, экран
 * недоступен (false — сборщик вырезает их из бандла). Микрофон не
 * запрашивается, Permissions-Policy его закрывает (next.config.ts).
 */
const VOICE_MODE = false;

/** Пары «вопрос → ответ» диалога (для истории ИИ — aiHistory). */
function dialog(messages: Message[]) {
  const out: { question: string; answer: BlinkAnswer }[] = [];
  messages.forEach((m, i) => {
    const next = messages[i + 1];
    if (m.role === "user" && next?.role === "blink")
      out.push({ question: m.text, answer: next.answer });
  });
  return out;
}

/**
 * История чата — на устройстве, своя у каждого аккаунта: другой аккаунт —
 * BlinkChat с его историей.
 */
export function BlinkScreen(props: BlinkScreenProps) {
  const account = useAccountKey(props.role);
  return <BlinkChat key={account ?? ""} account={account} {...props} />;
}

/** Прокрутить к последнему сообщению (под ним — закреплённое поле ввода). */
function scrollToEnd(behavior: ScrollBehavior) {
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
}

function BlinkChat({
  role,
  contextAt,
  actions,
  active,
  account,
}: BlinkScreenProps & { account: string | null }) {
  const now = useNow();
  const chips = BLINK_CHIPS[role];
  const [restored] = useState(() => (account ? loadBlinkHistory(account) : []));
  // Новые сообщения — после восстановленных; анимация появления — только у них
  const [firstNewId] = useState(() =>
    restored.reduce((max, m) => Math.max(max, m.id + 1), 0),
  );
  const [messages, setMessages] = useState<Message[]>(restored);
  const [draft, setDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const nextId = useRef(firstNewId);
  const shownCount = useRef(messages.length);
  const paneRef = useRef<HTMLElement>(null);
  const busy = messages.some((m) => m.role === "pending");

  useSwipeNav(paneRef, {
    enabled: active && !historyOpen && !voiceOpen,
    onPrev: () => closeBlink(),
    onNext: null,
  });

  // История — на устройство (без «печатает…»)
  useEffect(() => {
    if (account)
      saveBlinkHistory(
        account,
        messages.filter((m): m is StoredBlinkMessage => m.role !== "pending"),
      );
  }, [account, messages]);

  function clearChat() {
    setMessages([]);
    if (account) clearBlinkHistory(account);
    setHistoryOpen(false);
  }

  // Чат на экране (открыли или вернулись) — сразу внизу, без анимации прокрутки
  useLayoutEffect(() => {
    if (active) scrollToEnd("instant");
  }, [active]);

  // Новое сообщение — плавно к нему (скрытый чат не двигает прокрутку кабинета)
  useEffect(() => {
    if (active && messages.length > shownCount.current) scrollToEnd("smooth");
    shownCount.current = messages.length;
  }, [active, messages.length]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setDraft("");
    const pairs = dialog(messages);
    const history = aiHistory(pairs);
    // Названия с карточек последних ответов: «как подготовиться к этим задачам»
    const shown = shownCards(pairs);
    const userId = nextId.current++;
    const pendingId = nextId.current++;
    setMessages((list) => [
      ...list,
      { id: userId, at: Date.now(), role: "user", text },
      { id: pendingId, role: "pending" },
    ]);
    let reply: BlinkAnswer;
    try {
      reply = await answer(text, contextAt(new Date()), history, shown);
    } catch {
      reply = {
        text: `Не получилось ответить — ${role === "student" ? "попробуй" : "попробуйте"} ещё раз.`,
        suggestions: chips,
      };
    }
    setMessages((list) =>
      list.map((m) =>
        m.id === pendingId
          ? { id: pendingId, at: Date.now(), role: "blink", answer: reply }
          : m,
      ),
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(draft);
  }

  const ctx = now ? contextAt(now) : null;
  const hint = ctx ? contextHint(ctx) : null;
  const questions = messages.filter((m) => m.role === "user");

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-blk-bg text-blk-text">
      <BlinkHeader role={role}>
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          aria-label="История вопросов"
          className="relative rounded-xl p-2 text-blk-muted active:bg-[#17171b]"
        >
          <History className="size-5" />
          {questions.length > 0 && (
            <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-blk-accent" />
          )}
        </button>
      </BlinkHeader>

      <main ref={paneRef} className="flex flex-1 flex-col gap-3 px-4 pt-4 pb-4">
        {/* Приветствие и подсказка — до первого сообщения */}
        {messages.length === 0 && (
          <div className="flex flex-1 flex-col justify-end gap-4 pb-2 motion-safe:animate-[blk-fade-in_0.3s_ease-out]">
            <div className="flex flex-col items-start gap-3 px-1">
              <BlinkMark large />
              {now && ctx ? (
                <p className="text-[26px] leading-tight font-semibold tracking-tight">
                  {greeting(now, ctx.name)}
                </p>
              ) : (
                <div className="h-16 w-full animate-pulse rounded-2xl bg-blk-card" />
              )}
            </div>
            {hint && (
              <button
                type="button"
                onClick={() => void ask(hint.question)}
                className="flex items-center gap-3 rounded-2xl border border-blk-accent/30 bg-blk-accent/10 px-4 py-3 text-left active:scale-[0.99]"
              >
                <Sparkles className="size-5 shrink-0 text-blk-accent" />
                <span className="min-w-0 flex-1 text-sm">{hint.text}</span>
                <ArrowRight className="size-4 shrink-0 text-blk-accent" />
              </button>
            )}
            <Chips chips={chips} onPick={ask} disabled={busy} wrap />
          </div>
        )}

        {messages.map((m) =>
          m.role === "user" ? (
            <div
              key={m.id}
              id={messageId(m.id)}
              className={`max-w-[85%] scroll-mt-24 self-end rounded-2xl rounded-br-md bg-blk-accent px-3.5 py-2.5 text-sm font-medium text-[#1a1014] ${
                m.id >= firstNewId
                  ? "motion-safe:animate-[blk-fade-in_0.2s_ease-out]"
                  : ""
              }`}
            >
              {m.text}
            </div>
          ) : m.role === "pending" ? (
            <div
              key={m.id}
              aria-label="Blink печатает"
              className="flex items-center gap-1 self-start rounded-2xl rounded-bl-md bg-blk-card px-4 py-3.5"
            >
              {[0, 150, 300].map((delay) => (
                <span
                  key={delay}
                  style={{ animationDelay: `${delay}ms` }}
                  className="size-1.5 rounded-full bg-blk-muted motion-safe:animate-bounce"
                />
              ))}
            </div>
          ) : (
            <BlinkReply
              key={m.id}
              answer={m.answer}
              actions={actions}
              onPick={ask}
              busy={busy}
              animate={m.id >= firstNewId}
            />
          ),
        )}
      </main>

      {/* Ввод: чипы (после первого сообщения), поле, отправка */}
      <div className="sticky bottom-0 z-30 border-t border-blk-border/60 bg-blk-bg/90 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl">
        {messages.length > 0 && (
          <div className="pt-2.5">
            <Chips chips={chips} onPick={ask} disabled={busy} />
          </div>
        )}
        <form onSubmit={submit} className="flex items-center gap-2 px-3 pt-2.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Написать Blink…"
            aria-label="Вопрос для Blink"
            enterKeyHint="send"
            className="h-11 min-w-0 flex-1 rounded-xl border border-blk-border bg-[#17171b] px-3.5 text-sm text-blk-text outline-none placeholder:text-blk-muted focus:border-blk-accent/60"
          />
          {VOICE_MODE && (
            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              aria-label="Голосовой ввод"
              className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-blk-border bg-[#17171b] text-blk-muted active:text-blk-accent"
            >
              <Mic className="size-5" />
            </button>
          )}
          <button
            type="submit"
            disabled={!draft.trim() || busy}
            aria-label="Отправить"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blk-accent text-[#1a1014] transition-opacity active:scale-[0.97] disabled:opacity-40"
          >
            <SendHorizontal className="size-5" />
          </button>
        </form>
      </div>

      {historyOpen && (
        <Modal title="История" onClose={() => setHistoryOpen(false)}>
          <div className="px-4 py-3">
            {questions.length ? (
              <ul className="flex flex-col gap-1">
                {questions.map((q) => (
                  <li key={q.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryOpen(false);
                        document
                          .getElementById(messageId(q.id))
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left text-sm active:bg-[#17171b]"
                    >
                      <Clock className="size-4 shrink-0 text-blk-muted" />
                      <span className="min-w-0 flex-1 truncate">{q.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-sm text-blk-muted">
                Здесь появятся вопросы.
              </p>
            )}
            <p className="mt-2 px-2 text-sm text-blk-muted">
              Чат хранится только на этом устройстве — последние 50 сообщений за
              7 дней — и удаляется при выходе из аккаунта.
            </p>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={clearChat}
                disabled={busy}
                className={`${secondaryButtonClass} mt-3 w-full justify-center text-[#ff8fae]`}
              >
                <Trash2 className="size-4" />
                Очистить чат
              </button>
            )}
          </div>
        </Modal>
      )}

      {VOICE_MODE && voiceOpen && (
        <Modal
          title="Голосовой режим"
          size="full"
          onClose={() => setVoiceOpen(false)}
        >
          <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-8 px-6 text-center">
            <div className="relative flex size-36 items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-blk-accent/20 motion-safe:animate-ping" />
              <span className="absolute inset-4 rounded-full bg-blk-accent/25 motion-safe:animate-pulse" />
              <span className="relative flex size-24 items-center justify-center rounded-full bg-blk-accent text-[#1a1014] shadow-[0_0_60px_color-mix(in_srgb,var(--color-blk-accent)_45%,transparent)]">
                <Mic className="size-10" />
              </span>
            </div>
            <div>
              <p className="text-2xl font-semibold">Слушаю…</p>
              <p className="mt-2 text-sm text-blk-muted">
                Голосовой режим скоро
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVoiceOpen(false)}
              className="rounded-xl border border-blk-border px-5 py-2.5 text-sm text-blk-text active:bg-[#17171b]"
            >
              Написать текстом
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Карточка «Спроси Blink» на главном экране мобилки. */
function Chips({
  chips,
  onPick,
  disabled,
  wrap = false,
}: {
  chips: string[];
  onPick: (question: string) => void;
  disabled: boolean;
  /** true — в несколько строк (пустой экран), иначе — лента */
  wrap?: boolean;
}) {
  return (
    <div
      data-no-swipe
      className={
        wrap
          ? "flex flex-wrap gap-2"
          : "flex gap-2 overflow-x-auto px-3 [scrollbar-width:none]"
      }
    >
      {chips.map((chip) => (
        <button
          key={chip}
          type="button"
          disabled={disabled}
          onClick={() => onPick(chip)}
          className="shrink-0 rounded-full border border-blk-border bg-blk-card px-3.5 py-2 text-sm whitespace-nowrap text-[#c9c9cf] active:border-blk-accent/50 active:text-blk-accent disabled:opacity-50"
        >
          {chip}
        </button>
      ))}
    </div>
  );
}

const actionClass =
  "ml-11 flex items-center gap-1 self-start px-1 py-1 text-sm font-medium text-blk-accent";

function BlinkReply({
  answer,
  actions,
  onPick,
  busy,
  animate,
}: {
  answer: BlinkAnswer;
  actions: BlinkScreenProps["actions"];
  onPick: (question: string) => void;
  busy: boolean;
  /** Новый ответ — с анимацией появления; из истории — сразу на месте */
  animate: boolean;
}) {
  const go = answer.action && actions[answer.action.target];
  return (
    <div
      className={`flex max-w-[92%] flex-col gap-2 self-start ${
        animate ? "motion-safe:animate-[blk-fade-in_0.25s_ease-out]" : ""
      }`}
    >
      <div className="flex items-end gap-2">
        <BlinkMark />
        <div className="rounded-2xl rounded-bl-md bg-blk-card px-3.5 py-2.5">
          {answer.source === "ai" && (
            <span className="mb-1 flex items-center gap-1 text-sm font-medium text-blk-accent">
              <Sparkles className="size-3.5" aria-hidden />
              ИИ
            </span>
          )}
          <p className="text-sm leading-relaxed whitespace-pre-line">
            {answer.text}
          </p>
        </div>
      </div>
      {answer.card && (
        <div className="ml-11">
          <ReplyCard card={answer.card} />
        </div>
      )}
      {answer.action &&
        go &&
        (typeof go === "string" ? (
          <Link href={go} className={actionClass}>
            {answer.action.label}
            <ArrowRight className="size-3.5" />
          </Link>
        ) : (
          <button type="button" onClick={go} className={actionClass}>
            {answer.action.label}
            <ArrowRight className="size-3.5" />
          </button>
        ))}
      {answer.suggestions && (
        <div className="ml-11 flex flex-wrap gap-2">
          {answer.suggestions.map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => onPick(s)}
              className="rounded-full border border-blk-accent/30 bg-blk-accent/10 px-3 py-1.5 text-sm text-blk-accent disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ReplyCard({ card }: { card: BlinkCard }) {
  if (card.kind === "lessons")
    return (
      <div className="flex flex-col gap-2">
        <div className="px-1 text-sm text-blk-muted">{card.title}</div>
        {card.lessons.map((l) => (
          <div
            key={l.id}
            className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 ${
              l.live
                ? "border-blk-accent/50 bg-blk-accent/10"
                : "border-blk-border bg-blk-card"
            }`}
          >
            <div className="w-12 shrink-0 text-center tabular-nums">
              <div
                className={`text-sm font-semibold ${l.live ? "text-blk-accent" : ""}`}
              >
                {slots()[l.slot].start}
              </div>
              <div className="text-sm text-blk-muted">
                {slots()[l.slot].end}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{l.subject}</div>
              <div className="truncate text-sm text-blk-muted">
                {formatRoom(l.room)} ·{" "}
                {card.who === "group" ? l.group : l.teacher}
              </div>
            </div>
            {l.live && (
              <span className="shrink-0 rounded-full bg-blk-accent/15 px-2 py-0.5 text-sm font-medium text-blk-accent">
                Сейчас
              </span>
            )}
          </div>
        ))}
      </div>
    );

  if (card.kind === "grades")
    return (
      <ul className="divide-y divide-blk-border rounded-2xl border border-blk-border bg-blk-card">
        {card.results.map((r) => (
          <li
            key={r.subjectId}
            className="flex items-center gap-3 px-3.5 py-2.5 text-sm"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{r.subject}</span>
              <span className="block truncate text-sm text-blk-muted">
                РК1 {r.rk1 ?? "—"} · РК2 {r.rk2 ?? "—"} · экзамен{" "}
                {r.exam ?? "—"}
              </span>
            </span>
            <SubjectScore result={r} />
          </li>
        ))}
      </ul>
    );

  if (card.kind === "deadlines")
    return (
      <ul className="flex flex-col gap-2">
        {card.items.map((d) => (
          <li
            key={d.id}
            className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 ${
              d.overdue
                ? "border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06]"
                : "border-blk-border bg-blk-card"
            }`}
          >
            <CalendarClock
              className={`size-5 shrink-0 ${d.overdue ? "text-[#ff8fae]" : "text-blk-accent"}`}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{d.title}</div>
              <div className="truncate text-sm text-blk-muted">
                {d.subject} · {d.deadline}
              </div>
            </div>
            <span
              className={`shrink-0 text-sm ${d.overdue ? "text-[#ff8fae]" : "text-[#c9c9cf]"}`}
            >
              {d.overdue ? "Просрочено" : d.left.replace("осталось ", "")}
            </span>
          </li>
        ))}
      </ul>
    );

  if (card.kind === "absent")
    return (
      <div className="rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex items-center gap-2 border-b border-blk-border px-3.5 py-2.5 text-sm text-blk-muted">
          <UserX className="size-4 shrink-0 text-[#ff8fae]" />
          <span className="truncate">{card.title}</span>
        </div>
        <ul className="divide-y divide-blk-border">
          {card.students.map((s) => (
            <li
              key={s.id}
              className="flex items-center gap-3 px-3.5 py-2.5 text-sm"
            >
              <Avatar seed={s.id} name={s.name} />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="shrink-0 text-sm text-[#ff8fae]">
                Отсутствовал
              </span>
            </li>
          ))}
        </ul>
      </div>
    );

  if (card.kind === "submissions")
    return (
      <ul className="flex flex-col gap-2">
        {card.items.map((s) => (
          <li
            key={s.id}
            className="flex items-center gap-3 rounded-2xl border border-blk-border bg-blk-card px-3.5 py-3"
          >
            <Avatar seed={s.studentId} name={s.student} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{s.student}</div>
              <div className="truncate text-sm text-blk-muted">
                {s.assignment} · {s.group}
              </div>
            </div>
            <span
              className={`shrink-0 text-right text-sm ${s.late ? "text-amber-300" : "text-blk-muted"}`}
            >
              {s.submittedAt}
              {s.late && <span className="block">после срока</span>}
            </span>
          </li>
        ))}
      </ul>
    );

  if (card.kind === "groups")
    return (
      <div className="flex flex-col gap-2">
        {card.items.map((g) => {
          const behind = g.students
            .filter((s) => s.score !== null && s.score < card.behindBelow)
            .sort((a, b) => a.score! - b.score!);
          return (
            <div
              key={`${g.group}:${g.subject}`}
              className="rounded-2xl border border-blk-border bg-blk-card px-3.5 py-3"
            >
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <Users className="size-4 shrink-0 text-blk-accent" />
                    {g.group}
                  </div>
                  <div className="truncate text-sm text-blk-muted">
                    {g.subject}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-xl font-semibold tabular-nums">
                    {g.average ?? "—"}
                  </div>
                  <div className="text-sm text-blk-muted">средний</div>
                </div>
              </div>
              {behind.length > 0 ? (
                <ul className="mt-2.5 flex flex-col gap-1 border-t border-blk-border pt-2.5">
                  {behind.map((s) => (
                    <li key={s.id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-[#c9c9cf]">
                        {s.name}
                      </span>
                      <span className="shrink-0 font-semibold text-[#ff8fae] tabular-nums">
                        {s.score}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                g.average !== null && (
                  <div className="mt-2 text-sm text-emerald-300">
                    Отстающих нет
                  </div>
                )
              )}
            </div>
          );
        })}
      </div>
    );

  if (card.kind === "modules")
    return (
      <ul className="flex flex-col gap-2">
        {card.items.map((m) => {
          const parts = [
            m.assignments &&
              `${m.assignments} ${plural(m.assignments, ["задание", "задания", "заданий"])}`,
            m.files &&
              `${m.files} ${plural(m.files, ["файл", "файла", "файлов"])}`,
            m.videos && `${m.videos} видео`,
          ].filter(Boolean);
          return (
            <li
              key={m.id}
              className="flex items-center gap-3 rounded-2xl border border-blk-border bg-blk-card px-3.5 py-3"
            >
              <Layers className="size-5 shrink-0 text-blk-accent" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium">
                    {m.title}
                  </span>
                  {m.checkpoint && (
                    <span className="shrink-0 rounded-full bg-blk-accent/15 px-1.5 text-sm text-blk-accent">
                      {m.checkpoint}
                    </span>
                  )}
                  {m.hidden && (
                    <EyeOff
                      aria-label="Скрыт от студентов"
                      className="size-3.5 shrink-0 text-blk-muted"
                    />
                  )}
                </div>
                <div className="truncate text-sm text-blk-muted">
                  {card.who === "teacher" ? `${m.group} · ` : ""}
                  {m.subject}
                  {parts.length ? ` · ${parts.join(", ")}` : " · пусто"}
                </div>
              </div>
              {m.pending > 0 && (
                <span
                  className={`shrink-0 text-sm ${card.who === "teacher" ? "text-amber-300" : "text-blk-accent"}`}
                >
                  {card.who === "teacher"
                    ? `${m.pending} на проверке`
                    : `не сдано ${m.pending}`}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    );

  // «Я опаздываю»: идущая (или ближайшая сегодня) пара
  const { lesson, minutes, lateAfter } = card;
  const status =
    minutes < 0
      ? { label: `Начнётся через ${-minutes} мин`, tone: "text-emerald-300" }
      : minutes <= lateAfter
        ? {
            label: `Без опоздания ещё ${Math.max(1, lateAfter - minutes)} мин`,
            tone: "text-amber-300",
          }
        : { label: "Отметка — «опоздал»", tone: "text-[#ff8fae]" };
  return (
    <div className="rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#1c1c21] to-[#121215] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blk-accent/15 px-2.5 py-1 text-sm font-medium text-blk-accent">
          {minutes >= 0 && (
            <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
          )}
          {minutes >= 0 ? "Идёт сейчас" : "Скоро"}
        </span>
        <span className={`text-sm font-medium ${status.tone}`}>
          {status.label}
        </span>
      </div>
      <div className="mt-3 text-lg leading-tight font-semibold">
        {lesson.subject}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-[#0f0f12]/70 px-3 py-2.5">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <Clock className="size-3" />
            {minutes >= 0 ? "Прошло" : "Начало"}
          </div>
          <div className="mt-0.5 text-xl font-semibold tabular-nums">
            {minutes >= 0 ? `${minutes} мин` : slots()[lesson.slot].start}
          </div>
        </div>
        <div className="rounded-xl bg-[#0f0f12]/70 px-3 py-2.5">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <MapPin className="size-3" />
            Кабинет
          </div>
          <div className="mt-0.5 truncate text-xl font-semibold">
            {lesson.room}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2 text-sm text-[#c9c9cf]">
        <User className="size-4 text-blk-accent" />
        {lesson.teacher}
      </div>
    </div>
  );
}
