import { tr, lazyMap } from "@/lib/i18n";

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

export const LINK_ERROR_TITLE: Record<EmailLinkType, string> = lazyMap(() => ({
  recovery: tr("auth.email_link.ssylka_dlya_sbrosa_parolya_ne"),
  invite: tr("auth.email_link.ssylka_priglashenie_ne_srabotala"),
  magiclink: tr("auth.email_link.ssylka_dlya_vhoda_ne_srabotala"),
  email_change: tr("auth.email_link.ssylka_dlya_smeny_email_ne"),
}));
export const LINK_ERROR_TITLE_UNKNOWN = () => tr("auth.email_link.ssylka_iz_pisma_ne_srabotala");

const REASON_TEXT: Record<LinkFailure, string> = lazyMap(() => ({
  expired:
    tr("auth.email_link.srok_deystviya_ssylki_istek_ili"),
  invalid:
    tr("auth.email_link.ssylka_nepolnaya_ili_povrezhdena_vozmozh"),
  unavailable:
    tr("auth.email_link.servis_vremenno_nedostupen_poprobuyte_ot"),
}));

/** Что делать дальше — зависит от типа ссылки. */
const NEXT_STEP: Record<EmailLinkType | "unknown", string> = lazyMap(() => ({
  recovery: tr("auth.email_link.zaprosite_novuyu_ssylku_my_otpravim"),
  invite:
    tr("auth.email_link.zaprosite_novuyu_ssylku_chtoby_zadat"),
  magiclink: tr("auth.email_link.zaprosite_novuyu_ssylku_my_otpravim"),
  email_change:
    tr("auth.email_link.chtoby_smenit_email_poprosite_administra"),
  unknown: tr("auth.email_link.zaprosite_novuyu_ssylku_my_otpravim"),
}));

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
