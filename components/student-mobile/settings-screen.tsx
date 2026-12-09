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
  Wallpaper,
  type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { AccentPicker } from "@/components/settings/accent-picker";
import { CollapsibleSection } from "@/components/settings/collapsible-section";
import { HelpRows } from "@/components/settings/help-rows";
import { PasswordForm } from "@/components/settings/password-form";
import { useSignOut } from "@/components/ui/use-sign-out";
import { NotifySwitches } from "@/components/notifications-center/notify-switches";
import { TwoFactorRow } from "@/components/auth/two-factor-settings";
import { STUDENT_NOTIFY_KINDS, type NotifyKind } from "@/lib/data";
import { useMyProfile } from "./my-profile";

const BackgroundPicker = dynamic(() =>
  import("@/components/settings/background-picker").then(
    (m) => m.BackgroundPicker,
  ),
);

/** Раздел настроек мобилки: сворачиваемая карточка, строки — без полей. */
function Group({
  id,
  icon,
  title,
  defaultOpen = false,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <CollapsibleSection
      id={`mobile.${id}`}
      icon={icon}
      title={title}
      defaultOpen={defaultOpen}
      compact
      bodyClassName="divide-y divide-blk-border"
    >
      {children}
    </CollapsibleSection>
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
  backgrounds = false,
}: {
  notifyKinds?: NotifyKind[];
  email?: string;
  /** Раздел «Фоны» — только у студента */
  backgrounds?: boolean;
} = {}) {
  const { profile } = useMyProfile();
  const { signOut, pending: signingOut } = useSignOut();
  const [passwordOpen, setPasswordOpen] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <Group
        id="account"
        icon={KeyRound}
        title={tr("common.student_settings_screen.akkaunt")}
        defaultOpen
      >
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
          className="flex w-full items-center justify-between px-4 py-3 text-sm text-[#ff8a94]"
        >
          {tr("common.maintenance_screen.vyyti")}
          {signingOut ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4" />
          )}
        </button>
      </Group>

      <Group id="notifications" icon={Bell} title={tr("common.notification_bell.uvedomleniya")}>
        <NotifySwitches kinds={notifyKinds} />
      </Group>

      <Group id="language" icon={Languages} title={tr("common.language.title")}>
        <LanguageList />
      </Group>

      <Group id="accent" icon={Palette} title={tr("common.accent_picker.title")}>
        <div className="flex flex-col gap-3 p-4">
          <p className="text-sm text-blk-muted">
            {tr("common.accent_picker.description")}
          </p>
          <AccentPicker />
        </div>
      </Group>

      {backgrounds && (
        <CollapsibleSection
          id="mobile.backgrounds"
          icon={Wallpaper}
          title={tr("common.backgrounds.title")}
          compact
        >
          <div className="flex flex-col gap-3 p-4">
            <p className="text-sm text-blk-muted">
              {tr("common.backgrounds.description")}
            </p>
            <BackgroundPicker />
          </div>
        </CollapsibleSection>
      )}

      <Group id="about" icon={Info} title={tr("common.student_settings_screen.o_prilozhenii")}>
        <HelpRows
          reportLabel={tr("common.student_settings_screen.podderzhka")}
        />
      </Group>
    </div>
  );
}
