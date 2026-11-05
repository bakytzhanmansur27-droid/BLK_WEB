import { createClient } from "@/lib/supabase/client";
import { SITE_URL } from "@/lib/supabase/env";
import { ACCEPT_PATH } from "./email-link";
import {
  CAPTCHA_ERROR,
  CAPTCHA_SETUP_ERROR,
  captchaNotConfigured,
  captchaToken,
  isCaptchaFailure,
} from "./turnstile";
import { tr } from "@/lib/i18n";

/**
 * Письмо «Сбросить пароль» (Supabase resetPasswordForEmail) — «Забыли
 * пароль?» на /login и «Запросить новую ссылку» на экране ошибки ссылки.
 * Ответ одинаковый, есть такой email или нет. null — отправлено (или такого
 * email нет), иначе текст ошибки. redirectTo нужен только старому шаблону
 * письма ({{ .ConfirmationURL }}); новый ведёт на /auth/confirm сам.
 */
export async function requestPasswordReset(
  email: string,
): Promise<string | null> {
  let captcha: string | undefined;
  try {
    captcha = await captchaToken("reset");
  } catch {
    return CAPTCHA_ERROR();
  }
  const { error } = await createClient().auth.resetPasswordForEmail(email, {
    redirectTo: `${SITE_URL}${ACCEPT_PATH}`,
    captchaToken: captcha,
  });
  if (!error) return null;
  if (isCaptchaFailure(error))
    return captchaNotConfigured() ? CAPTCHA_SETUP_ERROR() : CAPTCHA_ERROR();
  return error.status === 429 ||
    /rate limit|security purposes/i.test(error.message)
    ? tr("auth.reset.slishkom_chasto_poprobuyte_cherez_minutu")
    : tr("auth.reset.poprobuyte_pozzhe");
}
