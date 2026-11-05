"use client";

import { Clock, LogOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useSignOut } from "@/components/ui/use-sign-out";
import { idleState } from "@/lib/auth/idle";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

/** Последнее действие — общее для всех вкладок (ключ blk:* стирает «Выйти»). */
const ACTIVITY_KEY = "blk:last-activity";
export { IDLE_LIMIT_MS } from "@/lib/auth/idle";
const TICK_MS = 1_000;
/** Отметку активности пишем не чаще — события мыши частые */
const WRITE_EVERY_MS = 15_000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"];

function readActivity() {
  try {
    const value = Number(localStorage.getItem(ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeActivity(at: number) {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(at));
  } catch {
    // Приватный режим — считаем активность только в этой вкладке
  }
}

/**
 * Выход после 30 минут без действий — админка и панель разработчика
 * (там доступ ко всем данным учреждения / платформы). За минуту — окно
 * «Сессия скоро завершится» с «Продолжить». Активность в любой вкладке
 * продлевает сессию во всех. В демо (без Supabase) не работает.
 */
export function IdleTimeout() {
  const { signOut } = useSignOut();
  const [leftMs, setLeftMs] = useState<number | null>(null);
  const lastRef = useRef(0);
  const signingOutRef = useRef(false);
  // signOut из хука новый на каждый рендер — таймер берёт его из ref
  const signOutRef = useRef(signOut);
  useEffect(() => {
    signOutRef.current = signOut;
  });

  const markActive = useCallback(() => {
    const now = Date.now();
    if (now - lastRef.current < WRITE_EVERY_MS) return;
    lastRef.current = now;
    writeActivity(now);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const stored = readActivity();
    // Вкладку открыли после долгого перерыва — сначала проверка ниже
    lastRef.current = stored ?? Date.now();
    if (!stored) writeActivity(lastRef.current);

    const onActivity = () => {
      if (document.visibilityState === "visible") markActive();
    };
    for (const e of ACTIVITY_EVENTS)
      window.addEventListener(e, onActivity, { passive: true });

    const timer = setInterval(() => {
      const { last, left, phase } = idleState(
        lastRef.current,
        readActivity(),
        Date.now(),
      );
      lastRef.current = last;
      if (phase === "expired") {
        if (!signingOutRef.current) {
          signingOutRef.current = true;
          void signOutRef.current();
        }
        return;
      }
      setLeftMs(phase === "warn" ? left : null);
    }, TICK_MS);

    return () => {
      clearInterval(timer);
      for (const e of ACTIVITY_EVENTS)
        window.removeEventListener(e, onActivity);
    };
  }, [markActive]);

  if (leftMs === null) return null;
  const seconds = Math.max(0, Math.ceil(leftMs / 1000));
  return (
    <Modal
      title={tr("common.auth_idle_timeout.sessiya_skoro_zavershitsya")}
      onClose={() => {
        lastRef.current = 0;
        markActive();
        setLeftMs(null);
      }}
      closeOnBackdrop={false}
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="flex items-center gap-2 text-blk-muted">
          <Clock className="size-4 text-amber-300" />
          {tr("common.auth_idle_timeout.vy_ne_rabotali_29_minut")}{" "}
          <span className="font-medium text-blk-text tabular-nums">
            {tr("common.auth_idle_timeout.s", { seconds })}
          </span>
        </p>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <button
            type="button"
            onClick={() => {
              lastRef.current = 0;
              markActive();
              setLeftMs(null);
            }}
            className={`${primaryButtonClass} justify-center`}
          >
            {tr("common.auth_idle_timeout.prodolzhit_rabotu")}
          </button>
          <button
            type="button"
            onClick={() => {
              signingOutRef.current = true;
              void signOut();
            }}
            className={`${secondaryButtonClass} justify-center`}
          >
            <LogOut className="size-4" />
            {tr("common.maintenance_screen.vyyti")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
