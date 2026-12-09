"use client";

import {
  ArrowDown,
  ArrowRight,
  CalendarClock,
  Clock,
  EyeOff,
  History,
  Layers,
  MapPin,
  Mic,
  PanelLeftOpen,
  SquarePen,
  RotateCcw,
  ArrowUp,
  Sparkles,
  Brain,
  Trash2,
  User,
  UserX,
  Users,
} from "lucide-react";
import Link from "next/link";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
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
  FIRST_CHAT_ID,
  loadBlinkChats,
  loadBlinkHistory,
  saveBlinkHistory,
  selectBlinkChat,
  startBlinkChat,
  type StoredBlinkMessage,
} from "@/lib/blink/history";
import {
  attachmentsLabel,
  earlierAttachmentsFor,
  type BlinkAttachment,
} from "@/lib/blink/attachments";
import { removeAttachments } from "@/lib/blink/attachments-client";
import { signInAgain } from "@/lib/blink/ai";
import { memoryChanged } from "@/lib/blink/memory-client";
import { useAccountKey, useDataStatus } from "@/lib/data/provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  AttachButton,
  AttachScrim,
  DraftStrip,
  MessageAttachments,
  PhotoViewer,
  useDraftAttachments,
  type AttachOwner,
} from "./attachments";
import { SubjectScore } from "@/components/student/subject-progress";
import { useSwipeNav } from "@/components/student-mobile/use-swipe-nav";
import { Avatar } from "@/components/ui/avatar";
import { Modal, secondaryButtonClass } from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import {
  BLINK_NARROW,
  BLINK_ROOT,
  BlinkHeader,
  BlinkMark,
} from "./blink-entry";
import { closeBlink, takeBlinkQuestion } from "./use-blink-open";
import { useChatViewport, useStickToEnd } from "./use-chat-viewport";
import { BlinkMarkdown } from "./markdown";
import { BlinkChatPanel, useBlinkChats } from "./chat-panel";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Экран Blink — общий для мобилок студента (/m/student#blink) и
 * преподавателя (/m/teacher#blink) и веб-кабинета студента (/student#blink,
 * `wide`): экран внутри кабинета, открыт, пока в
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
  /** Веб-кабинет: колонка шире, остальное то же */
  wide?: boolean;
};

/** Сообщения с отметкой времени хранятся на устройстве (lib/blink/history.ts). */
/** pending.text — ответ ИИ, который ещё печатается (стриминг). */
type Message =
  StoredBlinkMessage | { id: number; role: "pending"; text?: string };

/** «Blink печатает…» под текстом, который ещё приходит. */
function TypingLabel() {
  return (
    <span
      role="status"
      className="ml-11 flex items-center gap-1.5 text-sm text-blk-muted"
    >
      <span className="flex gap-0.5" aria-hidden>
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            style={{ animationDelay: `${delay}ms` }}
            className="size-1 rounded-full bg-blk-muted motion-safe:animate-bounce"
          />
        ))}
      </span>
      {tr("common.blink_screen.blink_pechataet")}…
    </span>
  );
}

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
      out.push({
        // Только файлы — в истории модели их имена вместо текста
        question:
          m.text ||
          (m.attachments?.length ? attachmentsLabel(m.attachments) : ""),
        answer: next.answer,
      });
  });
  return out;
}

/**
 * История чата — на устройстве, своя у каждого аккаунта: другой аккаунт —
 * BlinkChat с его историей.
 */
export function BlinkScreen(props: BlinkScreenProps) {
  const account = useAccountKey(props.role);
  if (props.wide)
    return <WideBlink key={account ?? ""} account={account} {...props} />;
  return <BlinkChat key={account ?? ""} account={account} {...props} />;
}

/** Ширина панели чатов веба (от 1024 px — рядом с чатом). */
const PANEL_PX = 272;
/** Панель свёрнута — на устройстве, не blk:* (выход её не сбрасывает). */
const PANEL_KEY = "blk-blink-panel";
const DESKTOP_QUERY = "(min-width: 1024px)";

function useDesktop() {
  return useSyncExternalStore(
    (on) => {
      const mq = window.matchMedia(DESKTOP_QUERY);
      mq.addEventListener("change", on);
      return () => mq.removeEventListener("change", on);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
}

/**
 * Blink веб-кабинета как чат: слева панель чатов (от 1024 px — рядом,
 * сворачивается; уже — выезжает по кнопке), справа — открытый чат на всю
 * ширину с колонкой сообщений ~760 px. Чаты — на устройстве (history.ts).
 */
function WideBlink(props: BlinkScreenProps & { account: string | null }) {
  const { account, active } = props;
  const chats = useBlinkChats(account);
  const desktop = useDesktop();
  const [pinned, setPinned] = useState(() => {
    try {
      return window.localStorage.getItem(PANEL_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = desktop ? pinned : drawer;

  function toggle() {
    if (!desktop) return setDrawer((v) => !v);
    const next = !pinned;
    setPinned(next);
    try {
      window.localStorage.setItem(PANEL_KEY, next ? "1" : "0");
    } catch {
      // Недоступно — выбор живёт до перезагрузки
    }
  }
  const select = (id: string) => {
    if (account && !busy) selectBlinkChat(account, id);
    setDrawer(false);
  };
  const startNew = () => {
    if (account && !busy) startBlinkChat(account);
    setDrawer(false);
  };

  // Escape закрывает выезжающую панель
  useEffect(() => {
    if (!drawer || !active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, active]);

  const chatId = chats.active || FIRST_CHAT_ID;
  const side = desktop && pinned ? `${PANEL_PX}px` : "0px";
  return (
    <div style={{ "--blink-side": side } as CSSProperties} className="contents">
      {!desktop && drawer && (
        <div
          aria-hidden
          onClick={() => setDrawer(false)}
          className="fixed inset-0 z-40 bg-black/55 motion-safe:animate-[blk-fade-in_0.2s_ease-out]"
        />
      )}
      {account && shown && (
        <aside
          data-blink-panel
          data-drawer={!desktop || undefined}
          style={{ width: PANEL_PX }}
          className={`g-blink-panel fixed inset-y-0 left-0 flex flex-col text-blk-text ${desktop ? "z-30" : "z-50 shadow-2xl motion-safe:animate-[blk-drawer-in_0.2s_cubic-bezier(0.32,0.72,0,1)]"}`}
        >
          <BlinkChatPanel
            account={account}
            chats={chats}
            busy={busy}
            onSelect={select}
            onNew={startNew}
            onCollapse={() => (desktop ? toggle() : setDrawer(false))}
            collapseLabel={tr("common.blink_chats.svernut")}
          />
        </aside>
      )}
      <BlinkChat
        key={chatId}
        {...props}
        chatId={chatId}
        onBusyChange={setBusy}
        panel={{ shown, toggle, onNew: startNew }}
      />
    </div>
  );
}

function BlinkChat({
  role,
  contextAt,
  actions,
  active,
  wide = false,
  account,
  chatId,
  onBusyChange,
  panel,
}: BlinkScreenProps & {
  account: string | null;
  /** Чат из панели (веб); без него — открытый на устройстве */
  chatId?: string;
  onBusyChange?: (busy: boolean) => void;
  /** Веб: панель чатов — кнопки в шапке вместо окна «История» */
  panel?: { shown: boolean; toggle: () => void; onNew: () => void };
}) {
  const now = useNow();
  const chips = BLINK_CHIPS[role];
  const [threadId] = useState(
    () => chatId ?? (account ? loadBlinkChats(account).active : FIRST_CHAT_ID),
  );
  const [restored] = useState(() =>
    account ? loadBlinkHistory(account, undefined, undefined, threadId) : [],
  );
  // Новые сообщения — после восстановленных; анимация появления — только у них
  const [firstNewId] = useState(() =>
    restored.reduce((max, m) => Math.max(max, m.id + 1), 0),
  );
  const [messages, setMessages] = useState<Message[]>(restored);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const nextId = useRef(firstNewId);
  const shownCount = useRef(messages.length);
  const rootRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const busy = messages.some((m) => m.role === "pending");
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);
  // Вложения — только с Supabase (в демо нет ни Storage, ни ИИ)
  const status = useDataStatus();
  const user = status.state === "ready" ? status.user : null;
  const owner: AttachOwner | null =
    isSupabaseConfigured && user?.institutionId
      ? { uid: user.id, institutionId: user.institutionId }
      : null;
  const files = useDraftAttachments(owner);
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(
    null,
  );

  const [attachOpen, setAttachOpen] = useState(false);
  // Поле ввода в фокусе на сенсорном экране — клавиатура открыта
  const [focused, setFocused] = useState(false);
  const [coarse] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches,
  );
  const typing = focused && coarse;

  useSwipeNav(paneRef, {
    enabled: active && !historyOpen && !voiceOpen && !photo && !attachOpen,
    onPrev: () => closeBlink(),
    onNext: null,
  });

  // История — на устройство (без «печатает…»)
  useEffect(() => {
    if (account)
      saveBlinkHistory(
        account,
        messages.filter((m): m is StoredBlinkMessage => m.role !== "pending"),
        undefined,
        undefined,
        threadId,
      );
  }, [account, messages, threadId]);

  function clearChat() {
    // Файлы сообщений — из Storage сразу (иначе их удалит сервер через 7 дней)
    void removeAttachments(
      messages.flatMap((m) =>
        m.role === "user" ? (m.attachments ?? []).map((a) => a.path) : [],
      ),
    );
    setMessages([]);
    if (account) clearBlinkHistory(account, undefined, threadId);
    setHistoryOpen(false);
  }

  // Высота — по видимой области, страница не прокручивается (клавиатура iOS)
  useChatViewport(rootRef, active);
  // Ответ печатается — низ на экране, только если читатель и так внизу
  const { away, unread, scrollToEnd } = useStickToEnd(
    paneRef,
    contentRef,
    active,
  );

  // Чат на экране (открыли или вернулись) — сразу внизу, без анимации прокрутки
  useLayoutEffect(() => {
    if (active) scrollToEnd("instant");
  }, [active, scrollToEnd]);

  // Своё сообщение — плавно к нему (до ResizeObserver: лента снова следует за низом)
  useLayoutEffect(() => {
    if (active && messages.length > shownCount.current) scrollToEnd("smooth");
    shownCount.current = messages.length;
  }, [active, messages.length, scrollToEnd]);

  /** Ответ на месте pendingId; сбой с вложениями — с кнопкой «Повторить». */
  async function reply(
    pendingId: number,
    text: string,
    attachments: BlinkAttachment[],
  ) {
    const pairs = dialog(messages);
    const history = aiHistory(pairs);
    // Названия с карточек последних ответов: «как подготовиться к этим задачам»
    const shown = shownCards(pairs);
    // «Blink запомнил» приходит уже после ответа (поток дочитывается фоном)
    let remembered = false;
    const onMemory = () => {
      remembered = true;
      memoryChanged();
      setMessages((list) =>
        list.map((m) =>
          m.id === pendingId && m.role === "blink"
            ? { ...m, answer: { ...m.answer, remembered: true } }
            : m,
        ),
      );
    };
    let result: BlinkAnswer;
    try {
      result = await answer(
        text,
        contextAt(new Date()),
        history,
        shown,
        attachments,
        // Без новых файлов — последние файлы диалога: «что на картинке»
        attachments.length ? [] : earlierAttachmentsFor(text, messages),
        // Текст ответа ИИ по мере генерации — на месте «печатает…»
        (textSoFar) =>
          setMessages((list) =>
            list.map((m) =>
              m.id === pendingId && m.role === "pending"
                ? { id: pendingId, role: "pending", text: textSoFar }
                : m,
            ),
          ),
        onMemory,
      );
      if (remembered) result = { ...result, remembered: true };
    } catch {
      result = {
        text: tr("common.blink_screen.ne_poluchilos_otvetit_esche_raz", {
          value: valueLabel(
            role === "student"
              ? tr("common.blink_screen.poprobuy")
              : tr("common.blink_screen.poprobuyte"),
          ),
        }),
        retryable: true,
      };
    }
    // Сбой, после которого можно повторить («Blink перегружен», сеть, частота):
    // «Повторить» под ответом с тем же вопросом — сообщение пользователя не
    // теряется. Файлы уже в Storage — повтор отправит их же, без новой загрузки
    if (result.retryable)
      result = { ...result, retry: { question: text, attachments } };
    setMessages((list) =>
      list.map((m) =>
        m.id === pendingId
          ? { id: pendingId, at: Date.now(), role: "blink", answer: result }
          : m,
      ),
    );
  }

  async function ask(question: string, attachments: BlinkAttachment[] = []) {
    const text = question.trim();
    if ((!text && !attachments.length) || busy) return;
    const userId = nextId.current++;
    const pendingId = nextId.current++;
    setMessages((list) => [
      ...list,
      {
        id: userId,
        at: Date.now(),
        role: "user",
        text,
        ...(attachments.length ? { attachments } : {}),
      },
      { id: pendingId, role: "pending" },
    ]);
    await reply(pendingId, text, attachments);
  }

  /** «Повторить» под сбоем: тот же вопрос с теми же файлами на месте ответа. */
  async function retry(
    replyId: number,
    again: NonNullable<BlinkAnswer["retry"]>,
  ) {
    if (busy) return;
    setMessages((list) =>
      list.map((m) =>
        m.id === replyId ? { id: replyId, role: "pending" } : m,
      ),
    );
    await reply(replyId, again.question, again.attachments);
  }

  /** Отправка из поля: false — нечего или нельзя отправить (поле не чистится). */
  function send(text: string) {
    if (busy || files.uploading || (!text.trim() && !files.drafts.length))
      return false;
    void ask(text, files.take());
    return true;
  }

  // Стабильные обработчики для MessageItem (memo): последние ask / retry — из ref
  const handlers = useRef({ ask, retry });
  useLayoutEffect(() => {
    handlers.current = { ask, retry };
  });
  const onRetry = useCallback(
    (id: number, again: NonNullable<BlinkAnswer["retry"]>) =>
      void handlers.current.retry(id, again),
    [],
  );
  const onOpenPhoto = useCallback(
    (src: string, name: string) => setPhoto({ src, name }),
    [],
  );

  // Вопрос из openBlink(question) (чипы экрана экзамена) — отправить сразу,
  // как только чат открыт и знает время
  const ready = now !== null;
  useEffect(() => {
    if (!active || !ready) return;
    const queued = takeBlinkQuestion();
    if (queued) void handlers.current.ask(queued);
  }, [active, ready]);

  const ctx = now ? contextAt(now) : null;
  const hint = ctx ? contextHint(ctx) : null;
  const questions = messages.filter((m) => m.role === "user");

  return (
    <div
      ref={rootRef}
      data-blink-root
      className={`${BLINK_ROOT} ${wide ? "left-[var(--blink-side,0px)]" : ""}`}
    >
      <div
        data-blink-wide={wide || undefined}
        className={`g-transparent mx-auto flex h-full w-full flex-col bg-blk-bg text-blk-text ${wide ? "" : BLINK_NARROW}`}
      >
        <BlinkHeader role={role}>
          {panel ? (
            !panel.shown && (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={panel.toggle}
                  aria-label={tr("common.blink_chats.pokazat")}
                  title={tr("common.blink_chats.pokazat")}
                  className="rounded-xl p-2 text-blk-muted hover:text-blk-text"
                >
                  <PanelLeftOpen className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={panel.onNew}
                  disabled={busy}
                  aria-label={tr("common.blink_chats.novyy_chat")}
                  title={tr("common.blink_chats.novyy_chat")}
                  className="rounded-xl p-2 text-blk-muted hover:text-blk-text disabled:opacity-50"
                >
                  <SquarePen className="size-5" />
                </button>
              </span>
            )
          ) : (
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-label={tr("common.blink_screen.istoriya_voprosov")}
            className="relative rounded-xl p-2 text-blk-muted active:bg-(--blk-surface)"
          >
            <History className="size-5" />
            {questions.length > 0 && (
              <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-blk-accent" />
            )}
          </button>
          )}
        </BlinkHeader>

        {/* Прокручивается только лента; шапка и поле ввода — на месте */}
        <main
          ref={paneRef}
          data-blink-scroll
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        >
          <div
            ref={contentRef}
            className={`flex min-h-full flex-col gap-3 pt-4 pb-4 ${wide ? WIDE_GUTTER : "px-4"}`}
          >
            {/* Веб: приветствие и подсказки по центру, как в ChatGPT */}
            {messages.length === 0 && wide && (
              <WideEmpty
                greetingText={now && ctx ? greeting(now, ctx.name) : null}
                hint={hint}
                chips={chips}
                busy={busy}
                onAsk={(q) => void ask(q)}
              />
            )}
            {/* Приветствие и подсказка — до первого сообщения */}
            {messages.length === 0 && !wide && (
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
                <Chips chips={chips} onPick={ask} disabled={busy} bleed />
              </div>
            )}

            {messages.map((m, i) => (
              <MessageItem
                key={m.id}
                message={m}
                deferred={i < messages.length - KEEP_RENDERED}
                animate={m.id >= firstNewId}
                previews={files.previews}
                actions={actions}
                busy={busy}
                onRetry={onRetry}
                onOpenPhoto={onOpenPhoto}
              />
            ))}
          </div>
        </main>

        {/*
        Под меню скрепки — затемнение на весь экран (и на шапку: тот же
        z-30, но позже в разметке); поле ввода с меню — следующее, выше него
      */}
        {attachOpen && <AttachScrim onClose={() => setAttachOpen(false)} />}

        {/* Ввод: чипы (после первого сообщения), поле, отправка */}
        {/* Клавиатура открыта (data-kb) — без отступа safe-area снизу */}
        <div
          className={`g-composer relative z-30 shrink-0 border-t border-blk-border/60 bg-blk-bg/90 pb-[max(0.75rem,env(safe-area-inset-bottom))] group-data-kb/blink:pb-2 ${wide ? WIDE_GUTTER : ""}`}
        >
          <JumpToEnd
            shown={away}
            unread={unread}
            onClick={() => scrollToEnd("smooth")}
          />
          {messages.length > 0 && (
            // Поле в фокусе на телефоне (клавиатура открыта) — ряд чипов
            // сворачивается: ленте нужно место. blur — возвращается
            <div
              data-blink-chips-row
              data-hidden={typing || undefined}
              inert={typing}
              className={`grid transition-[grid-template-rows,opacity] duration-150 ease-out motion-reduce:transition-none ${
                typing
                  ? "grid-rows-[0fr] opacity-0"
                  : "grid-rows-[1fr] opacity-100"
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="pt-2.5">
                  <Chips chips={chips} onPick={ask} disabled={busy} />
                </div>
              </div>
            </div>
          )}
          <Composer
            busy={busy}
            uploading={files.uploading}
            hasFiles={files.drafts.length > 0}
            onSend={send}
            onFocusChange={setFocused}
            top={<DraftStrip drafts={files.drafts} onRemove={files.remove} />}
            leading={
              owner && (
                <AttachButton
                  onFiles={files.add}
                  disabled={busy || files.full}
                  open={attachOpen}
                  onOpenChange={setAttachOpen}
                />
              )
            }
            trailing={
              VOICE_MODE && (
                <button
                  type="button"
                  onClick={() => setVoiceOpen(true)}
                  aria-label={tr("common.blink_screen.golosovoy_vvod")}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full text-blk-muted active:text-blk-accent"
                >
                  <Mic className="size-5" />
                </button>
              )
            }
          />
        </div>

        {historyOpen && (
          <Modal
            title={tr("common.blink_screen.istoriya")}
            onClose={() => setHistoryOpen(false)}
          >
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
                        className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left text-sm active:bg-(--blk-surface)"
                      >
                        <Clock className="size-4 shrink-0 text-blk-muted" />
                        <span className="min-w-0 flex-1 truncate">
                          {q.text || attachmentsLabel(q.attachments ?? [])}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-4 text-center text-sm text-blk-muted">
                  {tr("common.blink_screen.zdes_poyavyatsya_voprosy")}
                </p>
              )}
              <p className="mt-2 px-2 text-sm text-blk-muted">
                {tr("common.blink_screen.chat_hranitsya_tolko_na_etom")}
              </p>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={clearChat}
                  disabled={busy}
                  className={`${secondaryButtonClass} mt-3 w-full justify-center text-[#ff8a94]`}
                >
                  <Trash2 className="size-4" />
                  {tr("common.blink_screen.ochistit_chat")}
                </button>
              )}
            </div>
          </Modal>
        )}

        {photo && <PhotoViewer photo={photo} onClose={() => setPhoto(null)} />}

        {VOICE_MODE && voiceOpen && (
          <Modal
            title={tr("common.blink_screen.golosovoy_rezhim")}
            size="full"
            onClose={() => setVoiceOpen(false)}
          >
            <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-8 px-6 text-center">
              <div className="relative flex size-36 items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-blk-accent/20 motion-safe:animate-ping" />
                <span className="absolute inset-4 rounded-full bg-blk-accent/25 motion-safe:animate-pulse" />
                <span className="relative flex size-24 items-center justify-center rounded-full bg-blk-accent text-(--blk-on-accent) shadow-[0_0_60px_color-mix(in_srgb,var(--color-blk-accent)_45%,transparent)]">
                  <Mic className="size-10" />
                </span>
              </div>
              <div>
                <p className="text-2xl font-semibold">
                  {tr("common.blink_screen.slushayu")}
                </p>
                <p className="mt-2 text-sm text-blk-muted">
                  {tr("common.blink_screen.golosovoy_rezhim_skoro")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVoiceOpen(false)}
                className="rounded-xl border border-blk-border px-5 py-2.5 text-sm text-blk-text active:bg-(--blk-surface)"
              >
                {tr("common.blink_screen.napisat_tekstom")}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
}

/** Веб: колонка ленты и поля ввода ~760 px по центру, прокрутка — у края окна. */
const WIDE_GUTTER = "px-[max(1rem,calc((100%-760px)/2))]";

/** Пустой чат веба: знак, приветствие, подсказка по данным и быстрые вопросы. */
function WideEmpty({
  greetingText,
  hint,
  chips,
  busy,
  onAsk,
}: {
  greetingText: string | null;
  hint: { text: string; question: string } | null;
  chips: string[];
  busy: boolean;
  onAsk: (question: string) => void;
}) {
  return (
    <div
      data-blink-empty
      className="flex flex-1 flex-col items-center justify-center gap-6 py-8 text-center motion-safe:animate-[blk-fade-in_0.3s_ease-out]"
    >
      <BlinkMark large />
      {greetingText ? (
        <p className="text-3xl leading-tight font-semibold tracking-tight">
          {greetingText}
        </p>
      ) : (
        <div className="h-9 w-72 animate-pulse rounded-2xl bg-blk-card" />
      )}
      {hint && (
        <button
          type="button"
          onClick={() => onAsk(hint.question)}
          className="g-pressable flex w-full max-w-xl items-center gap-3 rounded-2xl border border-blk-accent/30 bg-blk-accent/10 px-4 py-3 text-left"
        >
          <Sparkles className="size-5 shrink-0 text-blk-accent" />
          <span className="min-w-0 flex-1 text-sm">{hint.text}</span>
          <ArrowRight className="size-4 shrink-0 text-blk-accent" />
        </button>
      )}
      <div className="flex w-full max-w-xl flex-wrap justify-center gap-2">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={busy}
            onClick={() => onAsk(chip)}
            className="g-pressable rounded-full border border-blk-border bg-(--blk-surface) px-4 py-2.5 text-sm text-[#c9c9cf] hover:border-blk-accent/50 hover:text-blk-text disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Последние столько сообщений рисуются всегда; давние — content-visibility. */
const KEEP_RENDERED = 12;

/** Markdown печатающегося ответа — не чаще раза в ~90 мс (не на каждый кусок). */
const STREAM_RENDER_MS = 90;

function StreamingMarkdown({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  const last = useRef(0);
  useEffect(() => {
    if (text === shown) return;
    const wait = Math.max(0, last.current + STREAM_RENDER_MS - Date.now());
    const timer = setTimeout(() => {
      last.current = Date.now();
      setShown(text);
    }, wait);
    return () => clearTimeout(timer);
  }, [text, shown]);
  return <BlinkMarkdown text={shown} />;
}

/**
 * Одно сообщение ленты. memo: при стриминге и наборе текста перерисовывается
 * только печатающийся ответ (обработчики — стабильные, сообщения — те же
 * объекты). Давние (deferred) браузер не рисует, пока они вне экрана;
 * запомненная высота (contain-intrinsic-size: auto) — без прыжков прокрутки.
 */
const MessageItem = memo(function MessageItem({
  message: m,
  deferred,
  animate,
  previews,
  actions,
  busy,
  onRetry,
  onOpenPhoto,
}: {
  message: Message;
  deferred: boolean;
  animate: boolean;
  previews: Map<string, string>;
  actions: BlinkScreenProps["actions"];
  busy: boolean;
  onRetry: (id: number, again: NonNullable<BlinkAnswer["retry"]>) => void;
  onOpenPhoto: (src: string, name: string) => void;
}) {
  const item =
    m.role === "user" ? (
      <div
        id={messageId(m.id)}
        className={`flex max-w-[85%] min-w-0 scroll-mt-4 flex-col items-end gap-1.5 self-end ${
          animate ? "motion-safe:animate-[blk-fade-in_0.2s_ease-out]" : ""
        }`}
      >
        {m.attachments?.length ? (
          <MessageAttachments
            files={m.attachments}
            previews={previews}
            onOpenPhoto={onOpenPhoto}
          />
        ) : null}
        {m.text && (
          <div
            data-blink-user-text
            className="blink-text max-w-full min-w-0 rounded-2xl rounded-br-md bg-blk-accent px-3.5 py-2.5 text-sm font-medium break-words whitespace-pre-wrap text-(--blk-on-accent) [overflow-wrap:anywhere]"
          >
            {m.text}
          </div>
        )}
      </div>
    ) : m.role === "pending" ? (
      m.text ? (
        // Стриминг: текст по мере генерации и «Blink печатает…»
        <div
          aria-busy
          data-blink-streaming
          className="flex max-w-[92%] min-w-0 flex-col gap-2 self-start"
        >
          <div className="flex min-w-0 items-end gap-2">
            <BlinkMark />
            <div
              data-blink-bubble
              className="min-w-0 rounded-2xl rounded-bl-md bg-blk-card px-3.5 py-2.5"
            >
              <span className="mb-1 flex items-center gap-1 text-sm font-medium text-blk-accent">
                <Sparkles className="size-3.5" aria-hidden />
                Blink
              </span>
              <StreamingMarkdown text={m.text} />
            </div>
          </div>
          <TypingLabel />
        </div>
      ) : (
        <div
          aria-label={tr("common.blink_screen.blink_pechataet")}
          data-blink-bubble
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
      )
    ) : (
      <BlinkReply
        answer={m.answer}
        actions={actions}
        onRetry={
          m.answer.retry ? () => onRetry(m.id, m.answer.retry!) : undefined
        }
        busy={busy}
        animate={animate}
      />
    );
  if (!deferred) return item;
  return (
    <div
      data-blink-deferred
      className="flex min-w-0 flex-col"
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: "auto 160px",
      }}
    >
      {item}
    </div>
  );
});

/**
 * Кнопка ↓ «к последнему сообщению»: лента прокручена вверх дальше 200 px от
 * низа. Над чипами и полем (часть поля ввода — двигается вместе с ним при
 * клавиатуре); точка — пока читатель был наверху, пришёл ответ. Круг 40 px,
 * область нажатия 44 px.
 */
function JumpToEnd({
  shown,
  unread,
  onClick,
}: {
  shown: boolean;
  unread: boolean;
  onClick: () => void;
}) {
  const label = unread
    ? `${tr("common.blink_screen.k_poslednemu")} · ${tr("common.blink_screen.novyy_otvet")}`
    : tr("common.blink_screen.k_poslednemu");
  return (
    <button
      type="button"
      data-blink-jump
      data-unread={unread || undefined}
      onClick={onClick}
      aria-label={label}
      aria-hidden={!shown || undefined}
      tabIndex={shown ? undefined : -1}
      className={`absolute right-3 bottom-full mb-7 flex size-11 items-center justify-center rounded-full transition-[opacity,scale] duration-150 motion-reduce:transition-none ${
        shown
          ? "scale-100 opacity-100"
          : "pointer-events-none scale-90 opacity-0"
      }`}
    >
      <span className="g-surface flex size-10 items-center justify-center rounded-full bg-blk-card text-blk-accent">
        <ArrowDown className="size-5" aria-hidden />
      </span>
      {unread && (
        <span
          aria-hidden
          className="absolute top-0.5 right-0.5 size-2.5 rounded-full bg-blk-accent ring-2 ring-(--g-composer-solid,#07070b)"
        />
      )}
    </button>
  );
}

/** Поле ввода — до ~6 строк (не выше 40 % видимой высоты), дальше прокрутка внутри. */
const COMPOSER_MAX_LINES = 6;

/**
 * Запас ширины при возврате в один ряд: текст должен помещаться в узкое
 * поле с запасом, иначе на границе раскладка переключалась бы туда-обратно.
 */
const ROW_FIT_MARGIN = 24;

let measureCanvas: HTMLCanvasElement | null = null;
/** Ширина строки текста шрифтом поля (без переносов). */
function textWidth(text: string, el: HTMLElement): number {
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) return Infinity;
  const s = getComputedStyle(el);
  ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  return ctx.measureText(text).width;
}

/**
 * Поле ввода Blink — один скруглённый контейнер (как в Claude / ChatGPT):
 * общая рамка и фокус, внутри — превью вложений, текст, скрепка и
 * «Отправить» без своих рамок. Раскладка: одна строка — [скрепка] [текст]
 * [отправить] в ряд по низу; две и больше (или перенос строки, вставка) —
 * текст сверху на всю ширину, под ним скрепка слева и «Отправить» справа.
 * Назад в ряд — когда текст без переносов снова помещается в узкое поле с
 * запасом ROW_FIT_MARGIN (на границе раскладка не прыгает).
 *
 * Текст — своё состояние: набор и вставка не перерисовывают ленту. Высота
 * растёт по содержимому один раз за кадр (rAF: вставка 15 000 символов —
 * одно чтение scrollHeight, не на каждый символ). Enter: с мышью —
 * отправить (Shift+Enter — новая строка), на сенсорном экране — новая
 * строка, отправка — кнопкой.
 */
function Composer({
  busy,
  uploading,
  hasFiles,
  onSend,
  onFocusChange,
  top,
  leading,
  trailing,
}: {
  busy: boolean;
  uploading: boolean;
  hasFiles: boolean;
  /** true — отправлено, поле очищается */
  onSend: (text: string) => boolean;
  /** Фокус в поле (на телефоне — клавиатура открыта) */
  onFocusChange?: (focused: boolean) => void;
  /** Над текстом внутри контейнера: превью вложений */
  top?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const [draft, setDraft] = useState("");
  const [stacked, setStacked] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const frame = useRef(0);
  // Ширина текста в однострочной раскладке — по ней решаем, вернуться ли в ряд
  const rowWidth = useRef(0);
  const canSend = !busy && !uploading && (!!draft.trim() || hasFiles);
  const ready = !!draft.trim() || hasFiles;

  // Высота и раскладка — по содержимому, не чаще раза в кадр
  useLayoutEffect(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.style.height = "auto";
      const s = getComputedStyle(el);
      const padX = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
      const padY = parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
      const line = parseFloat(s.lineHeight) || 24;
      if (!stacked) {
        rowWidth.current = el.clientWidth - padX;
        const lines = Math.round((el.scrollHeight - padY) / line);
        if (draft.includes("\n") || lines > 1) {
          setStacked(true);
          return;
        }
      } else if (
        !draft ||
        (!draft.includes("\n") &&
          draft.length < 400 &&
          textWidth(draft, el) <= rowWidth.current - ROW_FIT_MARGIN)
      ) {
        setStacked(false);
        return;
      }
      el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
    });
    return () => cancelAnimationFrame(frame.current);
  }, [draft, stacked]);

  function submit() {
    if (canSend && onSend(draft)) setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // Телефон и планшет: Enter — перенос строки
    if (window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    submit();
  }

  return (
    // Не <form>: рядом скрытые поля файлов — с формой iOS добавлял к
    // клавиатуре переходы между полями; отправка — кнопкой и Enter (ПК)
    <div
      data-blink-composer
      data-layout={stacked ? "stacked" : "row"}
      className="mx-3 mt-2.5 flex flex-col rounded-[24px] border border-blk-border bg-(--blk-surface) p-1 transition-colors duration-150 motion-reduce:transition-none has-[textarea:focus]:border-blk-accent/60"
    >
      {top}
      <div
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-end"
        style={{
          gridTemplateAreas: stacked
            ? '"text text text" "lead . send"'
            : '"lead text send"',
        }}
      >
        <div style={{ gridArea: "lead" }} className="flex">
          {leading}
        </div>
        <textarea
          ref={ref}
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          placeholder={tr("common.blink_screen.napisat_blink")}
          aria-label={tr("common.blink_screen.vopros_dlya_blink")}
          inputMode="text"
          enterKeyHint="enter"
          style={{
            gridArea: "text",
            maxHeight: `min(${COMPOSER_MAX_LINES * 1.5 + 1.25}rem, calc(var(--blink-vvh, 100dvh) * 0.4))`,
          }}
          className={`block min-h-11 min-w-0 resize-none overflow-y-auto overscroll-contain border-0 bg-transparent py-[10px] text-base leading-6 text-blk-text outline-none [overflow-wrap:anywhere] placeholder:text-blk-muted ${
            stacked ? "px-3" : leading ? "px-1.5" : "px-3"
          }`}
        />
        <div style={{ gridArea: "send" }} className="flex items-end">
          {trailing}
          <button
            type="button"
            data-blink-send
            onClick={submit}
            disabled={!canSend}
            aria-label={tr("common.report_problem.otpravit")}
            data-ready={ready || undefined}
            className="group/send flex size-11 shrink-0 items-center justify-center rounded-full active:scale-[0.96] disabled:active:scale-100"
          >
            <span
              className={`flex size-10 items-center justify-center rounded-full transition-colors duration-150 motion-reduce:transition-none ${
                canSend
                  ? "bg-blk-accent text-(--blk-on-accent)"
                  : "bg-(--blk-surface-2) text-blk-muted"
              }`}
            >
              <ArrowUp className="size-5" strokeWidth={2.4} aria-hidden />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Быстрые вопросы — лента с горизонтальной прокруткой во всю ширину колонки,
 * 16 px от краёв. Правый отступ — распоркой: padding в конце прокручиваемого
 * flex-ряда Safari не учитывает, и последняя кнопка упиралась в край.
 */
function Chips({
  chips,
  onPick,
  disabled,
  bleed = false,
}: {
  chips: string[];
  onPick: (question: string) => void;
  disabled: boolean;
  /** Внутри колонки с px-4 (пустой экран): лента выходит к краям экрана */
  bleed?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Намёк на прокрутку: мягкое затухание справа, пока есть что листать, и
  // слева — после прокрутки. Маска на ленте, а не накладка цвета фона:
  // под лентой — фон стекла, сплошная полоса была бы видна
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft < max - 2 });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [chips.length]);
  const mask = `linear-gradient(to right, ${edges.left ? "transparent 0, #000 28px" : "#000 0"}, ${edges.right ? "#000 calc(100% - 40px), transparent 100%" : "#000 100%"})`;
  return (
    <div
      ref={ref}
      data-no-swipe
      data-blink-chips
      data-fade-left={edges.left || undefined}
      data-fade-right={edges.right || undefined}
      style={{ maskImage: mask, WebkitMaskImage: mask }}
      className={`flex gap-2 overflow-x-auto pl-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${bleed ? "-mx-4" : ""}`}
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
      {/* 8 px + gap 8 px = 16 px после последней кнопки */}
      <span aria-hidden className="w-2 shrink-0" />
    </div>
  );
}

const actionClass =
  "ml-11 flex items-center gap-1 self-start px-1 py-1 text-sm font-medium text-blk-accent";

/**
 * Ответ Blink. Быстрые вопросы под ответом не дублируются: они — в нижнем
 * ряду над полем ввода (answer.suggestions на экране не рисуется).
 */
function BlinkReply({
  answer,
  actions,
  onRetry,
  busy,
  animate,
}: {
  answer: BlinkAnswer;
  actions: BlinkScreenProps["actions"];
  /** Сбой, который можно повторить: тот же вопрос (с теми же файлами) */
  onRetry?: () => void;
  busy: boolean;
  /** Новый ответ — с анимацией появления; из истории — сразу на месте */
  animate: boolean;
}) {
  // «Войти» после «Сессия истекла» — сам экран, у ролей такой кнопки нет
  const go =
    answer.action &&
    (answer.action.target === "login"
      ? () => void signInAgain()
      : actions[answer.action.target]);
  return (
    <div
      className={`flex max-w-[92%] min-w-0 flex-col gap-2 self-start ${
        animate ? "motion-safe:animate-[blk-fade-in_0.25s_ease-out]" : ""
      }`}
    >
      <div className="flex min-w-0 items-end gap-2">
        <BlinkMark />
        <div
          data-blink-bubble
          className="min-w-0 rounded-2xl rounded-bl-md bg-blk-card px-3.5 py-2.5"
        >
          {/* Подпись — у каждого ответа: ИИ и по данным приложения */}
          <span
            data-blink-label
            className="mb-1 flex items-center gap-1 text-sm font-medium text-blk-accent"
          >
            <Sparkles className="size-3.5" aria-hidden />
            Blink
          </span>
          {answer.source === "ai" ? (
            // Ответ ИИ — с разметкой Markdown (заголовки, списки, код)
            <div data-selectable>
              <BlinkMarkdown text={answer.text} />
            </div>
          ) : (
            <p
              data-selectable
              className="blink-text text-sm leading-relaxed break-words whitespace-pre-line [overflow-wrap:anywhere]"
            >
              {answer.text}
            </p>
          )}
        </div>
      </div>
      {answer.card && (
        <div data-selectable className="ml-11">
          <ReplyCard card={answer.card} />
        </div>
      )}
      {answer.remembered && <RememberedNote go={actions.memory} />}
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
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          className={`${actionClass} disabled:opacity-50`}
        >
          <RotateCcw className="size-3.5" />
          {tr("common.blink_attach.retry")}
        </button>
      )}
    </div>
  );
}

/**
 * «Blink запомнил» — под ответом, после которого память добавила факт (не
 * больше одной пометки на ответ). Нажатие — экран «Память Blink».
 */
function RememberedNote({ go }: { go?: (() => void) | string }) {
  const className =
    "ml-11 inline-flex min-h-8 items-center gap-1.5 self-start rounded-full border border-blk-border bg-(--blk-surface) px-3 py-1 text-sm text-blk-muted motion-safe:animate-[blk-fade-in_0.2s_ease-out]";
  const body = (
    <>
      <Brain className="size-3.5 text-blk-accent" aria-hidden />
      {tr("common.blink_memory.remembered")}
    </>
  );
  if (!go)
    return (
      <span data-blink-remembered className={className}>
        {body}
      </span>
    );
  return typeof go === "string" ? (
    <Link data-blink-remembered href={go} className={className}>
      {body}
    </Link>
  ) : (
    <button
      type="button"
      data-blink-remembered
      onClick={go}
      className={className}
    >
      {body}
    </button>
  );
}

/**
 * «Маматаева Д. У.» — инициалы не отрываются друг от друга и от фамилии
 * (неразрывные пробелы): переносится вся подпись целиком, а не «Д. / У.».
 * Длинная двойная фамилия переносится по дефису.
 */
const keepInitials = (name: string) =>
  name.replace(/ (?=[A-ZА-ЯЁӘҒҚҢӨҰҮҺІ]\.)/g, String.fromCharCode(0xa0));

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
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                  {l.subject}
                </span>
                {/* Тип занятия — маленький бейдж */}
                <span
                  data-lesson-type
                  className="shrink-0 rounded-full border border-blk-border px-2 py-px text-xs text-blk-muted"
                >
                  {valueLabel(l.type)}
                </span>
              </div>
              {/* ФИО целиком, перенос на вторую строку — без «Д.…» */}
              <div className="text-sm text-blk-muted [overflow-wrap:anywhere]">
                {formatRoom(l.room)} ·{" "}
                {card.who === "group" ? l.group : keepInitials(l.teacher)}
              </div>
            </div>
            {l.live && (
              <span className="shrink-0 rounded-full bg-blk-accent/15 px-2 py-0.5 text-sm font-medium text-blk-accent">
                {tr("common.blink_screen.seychas")}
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
                {tr("common.blink_screen.rk1_rk2_ekzamen", {
                  value: r.rk1 ?? "—",
                  value2: r.rk2 ?? "—",
                  value3: r.exam ?? "—",
                })}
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
                ? "border-[#ff5c6c]/30 bg-[#ff5c6c]/[0.06]"
                : "border-blk-border bg-blk-card"
            }`}
          >
            <CalendarClock
              className={`size-5 shrink-0 ${d.overdue ? "text-[#ff8a94]" : "text-blk-accent"}`}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{d.title}</div>
              <div className="truncate text-sm text-blk-muted">
                {d.subject} · {d.deadline}
              </div>
            </div>
            <span
              className={`shrink-0 text-sm ${d.overdue ? "text-[#ff8a94]" : "text-[#c9c9cf]"}`}
            >
              {d.overdue
                ? tr("common.blink_screen.prosrocheno")
                : d.left
                    .replace(
                      tr("common.student_pending.ostalos", {
                        value: "",
                      }).trim(),
                      "",
                    )
                    .trim()}
            </span>
          </li>
        ))}
      </ul>
    );

  if (card.kind === "absent")
    return (
      <div className="rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex items-center gap-2 border-b border-blk-border px-3.5 py-2.5 text-sm text-blk-muted">
          <UserX className="size-4 shrink-0 text-[#ff8a94]" />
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
              <span className="shrink-0 text-sm text-[#ff8a94]">
                {tr("common.blink_screen.otsutstvoval")}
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
              {s.late && (
                <span className="block">
                  {tr("common.blink_screen.posle_sroka")}
                </span>
              )}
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
                  <div className="text-sm text-blk-muted">
                    {tr("common.blink_screen.sredniy")}
                  </div>
                </div>
              </div>
              {behind.length > 0 ? (
                <ul className="mt-2.5 flex flex-col gap-1 border-t border-blk-border pt-2.5">
                  {behind.map((s) => (
                    <li key={s.id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-[#c9c9cf]">
                        {s.name}
                      </span>
                      <span className="shrink-0 font-semibold text-[#ff8a94] tabular-nums">
                        {s.score}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                g.average !== null && (
                  <div className="mt-2 text-sm text-emerald-300">
                    {tr("common.blink_screen.otstayuschih_net")}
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
              `${m.assignments} ${plural(m.assignments, [tr("common.blink_screen.zadanie"), tr("common.blink_screen.zadaniya"), tr("common.blink_screen.zadaniy")])}`,
            m.files &&
              `${m.files} ${plural(m.files, [tr("common.blink_screen.fayl"), tr("common.blink_screen.fayla"), tr("common.blink_screen.faylov")])}`,
            m.videos && tr("common.blink_screen.video", { videos: m.videos }),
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
                      {valueLabel(m.checkpoint)}
                    </span>
                  )}
                  {m.hidden && (
                    <EyeOff
                      aria-label={tr("common.blink_screen.skryt_ot_studentov")}
                      className="size-3.5 shrink-0 text-blk-muted"
                    />
                  )}
                </div>
                <div className="truncate text-sm text-blk-muted">
                  {card.who === "teacher" ? `${m.group} · ` : ""}
                  {m.subject}
                  {parts.length
                    ? ` · ${parts.join(", ")}`
                    : tr("common.blink_screen.pusto")}
                </div>
              </div>
              {m.pending > 0 && (
                <span
                  className={`shrink-0 text-sm ${card.who === "teacher" ? "text-amber-300" : "text-blk-accent"}`}
                >
                  {card.who === "teacher"
                    ? tr("common.blink_screen.na_proverke", {
                        pending: m.pending,
                      })
                    : tr("common.blink_screen.ne_sdano", {
                        pending: m.pending,
                      })}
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
      ? {
          label: tr("common.blink_screen.nachnetsya_cherez_min", {
            value: -minutes,
          }),
          tone: "text-emerald-300",
        }
      : minutes <= lateAfter
        ? {
            label: tr("common.blink_screen.bez_opozdaniya_esche_min", {
              max: Math.max(1, lateAfter - minutes),
            }),
            tone: "text-amber-300",
          }
        : {
            label: tr("common.blink_screen.otmetka_opozdal"),
            tone: "text-[#ff8a94]",
          };
  return (
    <div className="rounded-2xl border border-blk-accent/30 bg-linear-to-br from-[#1c1c21] to-[#121215] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blk-accent/15 px-2.5 py-1 text-sm font-medium text-blk-accent">
          {minutes >= 0 && (
            <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
          )}
          {valueLabel(
            minutes >= 0
              ? tr("common.blink_screen.idet_seychas")
              : tr("common.blink_screen.skoro"),
          )}
        </span>
        <span className={`text-sm font-medium ${status.tone}`}>
          {status.label}
        </span>
      </div>
      <div className="mt-3 text-lg leading-tight font-semibold">
        {lesson.subject}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-(--blk-surface-deep)/70 px-3 py-2.5">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <Clock className="size-3" />
            {valueLabel(
              minutes >= 0 ? tr("common.blink_screen.proshlo") : "Начало",
            )}
          </div>
          <div className="mt-0.5 text-xl font-semibold tabular-nums">
            {minutes >= 0
              ? tr("common.blink_screen.min", { minutes })
              : slots()[lesson.slot].start}
          </div>
        </div>
        <div className="rounded-xl bg-(--blk-surface-deep)/70 px-3 py-2.5">
          <div className="flex items-center gap-1 text-sm text-blk-muted">
            <MapPin className="size-3" />
            {tr("common.blink_screen.kabinet")}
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
