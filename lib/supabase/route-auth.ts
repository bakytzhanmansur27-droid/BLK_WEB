import "server-only";

import { NextResponse } from "next/server";
import type { Role } from "./home";
import { createClient } from "./server";

export const fail = (status: number, error: string) =>
  ({ ok: false, response: NextResponse.json({ error }, { status }) }) as const;

const ROLE_ONLY: Record<Role, string> = {
  admin: "Это действие доступно только администратору",
  teacher: "Это действие доступно только преподавателю",
  student: "Это действие доступно только студенту",
};

/** Защита от CSRF: запрос должен прийти со страницы этого же сайта. */
function sameSite(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !(origin && host && new URL(origin).host !== host);
}

/**
 * Запрос от вошедшего пользователя с ролью role (или одной из списка) со
 * страницы этого же сайта. Возвращает клиент с его сессией (записи идут под
 * ним, RLS и audit_log видят, кто действовал), его id, роль и учреждение.
 */
export async function requireRole(request: Request, role: Role | Role[]) {
  if (!sameSite(request)) return fail(403, "Запрос с чужого сайта отклонён");

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return fail(401, "Сессия истекла — войдите снова");
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, institution_id")
    .eq("id", userId)
    .maybeSingle();
  const roles = Array.isArray(role) ? role : [role];
  const actual = profile?.role as Role | undefined;
  const institutionId = profile?.institution_id as string | null | undefined;
  if (!actual || !roles.includes(actual) || !institutionId)
    return fail(403, roles.length === 1 ? ROLE_ONLY[roles[0]] : "Нет доступа");
  return { ok: true, supabase, userId, role: actual, institutionId } as const;
}

/**
 * Запрос разработчика платформы (profiles.is_developer, см. миграцию
 * 20261022120000_dev_panel) со страницы этого же сайта. Роль не важна:
 * админ учреждения без флага получает 403.
 */
export async function requireDeveloper(request: Request) {
  if (!sameSite(request)) return fail(403, "Запрос с чужого сайта отклонён");
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return fail(401, "Сессия истекла — войдите снова");
  const { data: developer } = await supabase.rpc("is_developer");
  if (developer !== true) return fail(403, "Нет доступа");
  return { ok: true, supabase, userId } as const;
}
