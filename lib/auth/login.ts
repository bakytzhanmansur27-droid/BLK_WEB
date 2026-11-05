import type { Locale } from "@/lib/i18n/config";
/** Ответ POST /api/auth/login (app/api/auth/login/route.ts). */
export type LoginErrorCode =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "rate_limited"
  /** Supabase не принял токен Turnstile (нет, истёк, уже использован) */
  | "captcha_failed"
  | "unavailable"
  | "invalid";

/**
 * Успех — токены сессии (aal1): браузер ставит их через auth.setSession().
 * role — роль аккаунта из profiles (под его же сессией; null — база не
 * ответила, например аккаунту сначала нужна 2FA): по ней браузер сразу,
 * параллельно с остальным, просит снимок кабинета.
 */
export type LoginResponse =
  | {
      access_token: string;
      refresh_token: string;
      role?: "admin" | "teacher" | "student" | "developer" | null;
      /** Язык профиля; кука уже поставлена ответом */
      locale?: Locale;
    }
  | { error: string; code: LoginErrorCode; retryAfter?: number };
