import { CaptchaError, captchaToken } from "./turnstile";

/**
 * Смена пароля через сервер (POST /api/auth/password): проверка текущего,
 * правила passwordError(), снятие отметки «временный пароль». Проверка
 * текущего пароля — вход в Supabase Auth, поэтому с токеном Turnstile.
 * null — сохранено, иначе текст ошибки.
 */
export async function changePasswordRequest(
  currentPassword: string,
  password: string,
): Promise<string | null> {
  try {
    const captcha = await captchaToken("password");
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentPassword,
        password,
        captchaToken: captcha,
      }),
    });
    if (res.ok) return null;
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    return body?.error ?? "Пароль не изменён — попробуйте ещё раз";
  } catch (e) {
    if (e instanceof CaptchaError) return e.message;
    return "Нет соединения с сервером";
  }
}
