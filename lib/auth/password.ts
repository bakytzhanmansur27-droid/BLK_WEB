/**
 * Правила пароля — общие для браузера (формы) и сервера (/api/auth/password).
 * Минимальную длину то же самое задать в Supabase → Authentication →
 * Providers → Email → Minimum password length = 8 (docs/security-fixes.md):
 * ссылка из письма (accept-invite) меняет пароль прямо в Auth.
 */
export const MIN_PASSWORD = 8;
/** bcrypt в Supabase Auth учитывает только первые 72 байта */
export const MAX_PASSWORD = 72;

/** Текст ошибки или null — пароль подходит. */
export function passwordError(password: string, email?: string | null) {
  if (password.length < MIN_PASSWORD)
    return `Пароль — не меньше ${MIN_PASSWORD} символов`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD)
    return `Пароль — не длиннее ${MAX_PASSWORD} символов`;
  const mail = email?.trim().toLowerCase();
  const value = password.trim().toLowerCase();
  if (mail && (value === mail || value === mail.split("@")[0]))
    return "Пароль не должен совпадать с email";
  return null;
}
