import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  type Locale,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_PICK_COOKIE,
} from "./config";

/** Кука языка: её читают сервер и экран входа, поэтому не httpOnly. */
export function setLocaleCookie(locale: Locale) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax${secure}`;
}

/**
 * Сменить язык: кука, профиль (если вошли), затем перезагрузка — словарь
 * другого языка приходит с документом. Сбой записи в профиль выбор не
 * отменяет: кука уже стоит, а до миграции функции в базе ещё нет.
 */
export async function saveLocale(locale: Locale) {
  setLocaleCookie(locale);
  if (isSupabaseConfigured) {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    if (!data.session)
      document.cookie = `${LOCALE_PICK_COOKIE}=1; path=/; max-age=3600; samesite=lax`;
    if (data.session) {
      await Promise.all([
        supabase.rpc("set_my_locale", { p_locale: locale }),
        // Письма сброса пароля берут язык из метаданных аккаунта
        supabase.auth.updateUser({ data: { locale } }),
      ]).catch(() => undefined);
    }
  }
  window.location.reload();
}
