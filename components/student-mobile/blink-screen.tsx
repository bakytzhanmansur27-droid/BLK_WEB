"use client";

import {
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  Clock,
  History,
  MapPin,
  Mic,
  SendHorizontal,
  Sparkles,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatRoom, slots } from "@/lib/data";
import {
  answer,
  BLINK_CHIPS,
  contextHint,
  greeting,
  type BlinkAnswer,
  type BlinkCard,
  type BlinkContext,
  type BlinkTarget,
} from "@/lib/blink";
import { isOverdue, useCurrentStudent } from "@/components/student/data";
import { SubjectScore } from "@/components/student/subject-progress";
import { useAssignments } from "@/components/student/use-solution-upload";
import { Modal } from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { MyProfileProvider, useMyProfile } from "./my-profile";
import { pendingByUrgency, timeLeft } from "./study-screen";
import { useSwipeNav } from "./use-swipe-nav";

/** Кнопка под ответом → экран мобилки (/m/student#…, см. mobile-app.tsx). */
const TARGET_HREF: Record<BlinkTarget, string> = {
  schedule: "/m/student#schedule",
  grades: "/m/student#grades",
  study: "/m/student#study",
};

type Message =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "blink"; answer: BlinkAnswer }
  | { id: number; role: "pending" };

const messageId = (id: number) => `blink-msg-${id}`;

export function BlinkApp() {
  return (
    <MyProfileProvider>
      <BlinkScreen />
    </MyProfileProvider>
  );
}

/**
 * Снимок данных студента для Blink — теми же функциями, что и экраны
 * мобилки (useCurrentStudent, задания по срочности, timeLeft).
 */
function useBlinkContext() {
  const { student, lessons, results, gpa } = useCurrentStudent();
  const { assignments } = useAssignments();
  const { profile } = useMyProfile();
  const name = profile?.nickname ?? student.name.split(" ")[0];

  return (now: Date): BlinkContext => ({
    now,
    name,
    group: student.group,
    lessons,
    results,
    gpa,
    deadlines: pendingByUrgency(assignments, now).map((a) => ({
      id: a.id,
      title: a.title,
      subject: a.subject,
      deadlineAt: a.deadlineAt,
      deadline: a.deadline,
      overdue: isOverdue(a, now),
      left: timeLeft(a.deadlineAt, now),
    })),
  });
}

function BlinkScreen() {
  const router = useRouter();
  const now = useNow();
  const contextAt = useBlinkContext();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const nextId = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  const busy = messages.some((m) => m.role === "pending");

  function back() {
    if (window.history.length > 1) router.back();
    else router.replace("/m/student");
  }

  useSwipeNav(paneRef, {
    enabled: !historyOpen && !voiceOpen,
    onPrev: back,
    onNext: null,
  });

  // Новое сообщение — прокрутить к нему
  useEffect(() => {
    if (messages.length)
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setDraft("");
    const userId = nextId.current++;
    const pendingId = nextId.current++;
    setMessages((list) => [
      ...list,
      { id: userId, role: "user", text },
      { id: pendingId, role: "pending" },
    ]);
    let reply: BlinkAnswer;
    try {
      reply = await answer(text, contextAt(new Date()));
    } catch {
      reply = {
        text: "Не получилось ответить — попробуй ещё раз.",
        suggestions: BLINK_CHIPS,
      };
    }
    setMessages((list) =>
      list.map((m) =>
        m.id === pendingId
          ? { id: pendingId, role: "blink", answer: reply }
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
      <header className="sticky top-0 z-30 border-b border-blk-border/60 bg-blk-bg/85 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={back}
            aria-label="Назад"
            className="rounded-xl p-2 text-blk-accent active:bg-[#17171b]"
          >
            <ChevronLeft className="size-5" />
          </button>
          <BlinkMark />
          <div className="min-w-0 flex-1">
            <h1 className="text-base leading-tight font-semibold">Blink</h1>
            <div className="flex items-center gap-1.5 truncate text-sm text-blk-muted">
              твой учебный ассистент ·
              <span className="flex items-center gap-1 text-emerald-300">
                <span className="size-1.5 rounded-full bg-emerald-300" />
                онлайн
              </span>
            </div>
          </div>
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
        </div>
      </header>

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
            <Chips onPick={ask} disabled={busy} wrap />
          </div>
        )}

        {messages.map((m) =>
          m.role === "user" ? (
            <div
              key={m.id}
              id={messageId(m.id)}
              className="max-w-[85%] scroll-mt-24 self-end rounded-2xl rounded-br-md bg-blk-accent px-3.5 py-2.5 text-sm font-medium text-[#1a1014] motion-safe:animate-[blk-fade-in_0.2s_ease-out]"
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
            <BlinkReply key={m.id} answer={m.answer} onPick={ask} busy={busy} />
          ),
        )}
        <div ref={endRef} />
      </main>

      {/* Ввод: чипы (после первого сообщения), поле, микрофон, отправка */}
      <div className="sticky bottom-0 z-30 border-t border-blk-border/60 bg-blk-bg/90 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl">
        {messages.length > 0 && (
          <div className="pt-2.5">
            <Chips onPick={ask} disabled={busy} />
          </div>
        )}
        <form onSubmit={submit} className="flex items-center gap-2 px-3 pt-2.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Написать Blink…"
            aria-label="Вопрос для Blink"
            enterKeyHint="send"
            maxLength={300}
            className="h-11 min-w-0 flex-1 rounded-xl border border-blk-border bg-[#17171b] px-3.5 text-sm text-blk-text outline-none placeholder:text-blk-muted focus:border-blk-accent/60"
          />
          <button
            type="button"
            onClick={() => setVoiceOpen(true)}
            aria-label="Голосовой ввод"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-blk-border bg-[#17171b] text-blk-muted active:text-blk-accent"
          >
            <Mic className="size-5" />
          </button>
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
                      <span className="min-w-0 flex-1 truncate">
                        {q.text}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-sm text-blk-muted">
                Здесь появятся твои вопросы. История живёт, пока открыт этот
                экран.
              </p>
            )}
          </div>
        </Modal>
      )}

      {voiceOpen && (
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

/** Знак Blink: искра на акцентном градиенте. */
export function BlinkMark({ large = false }: { large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center bg-linear-to-br from-blk-accent to-(--blk-accent-deep) text-[#1a1014] shadow-[0_0_24px_color-mix(in_srgb,var(--color-blk-accent)_30%,transparent)] ${
        large ? "size-14 rounded-2xl" : "size-9 rounded-xl"
      }`}
    >
      <Sparkles className={large ? "size-7" : "size-4.5"} />
    </span>
  );
}

function Chips({
  onPick,
  disabled,
  wrap = false,
}: {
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
      {BLINK_CHIPS.map((chip) => (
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

function BlinkReply({
  answer,
  onPick,
  busy,
}: {
  answer: BlinkAnswer;
  onPick: (question: string) => void;
  busy: boolean;
}) {
  return (
    <div className="flex max-w-[92%] flex-col gap-2 self-start motion-safe:animate-[blk-fade-in_0.25s_ease-out]">
      <div className="flex items-end gap-2">
        <BlinkMark />
        <p className="rounded-2xl rounded-bl-md bg-blk-card px-3.5 py-2.5 text-sm leading-relaxed">
          {answer.text}
        </p>
      </div>
      {answer.card && (
        <div className="ml-11">
          <ReplyCard card={answer.card} />
        </div>
      )}
      {answer.action && (
        <Link
          href={TARGET_HREF[answer.action.target]}
          className="ml-11 flex items-center gap-1 self-start px-1 py-1 text-sm font-medium text-blk-accent"
        >
          {answer.action.label}
          <ArrowRight className="size-3.5" />
        </Link>
      )}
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
                {formatRoom(l.room)} · {l.teacher}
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
