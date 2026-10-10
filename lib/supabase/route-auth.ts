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

/**
 * Запрос от вошедшего пользователя с ролью role (или одной из списка) со
 * страницы этого же сайта. Возвращает клиент с его сессией (записи идут под
 * ним, RLS и audit_log видят, кто действовал), его id и роль.
 */
export async function requireRole(request: Request, role: Role | Role[]) {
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
  const roles = Array.isArray(role) ? role : [role];
  const actual = profile?.role as Role | undefined;
  if (!actual || !roles.includes(actual))
    return fail(403, roles.length === 1 ? ROLE_ONLY[roles[0]] : "Нет доступа");
  return { ok: true, supabase, userId, role: actual } as const;
}
