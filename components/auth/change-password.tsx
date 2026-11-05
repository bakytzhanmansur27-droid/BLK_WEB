"use client";

import { Eye, EyeOff, KeyRound, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { changePasswordRequest } from "@/lib/auth/change-password";
import { MIN_PASSWORD, passwordError } from "@/lib/auth/password";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isPhoneUserAgent, signedInHome } from "@/lib/supabase/home";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type State =
  | { step: "checking" }
  | { step: "form"; email: string }
  | { step: "signed-out" };

/**
 * Вход по временному паролю (аккаунт создан в панели разработчика,
 * profiles.must_change_password): задать свой пароль → свой кабинет.
 * Пароль меняет и флаг снимает сервер — POST /api/auth/password (нужен
 * и временный пароль: без настоящей смены отметка не снимется).
 */
export function ChangePassword() {
  const [state, setState] = useState<State>(
    isSupabaseConfigured ? { step: "checking" } : { step: "signed-out" },
  );
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!active) return;
        setState(
          data.user
            ? { step: "form", email: data.user.email ?? "" }
            : { step: "signed-out" },
        );
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (state.step !== "form") return;
    if (!current) return setError(tr("auth.change_password.vvedite_vremennyy_parol"));
    const invalid = passwordError(password, state.email);
    if (invalid) return setError(invalid);
    if (password !== confirm) return setError(tr("auth.accept_invite.paroli_ne_sovpadayut"));
    setError(null);
    setSaving(true);
    const failed = await changePasswordRequest(current, password);
    if (failed) {
      setSaving(false);
      setError(failed);
      return;
    }
    const supabase = createClient();
    toast.success(tr("auth.accept_invite.parol_sohranen"), {
      description: tr("auth.accept_invite.dobro_pozhalovat_v_blvck_app"),
    });
    const home =
      (await signedInHome(supabase, isPhoneUserAgent(navigator.userAgent))) ??
      "/login";
    // Полная загрузка: кабинет прочитает данные уже без временного пароля
    window.location.replace(home);
  }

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
          <p className="text-sm text-blk-muted">
            {tr("auth.change_password.voydite_s_vremennym_parolem_kotoryy")}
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
              {tr("auth.change_password.smenite_vremennyy_parol")}
            </h1>
            <p className="mt-1 text-sm text-blk-muted">
              {tr("auth.change_password.vy_voshli_kak_s_vremennym", { email: state.email })}
            </p>
          </div>
          <Field label={tr("auth.change_password.vremennyy_parol")}>
            <input
              autoFocus
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={fieldClass}
            />
          </Field>
          <Field label={valueLabel("Новый пароль")}>
            <div className="relative">
              <input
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
            {tr("auth.change_password.sohranit_i_prodolzhit")}
          </button>
        </form>
      )}
    </div>
  );
}
