"use client";

import { LoaderCircle, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchAppStatus } from "@/components/app-status";
import { TotpCodeForm, TotpEnroll } from "@/components/auth/totp";
import { secondaryButtonClass } from "@/components/ui/modal";
import { useSignOut } from "@/components/ui/use-sign-out";
import { sessionHasAal2, verifiedTotp } from "@/lib/auth/mfa";
import { CHANGE_PASSWORD_PATH } from "@/lib/dev/maintenance";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  DEVELOPER_HOME,
  isPhoneUserAgent,
  safeNext,
  signedInHome,
} from "@/lib/supabase/home";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type State =
  | { step: "checking" }
  | { step: "signed-out" }
  | { step: "error"; message: string }
  | { step: "verify"; factorId: string }
  | { step: "enroll" };

/** Куда после кода: временный пароль → смена, иначе ?next= или свой кабинет. */
async function continueAfterMfa() {
  const status = await fetchAppStatus().catch(() => null);
  if (status?.must_change_password) {
    window.location.replace(CHANGE_PASSWORD_PATH);
    return;
  }
  if (status?.developer) {
    window.location.replace(DEVELOPER_HOME);
    return;
  }
  const next = safeNext(new URLSearchParams(window.location.search).get("next"));
  const home =
    next ??
    (await signedInHome(createClient(), isPhoneUserAgent(navigator.userAgent))) ??
    "/login";
  // Полная загрузка: данные кабинета читаются уже с сессией aal2
  window.location.replace(home);
}

/**
 * /auth/mfa — после входа по паролю, если аккаунту нужна 2FA, а сессия ещё
 * без кода (база отвечает только app_status). Есть подтверждённый фактор —
 * ввод кода; нет (админ или разработчик впервые) — подключение.
 */
export function MfaScreen() {
  const [state, setState] = useState<State>(
    isSupabaseConfigured ? { step: "checking" } : { step: "signed-out" },
  );
  const { signOut, pending } = useSignOut();

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    (async () => {
      const { data } = await createClient().auth.getUser();
      if (!data.user) return active && setState({ step: "signed-out" });
      if (await sessionHasAal2()) return continueAfterMfa();
      const factor = await verifiedTotp();
      if (factor) return active && setState({ step: "verify", factorId: factor.id });
      const status = await fetchAppStatus();
      // 2FA не обязательна и не подключена — здесь делать нечего
      if (status && !status.mfa_required) return continueAfterMfa();
      if (active) setState({ step: "enroll" });
    })().catch(
      (e: Error) => active && setState({ step: "error", message: e.message }),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="w-full max-w-md rounded-2xl border border-blk-border bg-blk-card/90 p-7 shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9)] backdrop-blur">
      {state.step === "checking" && (
        <div className="flex flex-col items-center gap-3 py-8 text-sm text-blk-muted">
          <LoaderCircle className="size-6 animate-spin text-blk-accent" />
          {tr("auth.change_password.proveryaem_vhod")}
        </div>
      )}

      {state.step === "signed-out" && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <h1 className="text-xl font-semibold">{tr("auth.change_password.snachala_voydite")}</h1>
          <Link href="/login" className={secondaryButtonClass}>
            {tr("auth.accept_invite.pereyti_ko_vhodu")}
          </Link>
        </div>
      )}

      {state.step === "error" && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <h1 className="text-xl font-semibold">{tr("auth.mfa_screen.ne_udalos_proverit_2fa")}</h1>
          <p data-selectable className="text-sm text-blk-muted">
            {state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={secondaryButtonClass}
          >
            {tr("common.role_gate.povtorit")}
          </button>
        </div>
      )}

      {(state.step === "verify" || state.step === "enroll") && (
        <div className="flex flex-col gap-5">
          <div>
            <div className="flex size-11 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
              <ShieldCheck className="size-5" />
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">
              {valueLabel(state.step === "verify"
                ? tr("auth.mfa_screen.kod_podtverzhdeniya")
                : tr("auth.mfa_screen.vklyuchite_dvuhfaktornuyu_zaschitu"))}
            </h1>
            <p className="mt-1 text-sm text-blk-muted">
              {valueLabel(state.step === "verify"
                ? tr("auth.mfa_screen.vvedite_6_znachnyy_kod_iz")
                : tr("auth.mfa_screen.dlya_etoy_uchetnoy_zapisi_vhod"))}
            </p>
          </div>
          {state.step === "verify" ? (
            <TotpCodeForm
              factorId={state.factorId}
              submitLabel={tr("auth.mfa_screen.voyti")}
              onVerified={continueAfterMfa}
            />
          ) : (
            <TotpEnroll onEnrolled={continueAfterMfa} />
          )}
          <p className="text-xs text-blk-muted">
            {tr("auth.mfa_screen.net_dostupa_k_prilozheniyu_obratites")}
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={pending}
            className={`${secondaryButtonClass} justify-center`}
          >
            <LogOut className="size-4" />
            {tr("common.maintenance_screen.vyyti")}
          </button>
        </div>
      )}
    </div>
  );
}
