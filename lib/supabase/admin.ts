import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseEnv, SITE_URL } from "./env";
import { requireRole } from "./route-auth";

/**
 * Клиент с секретным ключом (SUPABASE_SECRET_KEY): обходит RLS и умеет
 * auth.admin.*. Только для Route Handlers — «server-only» не даст
 * импортировать модуль в клиентский код, а переменная без NEXT_PUBLIC_
 * не попадает в бандл браузера.
 */
export function createAdminClient() {
  const { url } = requireSupabaseEnv();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret)
    throw new Error(
      "Нет SUPABASE_SECRET_KEY в .env.local — без него нельзя создавать аккаунты",
    );
  // Публичный ключ здесь не подойдёт: нужен секретный (или legacy service_role)
  if (!secret.startsWith("sb_secret_") && !secret.startsWith("eyJ"))
    throw new Error(
      "SUPABASE_SECRET_KEY должен начинаться с sb_secret_ (Project Settings → API Keys → Secret keys)",
    );
  return createSupabaseClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Запрос от вошедшего админа этого же сайта. Возвращает клиент с его сессией
 * (записи идут под ним — audit_log видит, кто действовал) и его id.
 */
export function requireAdmin(request: Request) {
  return requireRole(request, "admin");
}

/** Адрес сайта для ссылки из письма — NEXT_PUBLIC_SITE_URL, иначе http://localhost:3000. */
export function siteOrigin() {
  return SITE_URL;
}
