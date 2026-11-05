"use client";

import { Eye, EyeOff, KeyRound, LoaderCircle, MailWarning } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmailLinkError } from "@/components/auth/email-link-error";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  ACCEPT_PATH,
  linkFailure,
  type LinkFailure,
} from "@/lib/auth/email-link";
import { MIN_PASSWORD, passwordError } from "@/lib/auth/password";
import { useDataApi } from "@/lib/data/provider";
import { MFA_PATH } from "@/lib/dev/maintenance";
import { reportError } from "@/lib/sentry/bridge";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isPhoneUserAgent, signedInHome } from "@/lib/supabase/home";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Приглашение — задать первый пароль; сброс — новый. */
type Flow = "invite" | "recovery";

type State =
  | { step: "checking" }
  | { step: "form"; email: string; flow: Flow }
  | { step: "error"; flow: Flow; failure: LinkFailure }
  | { step: "demo" };

class LinkError extends Error {
  constructor(
    readonly flow: Flow,
    readonly failure: LinkFailure,
  ) {
    super(failure);
  }
}

/**
 * Ссылка из письма до создания клиента Supabase: он сам разбирает адрес
 * при создании, а в PKCE-режиме не принимает токены из #hash.
 */
function takeLinkParams() {
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const flow: Flow =
    (url.searchParams.get("type") ?? hash.get("type")) === "recovery"
      ? "recovery"
      : "invite";
  // Токены не должны остаться в адресной строке и истории; тип — оставить
  // (после 2FA и при повторном открытии экран тот же)
  window.history.replaceState(
    null,
    "",
    flow === "recovery" ? `${url.pathname}?type=recovery` : url.pathname,
  );
  return { hash, query: url.searchParams, flow };
}

/** Разобрать ссылку один раз (StrictMode запускает эффекты дважды). */
let establishing: Promise<{ email: string; flow: Flow }> | null = null;
function establishOnce() {
  establishing ??= establish();
  return establishing;
}

/**
 * Сессия для экрана пароля. Обычно её уже поставил /auth/confirm (ссылка с
 * token_hash, куки сервера) — тогда параметров в адресе нет. Старые письма
 * ({{ .ConfirmationURL }}) приходят сюда с токенами в #hash или ?code=
 * (PKCE: работает только в браузере, где ссылку запросили).
 */
async function establish(): Promise<{ email: string; flow: Flow }> {
  const { hash, query, flow } = takeLinkParams();
  const supabase = createClient();
  const errorCode = hash.get("error_code") ?? query.get("error_code");
  if (errorCode || hash.get("error") || query.get("error"))
    throw new LinkError(flow, linkFailure({ code: errorCode ?? undefined }));

  const failed = (error: { code?: string; status?: number; name?: string }) => {
    const failure = linkFailure(error);
    // Детали (например, «PKCE code verifier not found») — только в Sentry
    if (failure !== "expired") reportError(error);
    return new LinkError(flow, failure);
  };
  const accessToken = hash.get("access_token");
  const refreshToken = hash.get("refresh_token");
  const tokenHash = query.get("token_hash");
  const code = query.get("code");
  if (accessToken && refreshToken) {
    // Старое письмо: токены в #hash (implicit)
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw failed(error);
  } else if (tokenHash) {
    // Ссылка с token_hash прямо сюда (а не на /auth/confirm) — тоже примем
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: flow,
    });
    if (error) throw failed(error);
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw failed(error);
  }
  // Без параметров — сессию поставил /auth/confirm или страницу открыли повторно
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new LinkError(flow, "invalid");
  return { email: data.user.email ?? "", flow };
}

/**
 * Пароль по ссылке из письма: приглашение (первый пароль) или «Забыли
 * пароль?» (новый) → свой кабинет.
 */
export function AcceptInvite() {
  const router = useRouter();
  const api = useDataApi();
  const [state, setState] = useState<State>(
    isSupabaseConfigured ? { step: "checking" } : { step: "demo" },
  );
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    establishOnce()
      .then(
        ({ email, flow }) => active && setState({ step: "form", email, flow }),
      )
      .catch((e: unknown) => {
        if (!active) return;
        if (e instanceof LinkError)
          setState({ step: "error", flow: e.flow, failure: e.failure });
        else {
          reportError(e);
          setState({ step: "error", flow: "invite", failure: "unavailable" });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (state.step !== "form") return;
    const invalid = passwordError(password, state.email);
    if (invalid) return setError(invalid);
    if (password !== confirm) return setError(tr("auth.accept_invite.paroli_ne_sovpadayut"));
    setError(null);
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error?.code === "insufficient_aal") {
      // Аккаунт с 2FA: сначала код, потом вернёмся к этому экрану
      const back =
        state.flow === "recovery"
          ? `${ACCEPT_PATH}?type=recovery`
          : ACCEPT_PATH;
      window.location.replace(`${MFA_PATH}?next=${encodeURIComponent(back)}`);
      return;
    }
    if (error) {
      setSaving(false);
      setError(
        error.code === "weak_password"
          ? tr("common.route.slishkom_prostoy_parol_dobavte_cifry")
          : error.code === "same_password"
            ? tr("auth.accept_invite.etot_parol_uzhe_ustanovlen_pridumayte")
            : tr("auth.accept_invite.ne_udalos_sohranit_parol_poprobuyte"),
      );
      return;
    }
    const home =
      (await signedInHome(supabase, isPhoneUserAgent(navigator.userAgent))) ??
      "/login";
    try {
      await api.reload();
    } catch {
      // Кабинет сам покажет ошибку загрузки с кнопкой «Повторить»
    }
    toast.success(tr("auth.accept_invite.parol_sohranen"), {
      description: tr("auth.accept_invite.dobro_pozhalovat_v_blvck_app"),
    });
    router.replace(home);
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-blk-border bg-blk-card/90 p-7 shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9)] backdrop-blur">
      {state.step === "checking" && (
        <div className="flex flex-col items-center gap-3 py-8 text-sm text-blk-muted">
          <LoaderCircle className="size-6 animate-spin text-blk-accent" />
          {tr("auth.accept_invite.proveryaem_ssylku_iz_pisma")}
        </div>
      )}

      {state.step === "error" && (
        <EmailLinkError type={state.flow} failure={state.failure} />
      )}

      {state.step === "demo" && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-[#ff5c8a]/10 text-[#ff8fae]">
            <MailWarning className="size-6" />
          </div>
          <h1 className="text-xl font-semibold">{tr("auth.accept_invite.ssylki_iz_pisem_nedostupny")}</h1>
          <p className="text-sm text-blk-muted">
            {tr("auth.accept_invite.supabase_ne_podklyuchen_v_demo")}
          </p>
          <Link href="/login" className={secondaryButtonClass}>
            {tr("auth.accept_invite.pereyti_ko_vhodu")}
          </Link>
        </div>
      )}

      {state.step === "form" && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-5"
        >
          <div>
            <div className="flex size-11 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
              <KeyRound className="size-5" />
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">
              {valueLabel(state.flow === "recovery"
                ? tr("auth.accept_invite.zadayte_novyy_parol")
                : tr("auth.accept_invite.zadayte_parol"))}
            </h1>
            <p className="mt-1 text-sm text-blk-muted">
              {state.flow === "recovery"
                ? tr("auth.accept_invite.pridumayte_novyy_parol_dlya_staryy", { email: state.email })
                : tr("auth.accept_invite.akkaunt_sozdan_administratorom_pridumayt", { email: state.email })}
            </p>
          </div>
          <Field label={valueLabel("Новый пароль")}>
            <div className="relative">
              <input
                autoFocus
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tr("auth.accept_invite.ne_menshe_simvolov", { MIN_PASSWORD })}
                className={`${fieldClass} pr-11`}
              />
              <button
                type="button"
                aria-label={show ? tr("auth.accept_invite.skryt_parol") : tr("auth.accept_invite.pokazat_parol")}
                onClick={() => setShow((v) => !v)}
                className="absolute top-1/2 right-3 -translate-y-1/2 text-blk-muted hover:text-blk-text"
              >
                {show ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
          </Field>
          <Field label={tr("auth.accept_invite.povtorite_parol")} error={error ?? undefined}>
            <input
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={fieldClass}
            />
          </Field>
          <button
            type="submit"
            disabled={saving}
            className={`${primaryButtonClass} justify-center disabled:cursor-wait disabled:opacity-80`}
          >
            {saving && <LoaderCircle className="size-4 animate-spin" />}
            {tr("auth.accept_invite.sohranit_i_voyti")}
          </button>
        </form>
      )}
    </div>
  );
}
