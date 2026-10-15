"use client";

import { Eye, EyeOff, KeyRound, LoaderCircle, MailWarning } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useDataApi } from "@/lib/data/provider";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isPhoneUserAgent, signedInHome } from "@/lib/supabase/home";
import { MIN_PASSWORD, passwordError } from "@/lib/auth/password";

type State =
  | { step: "checking" }
  | { step: "form"; email: string }
  | { step: "error"; message: string };

/**
 * Ссылка из письма до создания клиента Supabase: он сам разбирает адрес
 * при создании, а в PKCE-режиме не принимает токены из #hash.
 */
function takeLinkParams() {
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  // Токены не должны остаться в адресной строке и истории
  window.history.replaceState(null, "", url.pathname);
  return { hash, query: url.searchParams };
}

function linkError(code: string | null, description: string | null) {
  if (code === "otp_expired")
    return "Ссылка устарела. Попросите администратора отправить приглашение повторно.";
  return description
    ? `Ссылка не сработала: ${description}`
    : "Ссылка недействительна. Попросите администратора отправить приглашение повторно.";
}

/** Разобрать ссылку один раз (StrictMode запускает эффекты дважды). */
let establishing: Promise<string> | null = null;
function establishOnce() {
  establishing ??= establish();
  return establishing;
}

/** Сессия по ссылке из письма; возвращает email приглашённого. */
async function establish(): Promise<string> {
  const { hash, query } = takeLinkParams();
  const supabase = createClient();
  const errorCode = hash.get("error_code") ?? query.get("error_code");
  const errorText =
    hash.get("error_description") ?? query.get("error_description");
  if (errorCode || errorText) throw new Error(linkError(errorCode, errorText));

  const accessToken = hash.get("access_token");
  const refreshToken = hash.get("refresh_token");
  const tokenHash = query.get("token_hash");
  const code = query.get("code");
  if (accessToken && refreshToken) {
    // Стандартное письмо: токены в #hash (implicit)
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw new Error(linkError(null, error.message));
  } else if (tokenHash) {
    // Свой шаблон письма: ?token_hash=…&type=invite
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: query.get("type") === "recovery" ? "recovery" : "invite",
    });
    if (error) throw new Error(linkError(error.code ?? null, error.message));
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw new Error(linkError(null, error.message));
  }
  // Без параметров — страницу открыли повторно: сессия уже должна быть
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error(linkError(null, null));
  return data.user.email ?? "";
}

/** Приглашение: сессия по ссылке из письма → задать пароль → свой кабинет. */
export function AcceptInvite() {
  const router = useRouter();
  const api = useDataApi();
  const [state, setState] = useState<State>(
    isSupabaseConfigured
      ? { step: "checking" }
      : {
          step: "error",
          message:
            "Supabase не подключён — в демо-режиме приглашения не отправляются.",
        },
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
      .then((email) => active && setState({ step: "form", email }))
      .catch(
        (e: Error) => active && setState({ step: "error", message: e.message }),
      );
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
    if (password !== confirm) return setError("Пароли не совпадают");
    setError(null);
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setSaving(false);
      setError(
        error.code === "weak_password"
          ? "Слишком простой пароль — добавьте цифры и буквы разного регистра"
          : error.code === "same_password"
            ? "Этот пароль уже установлен — придумайте новый"
            : `Не удалось сохранить пароль: ${error.message}`,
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
    toast.success("Пароль сохранён", {
      description: "Добро пожаловать в Blvck.App",
    });
    router.replace(home);
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-blk-border bg-blk-card/90 p-7 shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9)] backdrop-blur">
      {state.step === "checking" && (
        <div className="flex flex-col items-center gap-3 py-8 text-sm text-blk-muted">
          <LoaderCircle className="size-6 animate-spin text-blk-accent" />
          Проверяем ссылку из письма…
        </div>
      )}

      {state.step === "error" && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-[#ff5c8a]/10 text-[#ff8fae]">
            <MailWarning className="size-6" />
          </div>
          <h1 className="text-xl font-semibold">Приглашение не открылось</h1>
          <p className="text-sm text-blk-muted">{state.message}</p>
          <Link href="/login" className={secondaryButtonClass}>
            Перейти ко входу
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
              Задайте пароль
            </h1>
            <p className="mt-1 text-sm text-blk-muted">
              Аккаунт {state.email} создан администратором. Придумайте пароль —
              с ним вы будете входить в свой кабинет.
            </p>
          </div>
          <Field label="Новый пароль">
            <div className="relative">
              <input
                autoFocus
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`Не меньше ${MIN_PASSWORD} символов`}
                className={`${fieldClass} pr-11`}
              />
              <button
                type="button"
                aria-label={show ? "Скрыть пароль" : "Показать пароль"}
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
          <Field label="Повторите пароль" error={error ?? undefined}>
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
            Сохранить и войти
          </button>
        </form>
      )}
    </div>
  );
}
