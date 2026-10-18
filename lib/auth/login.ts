/** Ответ POST /api/auth/login (app/api/auth/login/route.ts). */
export type LoginErrorCode =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "rate_limited"
  /** Supabase не принял токен Turnstile (нет, истёк, уже использован) */
  | "captcha_failed"
  | "unavailable"
  | "invalid";

/** Успех — токены сессии (aal1): браузер ставит их через auth.setSession(). */
export type LoginResponse =
  | { access_token: string; refresh_token: string }
  | { error: string; code: LoginErrorCode; retryAfter?: number };
