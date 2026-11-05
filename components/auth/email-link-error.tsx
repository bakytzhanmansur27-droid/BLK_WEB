"use client";

import { CircleCheck, LoaderCircle, MailWarning } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  canRequestNewLink,
  LINK_ERROR_TITLE,
  LINK_ERROR_TITLE_UNKNOWN,
  linkErrorText,
  type EmailLinkType,
  type LinkFailure,
} from "@/lib/auth/email-link";
import { requestPasswordReset } from "@/lib/auth/reset";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Ссылка из письма не сработала (/auth/link-error и /auth/accept): заголовок
 * по типу ссылки, понятная причина без технических деталей и «Запросить новую
 * ссылку» — письмо «Сбросить пароль» на указанный email (подходит и для
 * приглашения: по нему задаётся пароль). Содержимое карточки, без неё самой.
 */
export function EmailLinkError({
  type,
  failure,
}: {
  type: EmailLinkType | null;
  failure: LinkFailure;
}) {
  const [step, setStep] = useState<"info" | "form" | "sent">("info");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const canRequest = isSupabaseConfigured && canRequestNewLink(type);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) return setError(tr("auth.email_link_error.ukazhite_email"));
    setError(null);
    setSending(true);
    const failed = await requestPasswordReset(value);
    setSending(false);
    if (failed) return setError(failed);
    setStep("sent");
  }

  if (step === "sent")
    return (
      <div className="flex flex-col items-center gap-4 py-4 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-emerald-300/10 text-emerald-300">
          <CircleCheck className="size-6" />
        </div>
        <h1 className="text-xl font-semibold">{tr("auth.email_link_error.proverte_pochtu")}</h1>
        <p className="text-sm text-blk-muted">
          {tr("auth.email_link_error.esli_zaregistrirovan_na_nego_pridet", { toLowerCase: email.trim().toLowerCase() })}
        </p>
        <Link href="/login" className={secondaryButtonClass}>
          {tr("auth.email_link_error.ko_vhodu")}
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-[#ff5c8a]/10 text-[#ff8fae]">
        <MailWarning className="size-6" />
      </div>
      <h1 className="text-xl font-semibold">
        {type ? LINK_ERROR_TITLE[type] : LINK_ERROR_TITLE_UNKNOWN()}
      </h1>
      <p data-selectable className="text-sm text-blk-muted">
        {linkErrorText(type, failure)}
      </p>

      {step === "form" ? (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex w-full flex-col gap-3 text-left"
        >
          <Field label="Email" error={error ?? undefined}>
            <input
              autoFocus
              type="email"
              name="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@college.kz"
              className={fieldClass}
            />
          </Field>
          <button
            type="submit"
            disabled={sending}
            className={`${primaryButtonClass} justify-center disabled:cursor-wait disabled:opacity-80`}
          >
            {sending && <LoaderCircle className="size-4 animate-spin" />}
            {tr("auth.email_link_error.otpravit_ssylku")}
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          {canRequest && (
            <button
              type="button"
              onClick={() => setStep("form")}
              className={primaryButtonClass}
            >
              {tr("auth.email_link_error.zaprosit_novuyu_ssylku")}
            </button>
          )}
          <Link href="/login" className={secondaryButtonClass}>
            {tr("auth.email_link_error.ko_vhodu")}
          </Link>
        </div>
      )}
    </div>
  );
}
