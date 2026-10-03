"use client";

import { ArrowRight, Smartphone } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { isPhoneUserAgent, STUDENT_MOBILE_HOME } from "@/lib/supabase/home";

const noop = () => () => {};

/**
 * Студент открыл веб-кабинет с телефона — предлагаем мобильную версию
 * (без принудительного редиректа). На сервере и при гидратации — ничего.
 */
export function MobileVersionBanner() {
  const phone = useSyncExternalStore(
    noop,
    () => isPhoneUserAgent(navigator.userAgent),
    () => false,
  );
  if (!phone) return null;
  return (
    <Link
      href={STUDENT_MOBILE_HOME}
      className="flex items-center gap-3 rounded-2xl border border-blk-accent/30 bg-blk-accent/10 px-4 py-3 text-sm"
    >
      <Smartphone className="size-5 shrink-0 text-blk-accent" />
      <span className="flex-1 font-medium text-blk-accent">
        Открыть мобильную версию
      </span>
      <ArrowRight className="size-4 shrink-0 text-blk-accent" />
    </Link>
  );
}
