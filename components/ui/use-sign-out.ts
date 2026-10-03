"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * «Выйти»: завершает сессию Supabase (отзывает refresh-токен и чистит куки)
 * и только потом ведёт на /login — иначе proxy вернёт вошедшего в кабинет.
 * Без Supabase (демо) — просто переход на /login.
 */
export function useSignOut() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    if (pending) return;
    setPending(true);
    if (isSupabaseConfigured) {
      const { error } = await createClient().auth.signOut();
      if (error) {
        setPending(false);
        toast.error("Не удалось выйти", {
          description: "Проверьте соединение и попробуйте ещё раз",
        });
        return;
      }
    }
    router.replace("/login");
    // Серверные ответы, закешированные под старой сессией, больше не нужны
    router.refresh();
  }

  return { signOut, pending };
}
