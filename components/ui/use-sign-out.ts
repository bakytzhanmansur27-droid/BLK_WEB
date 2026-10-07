"use client";

import { useState } from "react";
import { toast } from "sonner";
import { STORAGE_KEY } from "@/lib/data/store";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Локальные данные пользователя: ключи blk:* (ник/настройки демо, QR-сессии)
 * и sessionStorage. В демо-режиме blk:data — это сама демо-база, её не трогаем.
 */
function clearLocalData() {
  try {
    for (const key of Object.keys(localStorage))
      if (
        key.startsWith("blk:") &&
        (isSupabaseConfigured || key !== STORAGE_KEY)
      )
        localStorage.removeItem(key);
    sessionStorage.clear();
  } catch {
    // Хранилище недоступно — чистить нечего
  }
}

/**
 * «Выйти»: завершает сессию Supabase на этом устройстве (отзывает его
 * refresh-токен и чистит куки; другие устройства остаются в аккаунте),
 * чистит локальные данные и полностью перезагружает приложение на /login.
 * location.replace, а не router: снимок данных в памяти исчезает, а запись
 * кабинета в истории заменяется входом — «Назад» не покажет кабинет
 * (страницы из bfcache перезагружает BackForwardGuard).
 * Без Supabase (демо) — то же без signOut.
 */
export function useSignOut() {
  const [pending, setPending] = useState(false);

  async function signOut() {
    if (pending) return;
    setPending(true);
    if (isSupabaseConfigured) {
      // Только это устройство: выход на ноутбуке не должен выкидывать
      // студента из приложения на телефоне (scope по умолчанию — global)
      const { error } = await createClient().auth.signOut({ scope: "local" });
      if (error) {
        setPending(false);
        toast.error("Не удалось выйти", {
          description: "Проверьте соединение и попробуйте ещё раз",
        });
        return;
      }
    }
    clearLocalData();
    window.location.replace("/login");
  }

  return { signOut, pending };
}
