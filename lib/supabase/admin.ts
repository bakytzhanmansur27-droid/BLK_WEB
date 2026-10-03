import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { requireSupabaseEnv } from "./env";
import { createClient } from "./server";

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

const fail = (status: number, error: string) =>
  ({ ok: false, response: NextResponse.json({ error }, { status }) }) as const;

/**
 * Запрос от вошедшего админа этого же сайта. Возвращает клиент с его сессией
 * (записи идут под ним — audit_log видит, кто действовал) и его id.
 */
export async function requireAdmin(request: Request) {
  // Защита от CSRF: запрос должен прийти со страницы этого же сайта
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host)
    return fail(403, "Запрос с чужого сайта отклонён");

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return fail(401, "Сессия истекла — войдите снова");
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (profile?.role !== "admin")
    return fail(403, "Это действие доступно только администратору");
  return { ok: true, supabase, userId } as const;
}

/** Адрес сайта для ссылки из письма: env → Origin запроса → URL запроса. */
export function siteOrigin(request: Request) {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ??
    request.headers.get("origin") ??
    new URL(request.url).origin
  ).replace(/\/$/, "");
}
