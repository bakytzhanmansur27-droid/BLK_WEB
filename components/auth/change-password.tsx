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
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isPhoneUserAgent, signedInHome } from "@/lib/supabase/home";

const MIN_PASSWORD = 8;

type State =
  | { step: "checking" }
  | { step: "form"; email: string }
  | { step: "signed-out" };

/**
 * Вход по временному паролю (аккаунт создан в панели разработчика,
 * profiles.must_change_password): задать свой пароль → свой кабинет.
 * Флаг снимает RPC password_changed() после смены пароля в Auth.
 */
export function ChangePassword() {
  const [state, setState] = useState<State>(
    isSupabaseConfigured ? { step: "checking" } : { step: "signed-out" },
  );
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
    if (password.length < MIN_PASSWORD)
      return setError(`Пароль — не меньше ${MIN_PASSWORD} символов`);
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
            ? "Это временный пароль — придумайте новый"
            : `Не удалось сохранить пароль: ${error.message}`,
      );
      return;
    }
    const { error: flagError } = await supabase.rpc("password_changed");
    if (flagError) {
      setSaving(false);
      setError(
        `Пароль сохранён, но не удалось продолжить: ${flagError.message}`,
      );
      return;
    }
    toast.success("Пароль сохранён", {
      description: "Добро пожаловать в Blvck.App",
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
          Проверяем вход…
        </div>
      )}

      {state.step === "signed-out" && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <h1 className="text-xl font-semibold">Сначала войдите</h1>
          <p className="text-sm text-blk-muted">
            Войдите с временным паролем, который вам передали, — затем здесь
            можно будет задать свой.
          </p>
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
              Смените временный пароль
            </h1>
            <p className="mt-1 text-sm text-blk-muted">
              Вы вошли как {state.email} с временным паролем. Придумайте свой —
              временный после этого перестанет работать.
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
            Сохранить и продолжить
          </button>
        </form>
      )}
    </div>
  );
}
