import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { IdleTimeout } from "@/components/auth/idle-timeout";
import { MFA_PATH } from "@/lib/dev/maintenance";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isPhoneUserAgent, loginHref, signedInHome } from "@/lib/supabase/home";
import { createClient } from "@/lib/supabase/server";

/**
 * Панель разработчика — только с profiles.is_developer (is_developer() в
 * базе). Proxy уже перенаправил остальных; здесь — вторая проверка на
 * сервере. Данные панели всё равно отдают только dev_* (RPC с той же
 * проверкой) и /api/dev/* (requireDeveloper).
 */
export default async function DevLayout({ children }: { children: ReactNode }) {
  if (!isSupabaseConfigured)
    return (
      <main className="flex min-h-screen flex-1 items-center justify-center bg-blk-bg px-4 text-center text-sm text-blk-muted">
        Панель разработчика работает только с подключённым Supabase
      </main>
    );

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims.sub) redirect(loginHref("/dev"));
  // Разработчику 2FA обязательна: без кода база ему закрыта
  if (data.claims.aal !== "aal2")
    redirect(`${MFA_PATH}?next=${encodeURIComponent("/dev")}`);
  const { data: developer } = await supabase.rpc("is_developer");
  if (developer !== true) {
    const phone = isPhoneUserAgent((await headers()).get("user-agent"));
    redirect((await signedInHome(supabase, phone)) ?? "/login");
  }
  return (
    <>
      {children}
      {/* 30 минут без действий — выход */}
      <IdleTimeout />
    </>
  );
}
