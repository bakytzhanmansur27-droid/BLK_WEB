"use client";

import { LanguageList } from "@/components/ui/language-switch";
import { tr } from "@/lib/i18n";
import {
  Bell,
  Info,
  KeyRound,
  Languages,
  LifeBuoy,
  LoaderCircle,
  LogOut,
  Mail,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { useSignOut } from "@/components/ui/use-sign-out";
import { NotifySwitches } from "@/components/notifications-center/notify-switches";
import { ReportProblemButton } from "@/components/support/report-problem";
import { TwoFactorRow } from "@/components/auth/two-factor-settings";
import {
  APP_VERSION,
  STUDENT_NOTIFY_KINDS,
  SUPPORT_EMAIL,
  type NotifyKind,
} from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { useMyProfile } from "./my-profile";
import { valueLabel } from "@/lib/i18n/values";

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
      <h3 className="flex items-center gap-1.5 px-1 text-sm font-medium text-blk-muted">
        <Icon className="size-3.5" />
        {title}
      </h3>
      <div className="mt-2 divide-y divide-blk-border rounded-2xl bg-blk-card">
        {children}
      </div>
    </section>
  );
}

/** Смена пароля: текущий + новый дважды. */
function PasswordForm({ onDone }: { onDone: () => void }) {
  const api = useDataApi();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [saving, setSaving] = useState(false);
  const error =
    form.next && form.next.length < PASSWORD_MIN
      ? tr("common.student_settings_screen.minimum_simvolov", { PASSWORD_MIN })
      : form.confirm && form.confirm !== form.next
        ? tr("common.student_settings_screen.paroli_ne_sovpadayut")
        : null;
  const ready = form.current && form.next && form.confirm && !error;

  async function submit() {
    setSaving(true);
    try {
      await api.changePassword(form.current, form.next);
      toast.success(tr("common.student_settings_screen.parol_izmenen"));
      onDone();
    } catch (e) {
      toast.error(tr("common.student_settings_screen.parol_ne_izmenen"), { description: (e as Error).message });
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
          ["current", valueLabel("Текущий пароль"), "current-password"],
          ["next", valueLabel("Новый пароль"), "new-password"],
          ["confirm", valueLabel("Новый пароль ещё раз"), "new-password"],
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
      {error && (
        <p data-selectable className="text-sm text-[#ff8fae]">
          {valueLabel(error)}
        </p>
      )}
      <button
        type="submit"
        disabled={!ready || saving}
        className={`${primaryButtonClass} justify-center disabled:opacity-50`}
      >
        {saving && <LoaderCircle className="size-4 animate-spin" />}
        {tr("common.student_settings_screen.smenit_parol")}
      </button>
    </form>
  );
}

/**
 * Настройки приложения. Сохраняются в profiles.settings (одинаковые на всех
 * устройствах); в демо-режиме — в браузере.
 */
/**
 * Настройки мобилки. Преподавателю (/m/teacher) — его типы уведомлений
 * (notifyKinds) и email из его записи (в демо профиль общий).
 */
export function SettingsScreen({
  notifyKinds = STUDENT_NOTIFY_KINDS,
  email,
}: {
  notifyKinds?: NotifyKind[];
  email?: string;
} = {}) {
  const { profile } = useMyProfile();
  const { signOut, pending: signingOut } = useSignOut();
  const [passwordOpen, setPasswordOpen] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <Group icon={KeyRound} title={tr("common.student_settings_screen.akkaunt")}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="text-blk-muted">Email</span>
          <span data-selectable className="truncate">
            {email ?? profile?.email ?? "…"}
          </span>
        </div>
        <div>
          <button
            type="button"
            aria-expanded={passwordOpen}
            onClick={() => setPasswordOpen((v) => !v)}
            className="w-full px-4 py-3 text-left text-sm"
          >
            {tr("common.student_settings_screen.smenit_parol")}
          </button>
          {passwordOpen && (
            <PasswordForm onDone={() => setPasswordOpen(false)} />
          )}
        </div>
        <TwoFactorRow />
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={signingOut}
          className="flex w-full items-center justify-between px-4 py-3 text-sm text-[#ff8fae]"
        >
          {tr("common.maintenance_screen.vyyti")}
          {signingOut ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4" />
          )}
        </button>
      </Group>

      <Group icon={Bell} title={tr("common.notification_bell.uvedomleniya")}>
        <NotifySwitches kinds={notifyKinds} />
      </Group>

      <Group icon={Languages} title={tr("common.language.title")}>
        <LanguageList />
      </Group>

      <Group icon={Info} title={tr("common.student_settings_screen.o_prilozhenii")}>
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="text-blk-muted">{tr("common.student_settings_screen.versiya")}</span>
          <span className="tabular-nums">{APP_VERSION}</span>
        </div>
        <ReportProblemButton className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm" />
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(tr("common.student_settings_screen.blvck_app_vopros"))}`}
          className="flex items-center justify-between px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2">
            <LifeBuoy className="size-4 text-blk-accent" />
            {tr("common.student_settings_screen.svyazatsya_s_podderzhkoy")}
          </span>
          <Mail className="size-4 text-blk-muted" />
        </a>
      </Group>
    </div>
  );
}
