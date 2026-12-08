"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useDataApi } from "@/lib/data/provider";
import { STORAGE_KEY } from "@/lib/data/version";
import { disablePush } from "@/lib/push/client";
import { createClient } from "@/lib/supabase/client";
import { clearLocalData } from "@/lib/local-data";
import { clearPhotoCache } from "@/lib/background-photo";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

/** В демо-режиме blk:data — это сама демо-база, её не трогаем. */
function clearDeviceData() {
  try {
    clearLocalData(
      localStorage,
      sessionStorage,
      isSupabaseConfigured ? undefined : STORAGE_KEY,
    );
  } catch {
    // Хранилище недоступно — чистить нечего
  }
}

const PUSH_FORGET_MS = 3_000;

/**
 * Идёт выход: сессии уже нет, но браузер ещё уходит на /login. RoleGate в это
 * время не перенаправляет сам — иначе обрывает переход и оставляет ?next=.
 */
let signingOut = false;
export const isSigningOut = () => signingOut;

/**
 * «Выйти»: завершает сессию Supabase на этом устройстве (отзывает его
 * refresh-токен и чистит куки; другие устройства остаются в аккаунте),
 * чистит локальные данные (ключи blk:*, в том числе историю Blink —
 * lib/local-data.ts) и полностью перезагружает приложение на /login.
 * location.replace, а не router: снимок данных в памяти исчезает, а запись
 * кабинета в истории заменяется входом — «Назад» не покажет кабинет
 * (страницы из bfcache перезагружает BackForwardGuard).
 * Push этого устройства выключается до выхода (пока есть сессия): на общем
 * компьютере уведомления прежнего аккаунта приходить не должны.
 * Без Supabase (демо) — то же без signOut.
 */
export function useSignOut() {
  const api = useDataApi();
  const [pending, setPending] = useState(false);

  async function signOut() {
    if (pending) return;
    setPending(true);
    if (isSupabaseConfigured) {
      // Не дольше PUSH_FORGET_MS: выход не ждёт медленной сети
      await Promise.race([
        disablePush(api).catch(() => {}),
        new Promise((r) => setTimeout(r, PUSH_FORGET_MS)),
      ]);
      // Только это устройство: выход на ноутбуке не должен выкидывать
      // студента из приложения на телефоне (scope по умолчанию — global)
      signingOut = true;
      const { error } = await createClient().auth.signOut({ scope: "local" });
      if (error) {
        signingOut = false;
        setPending(false);
        toast.error(tr("common.use_sign_out.ne_udalos_vyyti"), {
          description: tr("common.use_sign_out.proverte_soedinenie_i_poprobuyte_esche"),
        });
        return;
      }
    }
    clearDeviceData();
    // Своё фото фона — из кеша устройства (Cache Storage, не localStorage)
    await Promise.race([
      clearPhotoCache(),
      new Promise((r) => setTimeout(r, 1_000)),
    ]);
    window.location.replace("/login");
  }

  return { signOut, pending };
}
