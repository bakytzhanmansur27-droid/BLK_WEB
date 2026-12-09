"use client";

import { LoaderCircle, Save, ShieldCheck, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { PAYMENT_DETAILS_MAX } from "@/lib/data";
import { isSchemaPending, paymentsApi } from "@/lib/data/payments-api";
import { tr } from "@/lib/i18n";

const PLACEHOLDER = () => tr("admin.payment_details_section.poluchatel_bin_bank_bik_schet");

/**
 * «Учреждение» → «Оплата»: реквизиты для оплаты обучения (банк, счёт /
 * Kaspi, получатель, назначение платежа). Студенты на платной основе видят их
 * в «Оплате» блоком «Как оплатить». Только админ; изменение — в журнал
 * действий (institution_settings_after).
 */
export function PaymentDetailsSection() {
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    paymentsApi
      .paymentDetails()
      .then((v) => {
        if (!alive) return;
        setSaved(v);
        setText(v);
      })
      .catch(
        (e) =>
          alive &&
          setMessage(
            isSchemaPending(e)
              ? (e as Error).message
              : tr("admin.payment_details_section.ne_udalos_zagruzit_rekvizity_obnovite"),
          ),
      );
    return () => {
      alive = false;
    };
  }, []);

  async function save() {
    setPending(true);
    try {
      await paymentsApi.savePaymentDetails(text);
      setSaved(text.trim());
      setText(text.trim());
      toast.success(
        text.trim()
          ? tr("admin.payment_details_section.rekvizity_sohraneny_studenty_vidyat_ih")
          : tr("admin.payment_details_section.rekvizity_ubrany"),
      );
    } catch (e) {
      toastDataError(e, tr("admin.payment_details_section.rekvizity_ne_sohraneny"));
    } finally {
      setPending(false);
    }
  }

  const length = text.trim().length;
  const tooLong = length > PAYMENT_DETAILS_MAX;
  const changed = saved !== null && text.trim() !== saved;

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card p-6">
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <Wallet className="size-5 text-blk-accent" />
        {tr("admin.payment_details_section.rekvizity_dlya_oplaty")}
      </h2>
      <p className="mt-1 text-sm text-blk-muted">
        {tr("admin.payment_details_section.bank_schet_ili_kaspi_poluchatel")}
      </p>

      {message ? (
        <p className="mt-5 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-6 text-center text-sm text-blk-muted">
          {message}
        </p>
      ) : saved === null ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-blk-muted">
          <LoaderCircle className="size-4 animate-spin" />
          {tr("admin.payment_details_section.zagruzhaem")}
        </p>
      ) : (
        <>
          <label className="mt-5 flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">
              {tr("admin.payment_details_section.rekvizity_dlya_oplaty")}
            </span>
            <textarea
              value={text}
              rows={6}
              maxLength={PAYMENT_DETAILS_MAX + 200}
              onChange={(e) => setText(e.target.value)}
              placeholder={PLACEHOLDER()}
              className={`${fieldClass} resize-y leading-relaxed`}
            />
          </label>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span
              className={`text-xs tabular-nums ${tooLong ? "text-[#ff8a94]" : "text-blk-muted"}`}
            >
              {length} / {PAYMENT_DETAILS_MAX}
            </span>
            <button
              type="button"
              onClick={() => void save()}
              disabled={pending || !changed || tooLong}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {pending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              {tr("admin.payment_details_section.sohranit_rekvizity")}
            </button>
          </div>
          <p className="mt-4 flex items-start gap-2 text-xs text-blk-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            {tr("admin.payment_details_section.tolko_rekvizity_uchrezhdeniya_bez_dannyh")}
          </p>
        </>
      )}
    </section>
  );
}
