"use client";

import {
  Bell,
  Brain,
  Languages,
  LifeBuoy,
  Palette,
  ShieldCheck,
  UserRound,
  Wallpaper,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { TwoFactorRow } from "@/components/auth/two-factor-settings";
import { NotifySwitches } from "@/components/notifications-center/notify-switches";
import { MyProfileProvider } from "@/components/student-mobile/my-profile";
import { LanguageList } from "@/components/ui/language-switch";
import type { NotifyKind } from "@/lib/data";
import { tr } from "@/lib/i18n";
import { AccentPicker } from "./accent-picker";
import { HelpRows } from "./help-rows";
import { PasswordForm } from "./password-form";
import { SettingsCard } from "./settings-card";
import { BLINK_MEMORY_ANCHOR, BLINK_MEMORY_SECTION } from "./sections";

const BackgroundPicker = dynamic(() =>
  import("./background-picker").then((m) => m.BackgroundPicker),
);

const BlinkMemoryPanel = dynamic(() =>
  import("@/components/blink/memory-panel").then((m) => m.BlinkMemoryPanel),
);

/**
 * Вкладка «Настройки» веб-кабинета: профиль роли (profile) и общие разделы —
 * те же компоненты, что в настройках мобилки.
 */
export function CabinetSettings({
  notifyKinds,
  profile,
  backgrounds = false,
}: {
  notifyKinds: NotifyKind[];
  profile: ReactNode;
  /** Раздел «Фоны» — только у студента */
  backgrounds?: boolean;
}) {
  const [passwordOpen, setPasswordOpen] = useState(false);

  return (
    <MyProfileProvider>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <SettingsCard
            id="cabinet.profile"
            icon={UserRound}
            title={tr("common.cabinet_settings.profil")}
            defaultOpen
          >
            {profile}
          </SettingsCard>
          <SettingsCard
            id="cabinet.security"
            icon={ShieldCheck}
            title={tr("common.cabinet_settings.bezopasnost")}
            flush
          >
            <div className="divide-y divide-blk-border">
              <TwoFactorRow />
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
            </div>
          </SettingsCard>
          <SettingsCard
            id="cabinet.language"
            icon={Languages}
            title={tr("common.language.title")}
            flush
          >
            <LanguageList />
          </SettingsCard>
          <SettingsCard
            id="cabinet.accent"
            icon={Palette}
            title={tr("common.accent_picker.title")}
            description={tr("common.accent_picker.description")}
          >
            <AccentPicker />
          </SettingsCard>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <SettingsCard
            id="cabinet.notifications"
            icon={Bell}
            title={tr("common.notification_bell.uvedomleniya")}
            description={tr("common.notification_bell.chto_prisylat")}
            flush
          >
            <div className="divide-y divide-blk-border">
              <NotifySwitches kinds={notifyKinds} />
            </div>
          </SettingsCard>
          <div id={BLINK_MEMORY_ANCHOR} className="scroll-mt-24">
            <SettingsCard
              id={BLINK_MEMORY_SECTION}
              icon={Brain}
              title={tr("common.blink_memory.title")}
            >
              <BlinkMemoryPanel nested />
            </SettingsCard>
          </div>
          <SettingsCard
            id="cabinet.help"
            icon={LifeBuoy}
            title={tr("common.cabinet_settings.pomosch")}
            flush
          >
            <div className="divide-y divide-blk-border">
              <HelpRows />
            </div>
          </SettingsCard>
        </div>
        {/* Во всю ширину под двумя колонками: сетка фонов и предпросмотр */}
        {backgrounds && (
          <div className="min-w-0 lg:col-span-2">
            <SettingsCard
              id="cabinet.backgrounds"
              icon={Wallpaper}
              title={tr("common.backgrounds.title")}
              description={tr("common.backgrounds.description")}
            >
              <BackgroundPicker />
            </SettingsCard>
          </div>
        )}
      </div>
    </MyProfileProvider>
  );
}
