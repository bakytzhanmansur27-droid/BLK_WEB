"use client";

import {
  Bell,
  Info,
  KeyRound,
  Languages,
  LifeBuoy,
  LoaderCircle,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Palette,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { useSignOut } from "@/components/ui/use-sign-out";
import {
  APP_VERSION,
  NOTIFY_KINDS,
  NOTIFY_LABEL,
  SUPPORT_EMAIL,
  type AppSettings,
  type ThemeSetting,
} from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { useMyProfile } from "./my-profile";

const PASSWORD_MIN = 8;

function Group({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="flex items-center gap-1.5 px-1 text-xs font-medium text-blk-muted">
        <Icon className="size-3.5" />
        {title}
      </h3>
      <div className="mt-2 divide-y divide-blk-border rounded-2xl bg-blk-card">
        {children}
      </div>
    </section>
  );
}

function Switch({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between px-4 py-3 text-sm"
    >
      {label}
      <span
        className={`relative h-6 w-10 rounded-full transition-colors ${
          checked ? "bg-blk-accent" : "bg-[#26262c]"
        }`}
      >
        <span
          className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${
            checked ? "left-[18px]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

/** Смена пароля: текущий + новый дважды. */
function PasswordForm({ onDone }: { onDone: () => void }) {
  const api = useDataApi();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [saving, setSaving] = useState(false);
  const error =
    form.next && form.next.length < PASSWORD_MIN
      ? `Минимум ${PASSWORD_MIN} символов`
      : form.confirm && form.confirm !== form.next
        ? "Пароли не совпадают"
        : null;
  const ready = form.current && form.next && form.confirm && !error;

  async function submit() {
    setSaving(true);
    try {
      await api.changePassword(form.current, form.next);
      toast.success("Пароль изменён");
      onDone();
    } catch (e) {
      toast.error("Пароль не изменён", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-2 px-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void submit();
      }}
    >
      {(
        [
          ["current", "Текущий пароль", "current-password"],
          ["next", "Новый пароль", "new-password"],
          ["confirm", "Новый пароль ещё раз", "new-password"],
        ] as const
      ).map(([key, label, auto]) => (
        <input
          key={key}
          type="password"
          autoComplete={auto}
          placeholder={label}
          aria-label={label}
          value={form[key]}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          className={fieldClass}
        />
      ))}
      {error && <p className="text-xs text-[#ff8fae]">{error}</p>}
      <button
        type="submit"
        disabled={!ready || saving}
        className={`${primaryButtonClass} justify-center disabled:opacity-50`}
      >
        {saving && <LoaderCircle className="size-4 animate-spin" />}
        Сменить пароль
      </button>
    </form>
  );
}

const THEMES: { id: ThemeSetting; label: string; icon: LucideIcon }[] = [
  { id: "dark", label: "Тёмная", icon: Moon },
  { id: "light", label: "Светлая", icon: Sun },
  { id: "system", label: "Как в системе", icon: Monitor },
];

/**
 * Настройки приложения. Сохраняются в profiles.settings (одинаковые на всех
 * устройствах); в демо-режиме — в браузере.
 */
export function SettingsScreen() {
  const { profile, settings, update } = useMyProfile();
  const { signOut, pending: signingOut } = useSignOut();
  const [passwordOpen, setPasswordOpen] = useState(false);

  async function save(next: AppSettings) {
    try {
      await update({ settings: next });
    } catch (e) {
      toast.error("Настройка не сохранена", {
        description: (e as Error).message,
      });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Group icon={KeyRound} title="Аккаунт">
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="text-blk-muted">Email</span>
          <span className="truncate">{profile?.email ?? "…"}</span>
        </div>
        <div>
          <button
            type="button"
            aria-expanded={passwordOpen}
            onClick={() => setPasswordOpen((v) => !v)}
            className="w-full px-4 py-3 text-left text-sm"
          >
            Сменить пароль
          </button>
          {passwordOpen && (
            <PasswordForm onDone={() => setPasswordOpen(false)} />
          )}
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={signingOut}
          className="flex w-full items-center justify-between px-4 py-3 text-sm text-[#ff8fae]"
        >
          Выйти
          {signingOut ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4" />
          )}
        </button>
      </Group>

      <Group icon={Palette} title="Внешний вид">
        <div role="radiogroup" aria-label="Тема" className="flex gap-1 p-1">
          {THEMES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.theme === id}
              onClick={() => void save({ ...settings, theme: id })}
              className={`flex flex-1 flex-col items-center gap-1 rounded-xl py-2.5 text-xs ${
                settings.theme === id
                  ? "bg-blk-accent/15 font-medium text-blk-accent"
                  : "text-blk-muted"
              }`}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>
      </Group>

      <Group icon={Bell} title="Уведомления">
        {NOTIFY_KINDS.map((kind) => (
          <Switch
            key={kind}
            label={NOTIFY_LABEL[kind]}
            checked={settings.notify[kind]}
            onChange={(v) =>
              void save({
                ...settings,
                notify: { ...settings.notify, [kind]: v },
              })
            }
          />
        ))}
      </Group>

      <Group icon={Languages} title="Язык">
        <div role="radiogroup" aria-label="Язык">
          <button
            type="button"
            role="radio"
            aria-checked={settings.language === "ru"}
            onClick={() => void save({ ...settings, language: "ru" })}
            className="flex w-full items-center justify-between px-4 py-3 text-sm"
          >
            Русский
            {settings.language === "ru" && (
              <span className="text-xs text-blk-accent">выбран</span>
            )}
          </button>
          <div
            aria-disabled
            className="flex w-full items-center justify-between border-t border-blk-border px-4 py-3 text-sm text-blk-muted"
          >
            Қазақша
            <span className="rounded-full bg-[#26262c] px-2 py-0.5 text-[10px]">
              скоро
            </span>
          </div>
        </div>
      </Group>

      <Group icon={Info} title="О приложении">
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="text-blk-muted">Версия</span>
          <span className="tabular-nums">{APP_VERSION}</span>
        </div>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Blvck.App: вопрос")}`}
          className="flex items-center justify-between px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2">
            <LifeBuoy className="size-4 text-blk-accent" />
            Связаться с поддержкой
          </span>
          <Mail className="size-4 text-blk-muted" />
        </a>
      </Group>
    </div>
  );
}
