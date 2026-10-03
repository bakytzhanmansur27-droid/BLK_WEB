import type { SupabaseClient } from "@supabase/supabase-js";

/** Кабинет каждой роли — куда ведём после входа и с /login, если уже вошли. */
export const ROLE_HOME = {
  admin: "/",
  teacher: "/teacher",
  student: "/student",
} as const;

export type Role = keyof typeof ROLE_HOME;

/**
 * Кабинет вошедшего пользователя по роли из profiles; null — сессии нет.
 * Работает и с серверным (proxy), и с браузерным клиентом.
 */
export async function signedInHome(
  supabase: SupabaseClient,
): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims.sub;
  if (!uid) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", uid)
    .maybeSingle();
  return ROLE_HOME[(profile?.role as Role | undefined) ?? "student"];
}
