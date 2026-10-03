import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { requireSupabaseEnv } from "./env";

/**
 * Клиент Supabase для Server Components, Server Actions и Route Handlers.
 * Создаётся на каждый запрос — не кешировать в глобальной переменной.
 */
export async function createClient() {
  const { url, key } = requireSupabaseEnv();
  const cookieStore = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Вызов из Server Component: куки там менять нельзя.
          // Сессию обновляет proxy.ts, поэтому ошибку можно игнорировать.
        }
      },
    },
  });
}
