import "server-only";

import { NextResponse } from "next/server";
import type { Role } from "./home";
import { createClient } from "./server";
import { tr, lazyMap } from "@/lib/i18n";

export const fail = (status: number, error: string) =>
  ({ ok: false, response: NextResponse.json({ error }, { status }) }) as const;

const ROLE_ONLY: Record<Role, string> = lazyMap(() => ({
  admin: tr("errors.route_auth.eto_deystvie_dostupno_tolko_administrato"),
  teacher: tr("errors.route_auth.eto_deystvie_dostupno_tolko_prepodavatel"),
  student: tr("errors.route_auth.eto_deystvie_dostupno_tolko_studentu"),
}));

/** База ответила «нужен код 2FA» (check_request → PT401, сессия aal1). */
const MFA_NEEDED = () => tr("errors.route_auth.podtverdite_vhod_kodom_dvuhfaktornoy_aut");
const isMfaError = (e: { code?: string } | null | undefined) =>
  e?.code === "PT401";

/**
 * Защита от CSRF: запрос должен прийти со страницы этого же сайта.
 * «Origin: null» (sandbox-iframe, file://, некоторые редиректы) — не адрес:
 * отказ, а не исключение new URL() и 500.
 */
export function sameSite(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Запрос от вошедшего пользователя с ролью role (или одной из списка) со
 * страницы этого же сайта. Возвращает клиент с его сессией (записи идут под
 * ним, RLS и audit_log видят, кто действовал), его id, роль и учреждение.
 */
export async function requireRole(request: Request, role: Role | Role[]) {
  if (!sameSite(request)) return fail(403, tr("errors.route_auth.zapros_s_chuzhogo_sayta_otklonen"));

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return fail(401, tr("errors.route_auth.sessiya_istekla_voydite_snova"));
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, institution_id")
    .eq("id", userId)
    .maybeSingle();
  if (isMfaError(error)) return fail(401, MFA_NEEDED());
  const roles = Array.isArray(role) ? role : [role];
  const actual = profile?.role as Role | undefined;
  const institutionId = profile?.institution_id as string | null | undefined;
  if (!actual || !roles.includes(actual) || !institutionId)
    return fail(403, roles.length === 1 ? ROLE_ONLY[roles[0]] : tr("errors.route_auth.net_dostupa"));
  return { ok: true, supabase, userId, role: actual, institutionId } as const;
}

/**
 * Запрос разработчика платформы (profiles.is_developer, см. миграцию
 * 20261022120000_dev_panel) со страницы этого же сайта. Роль не важна:
 * админ учреждения без флага получает 403.
 */
export async function requireDeveloper(request: Request) {
  if (!sameSite(request)) return fail(403, tr("errors.route_auth.zapros_s_chuzhogo_sayta_otklonen"));
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return fail(401, tr("errors.route_auth.sessiya_istekla_voydite_snova"));
  const { data: developer, error } = await supabase.rpc("is_developer");
  if (isMfaError(error)) return fail(401, MFA_NEEDED());
  if (developer !== true) return fail(403, tr("errors.route_auth.net_dostupa"));
  // Разработчику 2FA обязательна (как require_developer() в базе)
  if (data?.claims.aal !== "aal2") return fail(401, MFA_NEEDED());
  return { ok: true, supabase, userId } as const;
}

/**
 * Любой вошедший пользователь со страницы этого же сайта, прошедший 2FA,
 * если она нужна аккаунту (app_status().mfa_ok). Возвращает клиент с его
 * сессией, id и email.
 */
export async function requireSession(request: Request) {
  if (!sameSite(request)) return fail(403, tr("errors.route_auth.zapros_s_chuzhogo_sayta_otklonen"));
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return fail(401, tr("errors.route_auth.sessiya_istekla_voydite_snova"));
  const { data: status } = await supabase.rpc("app_status");
  if ((status as { mfa_ok?: boolean } | null)?.mfa_ok === false)
    return fail(401, MFA_NEEDED());
  return { ok: true, supabase, userId: user.id, email: user.email ?? "" } as const;
}
