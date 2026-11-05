"use client";

import { Ban, LoaderCircle, LogOut, RefreshCw, Wrench } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  fetchAppStatus,
  MAINTENANCE_RETURN_KEY,
} from "@/components/app-status";
import { BlkLogo } from "@/components/ui/blk-logo";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useSignOut } from "@/components/ui/use-sign-out";
import {
  MAINTENANCE_PATH,
  MAINTENANCE_TITLE,
  SUSPENDED_PATH,
  SUSPENDED_TITLE,
} from "@/lib/dev/maintenance";
import type { AppStatus } from "@/lib/dev/types";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { sameOriginPath } from "@/lib/supabase/home";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const POLL_MS = 30_000;

type Kind = "maintenance" | "suspended";

const SCREEN = {
  maintenance: {
    path: MAINTENANCE_PATH,
    title: MAINTENANCE_TITLE,
    done: "Работы завершены",
    text: "Мы обновляем Blvck.App. Обычно это занимает несколько минут — страница откроется сама.",
    Icon: Wrench,
  },
  suspended: {
    path: SUSPENDED_PATH,
    title: SUSPENDED_TITLE,
    done: "Доступ восстановлен",
    text: "Доступ вашего учреждения к Blvck.App временно приостановлен. Обратитесь к администрации учреждения — как только доступ вернут, страница откроется сама.",
    Icon: Ban,
  },
} as const;

/** Блокировка снята — туда, где застал её (или в свой кабинет через /login). */
function leave(kind: Kind) {
  if (window.location.pathname !== SCREEN[kind].path) {
    window.location.reload(); // proxy подставил заглушку вместо этой страницы
    return;
  }
  let back: string | null = null;
  try {
    back = sessionStorage.getItem(MAINTENANCE_RETURN_KEY);
    sessionStorage.removeItem(MAINTENANCE_RETURN_KEY);
  } catch {
    // Хранилище недоступно — в кабинет
  }
  window.location.replace(sameOriginPath(back) ?? "/login");
}

/**
 * «Идут технические работы» / «Доступ приостановлен» (учреждение) — веб и
 * мобилка, сама проверяет раз в 30 с.
 */
export function MaintenanceScreen({ kind = "maintenance" }: { kind?: Kind }) {
  const screen = SCREEN[kind];
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [finished, setFinished] = useState(!isSupabaseConfigured);
  const { signOut, pending } = useSignOut();

  const check = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setChecking(true);
    const next = await fetchAppStatus().catch(() => null);
    setChecking(false);
    setStatus(next);
    if (next && !next.maintenance && !next.suspended) {
      setFinished(true);
      leave(kind);
    }
  }, [kind]);

  useEffect(() => {
    const first = setTimeout(() => void check(), 0);
    const timer = setInterval(() => void check(), POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [check]);

  return (
    <main className="relative flex min-h-dvh flex-1 flex-col items-center justify-center overflow-hidden bg-blk-bg px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-blk-text">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-blk-accent/10 blur-[140px]"
      />
      <BlkLogo className="relative text-3xl" />
      <section className="relative mt-8 flex w-full max-w-md flex-col items-center rounded-2xl border border-blk-border bg-blk-card px-6 py-8 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
          <screen.Icon className="size-6" />
        </span>
        <h1 className="mt-4 text-xl font-semibold">
          {valueLabel(finished ? screen.done : screen.title)}
        </h1>
        <p className="mt-2 text-sm whitespace-pre-line text-blk-muted">
          {finished
            ? tr("common.maintenance_screen.otkryvaem_prilozhenie")
            : (kind === "maintenance" && status?.message) || screen.text}
        </p>
        <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => void check()}
            disabled={checking}
            className={`${primaryButtonClass} justify-center disabled:opacity-70`}
          >
            {checking ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            {tr("common.maintenance_screen.proverit_snova")}
          </button>
          {status ? (
            <button
              type="button"
              onClick={() => void signOut()}
              disabled={pending}
              className={`${secondaryButtonClass} justify-center`}
            >
              <LogOut className="size-4" />
              {tr("common.maintenance_screen.vyyti")}
            </button>
          ) : (
            <Link
              href="/login"
              className={`${secondaryButtonClass} justify-center`}
            >
              {tr("common.maintenance_screen.voyti")}
            </Link>
          )}
        </div>
        {status?.developer && (
          <Link
            href="/dev#maintenance"
            className="mt-4 text-sm text-blk-accent hover:underline"
          >
            {tr("common.maintenance_screen.panel_razrabotchika")}
          </Link>
        )}
      </section>
    </main>
  );
}
