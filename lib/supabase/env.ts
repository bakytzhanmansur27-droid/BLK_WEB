/** Настройки проекта Supabase; без них приложение работает на локальных демо-данных. */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY,
);

export function requireSupabaseEnv() {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    throw new Error(
      "Supabase не настроен: задайте NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY в .env.local",
    );
  }
  return { url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY };
}

/** Локальный адрес по умолчанию, если NEXT_PUBLIC_SITE_URL не задан. */
const LOCAL_SITE_URL = "http://localhost:3000";

/**
 * Адрес сайта для ссылок в письмах (приглашения, подтверждение email):
 * NEXT_PUBLIC_SITE_URL (на Vercel — адрес продакшена), иначе локальный.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || LOCAL_SITE_URL
).replace(/\/+$/, "");
