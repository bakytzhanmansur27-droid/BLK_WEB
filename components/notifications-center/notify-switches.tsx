"use client";

import { LoaderCircle, Share } from "lucide-react";
import { toast } from "sonner";
import { NOTIFY_LABEL, type NotifyKind } from "@/lib/data";
import { useMyProfile } from "@/components/student-mobile/my-profile";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { PUSH_HINT, usePushDevice } from "./use-push";
import { tr } from "@/lib/i18n";

export function Switch({
  checked,
  label,
  onChange,
  muted = false,
  busy = false,
}: {
  checked: boolean;
  label: string;
  onChange: (v: boolean) => void;
  /** Выглядит недоступным, но нажимается (объясняет, почему) */
  muted?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      onClick={() => onChange(!checked)}
      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm ${muted ? "text-blk-muted" : ""}`}
    >
      <span className="flex items-center gap-2">
        {label}
        {busy && (
          <LoaderCircle className="size-4 animate-spin text-blk-muted" />
        )}
      </span>
      <span
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
          checked ? "bg-blk-accent" : "bg-(--blk-track)"
        } ${muted ? "opacity-50" : ""}`}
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

/**
 * «Push на этом устройстве»: вкл — подписка браузера, выкл — отписка.
 * Разрешение браузер спрашивает только по нажатию. Если push здесь
 * невозможен (демо, iOS без установки, старый iOS, браузер) — переключатель
 * приглушён, нажатие и подпись объясняют почему.
 */
export function PushSwitch() {
  const { state, busy, toggle } = usePushDevice();
  if (state === "loading") return null;
  const usable = state === "on" || state === "off";
  return (
    <>
      <Switch
        label={tr("common.notify_switches.push_na_etom_ustroystve")}
        checked={state === "on"}
        muted={!usable}
        busy={busy}
        onChange={() => void toggle()}
      />
      <p
        className={`px-4 pb-3 text-sm ${state === "denied" ? "text-amber-300" : "text-blk-muted"}`}
      >
        {state === "ios-install" ? (
          <>
            {tr("common.notify_switches.na_iphone_push_prihodit_tolko")}{" "}
            <Share className="inline size-4 align-text-bottom" />{" "}{tr("common.notify_switches.podelitsya_na_ekran_domoy_zatem")}{" "}<BlkLockup size={16} className="gap-1 align-text-bottom"><BlkLogo className="text-sm" /></BlkLockup>{" "}{tr("common.notify_switches.s_ekrana")}
          </>
        ) : (
          PUSH_HINT[state]
        )}
      </p>
    </>
  );
}

/**
 * Какие уведомления присылать (profiles.settings.notify — их читает notify()
 * в базе) и push этого устройства. Внутри MyProfileProvider. Объявления не
 * выключаются; в push из них — только «Важное» и «Срочное».
 */
export function NotifySwitches({ kinds }: { kinds: NotifyKind[] }) {
  const { settings, update } = useMyProfile();

  async function toggle(kind: NotifyKind, value: boolean) {
    try {
      await update({
        settings: {
          ...settings,
          notify: { ...settings.notify, [kind]: value },
        },
      });
    } catch (e) {
      toast.error(tr("common.notify_switches.nastroyka_ne_sohranena"), {
        description: (e as Error).message,
      });
    }
  }

  async function setHideContent(value: boolean) {
    try {
      await update({ settings: { ...settings, pushHideContent: value } });
    } catch (e) {
      toast.error(tr("common.notify_switches.nastroyka_ne_sohranena"), {
        description: (e as Error).message,
      });
    }
  }

  return (
    <>
      <PushSwitch />
      <Switch
        label={tr("common.notify_switches.skryvat_soderzhimoe_na_ekrane_blokirovki")}
        checked={settings.pushHideContent}
        onChange={(v) => void setHideContent(v)}
      />
      <p className="px-4 pb-3 text-sm text-blk-muted">
        {tr("common.notify_switches.push_ob_ocenkah_bez_ballov")}
      </p>
      {kinds.map((kind) => (
        <Switch
          key={kind}
          label={NOTIFY_LABEL[kind]}
          checked={settings.notify[kind]}
          onChange={(v) => void toggle(kind, v)}
        />
      ))}
      <p className="px-4 py-3 text-sm text-blk-muted">
        {tr("common.notify_switches.obyavleniya_ot_administracii_i_prepodava")}
      </p>
    </>
  );
}
