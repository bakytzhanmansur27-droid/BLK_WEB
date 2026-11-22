"use client";

import { LoaderCircle, LogOut } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Aurora, Glass, NeonRim } from "@/components/glass/glass";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { LanguageRow } from "@/components/ui/language-switch";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useSignOut } from "@/components/ui/use-sign-out";
import { tr } from "@/lib/i18n";
import { TERMS_VERSION } from "@/lib/legal/terms";
import { createClient } from "@/lib/supabase/client";
import { TermsConsent } from "./terms-consent";
import { TermsDocument } from "./terms-document";

export type TermsAcceptance = {
  terms_version: string;
  terms_accepted_at: string;
};

/** Принять текущую версию: RPC accept_terms пишет только свой профиль. */
async function acceptTerms(): Promise<TermsAcceptance> {
  const { data, error } = await createClient().rpc("accept_terms", {
    p_version: TERMS_VERSION,
  });
  if (error) throw new Error(error.message);
  return data as TermsAcceptance;
}

/**
 * Экран соглашения поверх кабинета (AppStatusProvider): во весь экран, своё
 * стекло и фон, кабинет под ним — inert. Пока не нажали «Принимаю», дальше
 * не пускает; «Выйти» — обычный выход. Язык — текущий, можно сменить здесь же.
 */
export function TermsGate({
  onAccepted,
}: {
  onAccepted: (result: TermsAcceptance) => void;
}) {
  const titleId = useId();
  const textRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const { signOut, pending: signingOut } = useSignOut();

  // Страница под экраном не прокручивается; фокус — на текст соглашения
  useEffect(() => {
    const root = document.documentElement;
    const saved = root.style.overflow;
    root.style.overflow = "hidden";
    textRef.current?.focus({ preventScroll: true });
    return () => {
      root.style.overflow = saved;
    };
  }, []);

  async function accept() {
    if (pending) return;
    setPending(true);
    try {
      onAccepted(await acceptTerms());
    } catch (e) {
      toast.error(tr("common.terms.accept_error"), {
        description: (e as Error).message,
      });
      setPending(false);
    }
  }

  return (
    <div
      data-glass
      data-terms-gate
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[70] isolate flex justify-center overflow-hidden"
    >
      <Aurora />
      <div className="flex h-full w-full max-w-2xl flex-col gap-4 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 sm:pb-8">
        <header className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <BlkLockup size={32} className="shrink-0 gap-2.5">
              <BlkLogo className="text-2xl" />
            </BlkLockup>
            <LanguageRow />
          </div>
          <div>
            <h1
              id={titleId}
              className="text-2xl font-semibold tracking-tight text-blk-text"
            >
              {tr("common.terms.title")}
            </h1>
            <p className="mt-1 text-sm text-blk-muted">
              {tr("common.terms.version", { version: TERMS_VERSION })}
            </p>
          </div>
        </header>

        <Glass
          blur
          className="flex min-h-0 flex-1 flex-col rounded-[var(--g-radius-card)]"
        >
          <div
            ref={textRef}
            tabIndex={0}
            role="region"
            aria-label={tr("common.terms.text_label")}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-[var(--g-radius-card)] px-5 py-5 outline-none focus-visible:ring-2 focus-visible:ring-blk-accent/60 focus-visible:ring-inset sm:px-7 sm:py-6"
          >
            <p
              data-selectable
              className="mb-6 text-sm leading-relaxed text-blk-text/90"
            >
              {tr("common.terms.intro")}
            </p>
            <TermsDocument />
          </div>
        </Glass>

        <TermsConsent className="px-1" />

        <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut || pending}
            className={`${secondaryButtonClass} min-h-11 justify-center disabled:opacity-50`}
          >
            {signingOut ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <LogOut className="size-4" />
            )}
            {tr("common.maintenance_screen.vyyti")}
          </button>
          <button
            type="button"
            data-terms-accept
            onClick={() => void accept()}
            disabled={pending || signingOut}
            className={`${primaryButtonClass} relative min-h-11 justify-center px-6 disabled:opacity-60 sm:min-w-44`}
          >
            <NeonRim />
            {pending && <LoaderCircle className="size-4 animate-spin" />}
            {tr("common.terms.accept")}
          </button>
        </footer>
      </div>
    </div>
  );
}
