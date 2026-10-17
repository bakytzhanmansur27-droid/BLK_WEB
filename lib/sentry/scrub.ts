import { redact } from "@/lib/supabase/errors";

/**
 * Что уходит в Sentry — без личных данных. Общая очистка для браузера и
 * сервера (beforeSend / beforeSendTransaction / beforeBreadcrumb):
 *
 * - пользователь — только id (и роль тегом `role`): без email, IP, имени;
 * - адреса — без query и #: там токены QR (/m/attend?t=…), ссылки
 *   приглашений и восстановления пароля, #n=<уведомление>;
 * - тексты (сообщения, исключения, крошки) — redact() (email, ИИН,
 *   телефоны, значения Key (…)=(…)) + токены: JWT, ключи Supabase, токены
 *   QR, длинные hex/base64;
 * - тела запросов, заголовки, куки, extra — не отправляются; у крошек
 *   кликов — без атрибутов селектора ([aria-label="…"] бывает с ФИО);
 * - ожидаемые ошибки приложения (DataError, LessonConflictError — тосты с
 *   текстом для пользователя, там бывают ФИО и названия) не отправляются.
 *
 * Тексты Blink, оценки и ФИО в событие не попадают: приложение их в ошибки
 * не кладёт, тела запросов отброшены, тексты интерфейса (крошки кликов) —
 * без атрибутов.
 */

/** Ошибки, которые показываются пользователю тостом, — не баги. */
const EXPECTED_ERRORS = new Set(["DataError", "LessonConflictError"]);

const TOKEN_PATTERNS: [RegExp, string][] = [
  // JWT (access/refresh токены Supabase, приглашения)
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/g, "[jwt]"],
  // Ключи Supabase
  [/\bsb_(?:secret|publishable)_[\w-]{8,}/g, "[key]"],
  // Bearer …
  [/\b(Bearer)\s+[\w.~+/=-]{8,}/gi, "$1 [token]"],
  // Токен QR: <сессия>.<окно>.<подпись>
  [
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.\d+\.[\w-]{16,}/gi,
    "[qr]",
  ],
  // Параметры со значениями-токенами
  [
    /([?&#](?:t|token|code|access_token|refresh_token|token_hash|key)=)[^&#\s]+/gi,
    "$1[token]",
  ],
  // Длинные hex / base64url (подписи, секреты)
  [/\b[A-Fa-f0-9]{32,}\b/g, "[hex]"],
  [/\b[A-Za-z0-9_-]{40,}\b/g, "[token]"],
];

export function scrubText(text: string): string {
  let out = text;
  for (const [re, to] of TOKEN_PATTERNS) out = out.replace(re, to);
  return redact(out);
}

/** Адрес без query, # и учётных данных; путь — через scrubText. */
export function scrubUrl(url: string): string {
  const raw = String(url);
  try {
    const u = new URL(raw, "http://x.invalid");
    const path = scrubText(u.pathname);
    return u.origin === "http://x.invalid" ? path : `${u.origin}${path}`;
  } catch {
    return scrubText(raw.split(/[?#]/)[0]);
  }
}

/** Селектор крошки клика без атрибутов: button.text-sm[aria-label="…"] → button.text-sm */
const stripSelectorAttrs = (s: string) => s.replace(/\[[^\]]*\]/g, "");

type Breadcrumb = {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
};

export function scrubBreadcrumb<T extends Breadcrumb>(crumb: T): T | null {
  const category = crumb.category ?? "";
  const out = { ...crumb };
  if (category.startsWith("ui.")) {
    out.message = out.message ? stripSelectorAttrs(out.message) : out.message;
    delete out.data;
    return out;
  }
  if (out.message) out.message = scrubText(out.message);
  if (category === "fetch" || category === "xhr" || category === "navigation") {
    const d = out.data ?? {};
    const data: Record<string, unknown> = {};
    for (const key of ["method", "status_code", "from", "to", "url"])
      if (typeof d[key] === "string" || typeof d[key] === "number")
        data[key] =
          typeof d[key] === "string" && key !== "method"
            ? scrubUrl(d[key] as string)
            : d[key];
    out.data = data;
    return out;
  }
  // console и прочее — только текст
  delete out.data;
  return out;
}

type Frame = Record<string, unknown>;
export type SentryLikeEvent = {
  message?: string;
  user?: { id?: string | number; [key: string]: unknown } | null;
  request?: {
    url?: string;
    data?: unknown;
    query_string?: unknown;
    cookies?: unknown;
    headers?: Record<string, string>;
    env?: unknown;
  };
  exception?: {
    values?: {
      type?: string;
      value?: string;
      stacktrace?: { frames?: Frame[] };
    }[];
  };
  breadcrumbs?: Breadcrumb[];
  extra?: unknown;
  transaction?: string;
  spans?: { description?: string; data?: Record<string, unknown> }[];
  tags?: Record<string, unknown>;
};

/** Ожидаемая ошибка приложения — не отправлять. */
export function isExpectedError(e: unknown): boolean {
  return (
    !!e &&
    typeof e === "object" &&
    EXPECTED_ERRORS.has((e as { name?: string }).name ?? "")
  );
}

/** beforeSend / beforeSendTransaction: событие без личных данных. */
export function scrubEvent<T extends SentryLikeEvent>(
  event: T,
  hint?: { originalException?: unknown },
): T | null {
  if (isExpectedError(hint?.originalException)) return null;
  if (event.exception?.values?.some((v) => EXPECTED_ERRORS.has(v.type ?? "")))
    return null;

  if (event.message) event.message = scrubText(event.message);
  if (event.user) {
    const id = event.user.id;
    event.user = id === undefined ? null : { id };
  }
  if (event.request) {
    const ua =
      event.request.headers?.["user-agent"] ??
      event.request.headers?.["User-Agent"];
    event.request = {
      url: event.request.url ? scrubUrl(event.request.url) : undefined,
      ...(ua ? { headers: { "user-agent": ua } } : {}),
    };
  }
  for (const v of event.exception?.values ?? []) {
    if (v.value) v.value = scrubText(v.value);
    for (const f of v.stacktrace?.frames ?? []) {
      // Значения локальных переменных (если включены) — не отправлять
      delete f.vars;
      if (typeof f.abs_path === "string") f.abs_path = scrubUrl(f.abs_path);
    }
  }
  if (event.breadcrumbs)
    event.breadcrumbs = event.breadcrumbs
      .map((b) => scrubBreadcrumb(b))
      .filter((b): b is Breadcrumb => b !== null);
  delete event.extra;
  if (event.transaction) event.transaction = scrubUrl(event.transaction);
  for (const span of event.spans ?? []) {
    if (span.description)
      span.description = scrubText(span.description.split(/[?#]/)[0]);
    if (span.data)
      for (const key of Object.keys(span.data)) {
        const value = span.data[key];
        if (/query|body|cookie|header/i.test(key)) delete span.data[key];
        else if (typeof value === "string")
          span.data[key] = /url|path|target/i.test(key)
            ? scrubUrl(value)
            : scrubText(value);
      }
  }
  return event;
}
