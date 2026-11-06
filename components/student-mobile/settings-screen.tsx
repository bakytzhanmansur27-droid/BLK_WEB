"use client";

import { LanguageList } from "@/components/ui/language-switch";
import { tr } from "@/lib/i18n";
import {
  Bell,
  Info,
  KeyRound,
  Languages,
  LoaderCircle,
  LogOut,
  Palette,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { AccentPicker } from "@/components/settings/accent-picker";
import { HelpRows } from "@/components/settings/help-rows";
import { PasswordForm } from "@/components/settings/password-form";
import { useSignOut } from "@/components/ui/use-sign-out";
import { NotifySwitches } from "@/components/notifications-center/notify-switches";
import { TwoFactorRow } from "@/components/auth/two-factor-settings";
import { STUDENT_NOTIFY_KINDS, type NotifyKind } from "@/lib/data";
import { useMyProfile } from "./my-profile";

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

      <Group icon={Palette} title={tr("common.accent_picker.title")}>
        <div className="flex flex-col gap-3 p-4">
          <p className="text-sm text-blk-muted">
            {tr("common.accent_picker.description")}
          </p>
          <AccentPicker />
        </div>
      </Group>

      <Group icon={Info} title={tr("common.student_settings_screen.o_prilozhenii")}>
        <HelpRows
          reportLabel={tr("common.student_settings_screen.podderzhka")}
        />
      </Group>
    </div>
  );
}
