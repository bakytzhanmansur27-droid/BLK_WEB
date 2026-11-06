"use client";

import { Copy, LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  primaryButtonClass,
} from "@/components/ui/modal";
import {
  startTotpEnrollment,
  TOTP_DIGITS,
  verifyTotp,
  type TotpEnrollment,
} from "@/lib/auth/mfa";
import { tr } from "@/lib/i18n";

/** Поле 6-значного кода: цифры, автозаполнение из SMS/ключей iOS. */
export function TotpCodeForm({
  factorId,
  submitLabel,
  onVerified,
}: {
  factorId: string;
  submitLabel: string;
  onVerified: () => void | Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    const failed = await verifyTotp(factorId, code);
    if (failed) {
      setPending(false);
      setError(failed);
      setCode("");
      return;
    }
    await onVerified();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={tr("common.auth_totp.kod_iz_prilozheniya")} error={error ?? undefined}>
        <input
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={TOTP_DIGITS + 2}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/[^\d\s]/g, ""));
            setError(null);
          }}
          placeholder={"0".repeat(TOTP_DIGITS)}
          className={`${fieldClass} text-center font-mono text-lg tracking-[0.4em]`}
        />
      </Field>
      <button
        type="submit"
        disabled={pending}
        className={`${primaryButtonClass} justify-center disabled:cursor-wait disabled:opacity-80`}
      >
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          <ShieldCheck className="size-4" />
        )}
        {submitLabel}
      </button>
    </form>
  );
}

/**
 * Подключение 2FA: QR для приложения-аутентификатора (Google Authenticator,
 * Microsoft Authenticator, 1Password…) или секрет вручную, затем код.
 */
export function TotpEnroll({
  onEnrolled,
}: {
  onEnrolled: () => void | Promise<void>;
}) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    startTotpEnrollment()
      .then((e) => active && setEnrollment(e))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, []);

  if (error)
    return <p data-selectable className="text-sm text-[#ff8fae]">{error}</p>;
  if (!enrollment)
    return (
      <div className="flex items-center justify-center gap-2 py-6 text-sm text-blk-muted">
        <LoaderCircle className="size-4 animate-spin text-blk-accent" />
        {tr("common.auth_totp.gotovim_qr_kod")}
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-blk-muted">
        <li>
          {tr("common.auth_totp.otkroyte_prilozhenie_autentifikator_goog")}
        </li>
        <li>{tr("common.auth_totp.otskaniruyte_qr_kod_ili_vvedite")}</li>
        <li>{tr("common.auth_totp.vvedite_6_znachnyy_kod_iz")}</li>
      </ol>
      <div className="flex flex-col items-center gap-3">
        {/* QR приходит от Supabase Auth как data:image/svg+xml — только картинкой */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={enrollment.qr}
          alt={tr("common.auth_totp.qr_kod_dlya_prilozheniya_autentifikatora")}
          className="size-44 rounded-xl bg-white p-2"
        />
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(enrollment.secret)
              .then(() => toast.success(tr("common.auth_totp.klyuch_skopirovan")));
          }}
          data-selectable
          className="flex max-w-full items-center gap-2 rounded-xl border border-blk-border bg-(--blk-surface) px-3 py-2 font-mono text-xs break-all text-blk-text hover:bg-(--blk-surface-2)"
          title={tr("common.auth_totp.skopirovat_klyuch")}
        >
          <Copy className="size-3.5 shrink-0 text-blk-muted" />
          {enrollment.secret}
        </button>
      </div>
      <TotpCodeForm
        factorId={enrollment.factorId}
        submitLabel={tr("common.auth_totp.podklyuchit")}
        onVerified={onEnrolled}
      />
    </div>
  );
}
