/**
 * Ссылки из писем Supabase Auth: /auth/confirm?token_hash=…&type=… (шаблоны
 * писем с {{ .TokenHash }}). Маршрут app/auth/confirm/route.ts проверяет
 * токен на сервере (verifyOtp) и ставит сессию в куки — поэтому ссылка
 * работает на любом устройстве и в любом браузере, а не только там, где её
 * запросили (PKCE-ссылка {{ .ConfirmationURL }} требовала code verifier из
 * хранилища того же браузера). Ошибка — экран /auth/link-error с понятным
 * текстом без технических деталей (они — только в лог сервера).
 */

export const CONFIRM_PATH = "/auth/confirm";
export const LINK_ERROR_PATH = "/auth/link-error";
/** Экран «задать пароль» (приглашение и сброс) — components/auth/accept-invite.tsx */
export const ACCEPT_PATH = "/auth/accept";

export const EMAIL_LINK_TYPES = [
  "recovery",
  "invite",
  "magiclink",
  "email_change",
] as const;
export type EmailLinkType = (typeof EMAIL_LINK_TYPES)[number];

/** Почему ссылка не сработала — для текста экрана, без деталей Supabase. */
export type LinkFailure = "expired" | "invalid" | "unavailable";
const FAILURES: readonly LinkFailure[] = ["expired", "invalid", "unavailable"];

export function emailLinkType(value: unknown): EmailLinkType | null {
  return EMAIL_LINK_TYPES.includes(value as EmailLinkType)
    ? (value as EmailLinkType)
    : null;
}

export function linkFailureOf(value: unknown): LinkFailure {
  return FAILURES.includes(value as LinkFailure)
    ? (value as LinkFailure)
    : "invalid";
}

/**
 * Ошибка verifyOtp / setSession / exchangeCodeForSession → причина.
 * otp_expired — Supabase отвечает так и на истёкшую, и на уже открытую
 * ссылку; 5xx и сбой сети — сервис недоступен; остальное — ссылка битая.
 */
export function linkFailure(
  error: { code?: string; status?: number; name?: string } | null | undefined,
): LinkFailure {
  if (!error) return "invalid";
  if (error.code === "otp_expired" || error.code === "flow_state_expired")
    return "expired";
  if (
    (error.status ?? 0) >= 500 ||
    error.status === 0 ||
    error.name === "AuthRetryableFetchError"
  )
    return "unavailable";
  return "invalid";
}

/** Куда после проверенной ссылки: пароль — /auth/accept, вход — /login (proxy уведёт в кабинет или на 2FA). */
export function afterConfirm(type: EmailLinkType): string {
  if (type === "recovery") return `${ACCEPT_PATH}?type=recovery`;
  if (type === "invite") return ACCEPT_PATH;
  return "/login";
}

export function linkErrorHref(
  type: EmailLinkType | null,
  failure: LinkFailure,
): string {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  params.set("reason", failure);
  return `${LINK_ERROR_PATH}?${params}`;
}

export const LINK_ERROR_TITLE: Record<EmailLinkType, string> = {
  recovery: "Ссылка для сброса пароля не сработала",
  invite: "Ссылка-приглашение не сработала",
  magiclink: "Ссылка для входа не сработала",
  email_change: "Ссылка для смены email не сработала",
};
export const LINK_ERROR_TITLE_UNKNOWN = "Ссылка из письма не сработала";

const REASON_TEXT: Record<LinkFailure, string> = {
  expired:
    "Срок действия ссылки истёк или она уже была открыта — ссылки из писем одноразовые.",
  invalid:
    "Ссылка неполная или повреждена — возможно, почтовая программа обрезала её.",
  unavailable:
    "Сервис временно недоступен. Попробуйте открыть ссылку ещё раз через несколько минут.",
};

/** Что делать дальше — зависит от типа ссылки. */
const NEXT_STEP: Record<EmailLinkType | "unknown", string> = {
  recovery: "Запросите новую ссылку — мы отправим её на ваш email.",
  invite:
    "Запросите новую ссылку, чтобы задать пароль, или попросите администратора отправить приглашение повторно.",
  magiclink: "Запросите новую ссылку — мы отправим её на ваш email.",
  email_change:
    "Чтобы сменить email, попросите администратора повторить смену — придёт новое письмо.",
  unknown: "Запросите новую ссылку — мы отправим её на ваш email.",
};

export function linkErrorText(
  type: EmailLinkType | null,
  failure: LinkFailure,
): string {
  return failure === "unavailable"
    ? REASON_TEXT.unavailable
    : `${REASON_TEXT[failure]} ${NEXT_STEP[type ?? "unknown"]}`;
}

/**
 * Можно ли запросить новую ссылку самому: письмо «Сбросить пароль» подходит
 * и для приглашения (задать пароль), и для входа. Смену email повторяет
 * только тот, кто её начал.
 */
export function canRequestNewLink(type: EmailLinkType | null) {
  return type !== "email_change";
}
