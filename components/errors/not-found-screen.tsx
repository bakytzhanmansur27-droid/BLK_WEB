"use client";

import { Compass } from "lucide-react";
import Link from "next/link";
import { GlassZone } from "@/components/glass/zone";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { primaryButtonClass } from "@/components/ui/modal";
import { tr } from "@/lib/i18n";

/** Страница не найдена: общий фон и стеклянная карточка.  */
export function NotFoundScreen() {
  return (
    <GlassZone>
      <main className="flex min-h-dvh flex-1 flex-col items-center justify-center px-4 py-8 text-blk-text">
        <BlkLockup size={56} className="gap-3">
          <BlkLogo className="text-3xl" />
        </BlkLockup>
        <section className="g-surface g-blur mt-8 flex w-full max-w-md flex-col items-center rounded-[var(--g-radius-hero)] px-6 py-8 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
            <Compass className="size-6" />
          </span>
          <h1 className="mt-4 text-xl font-semibold">
            {tr("common.not_found.title")}
          </h1>
          <p className="mt-2 text-sm text-blk-muted">
            {tr("common.not_found.text")}
          </p>
          <Link href="/" className={`${primaryButtonClass} mt-6`}>
            {tr("common.not_found.home")}
          </Link>
        </section>
      </main>
    </GlassZone>
  );
}
