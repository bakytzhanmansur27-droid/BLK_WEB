"use client";

import { LoaderCircle, Share } from "lucide-react";
import { toast } from "sonner";
import { NOTIFY_LABEL, type NotifyKind } from "@/lib/data";
import { useMyProfile } from "@/components/student-mobile/my-profile";
import { BlkLogo } from "@/components/ui/blk-logo";
import { PUSH_HINT, usePushDevice } from "./use-push";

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
          checked ? "bg-blk-accent" : "bg-[#26262c]"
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
        label="Push на этом устройстве"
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
            На iPhone push приходит только приложению с экрана «Домой»:{" "}
            <Share className="inline size-4 align-text-bottom" /> Поделиться →
            На экран «Домой», затем откройте <BlkLogo className="text-sm" /> с
            экрана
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
      toast.error("Настройка не сохранена", {
        description: (e as Error).message,
      });
    }
  }

  async function setHideContent(value: boolean) {
    try {
      await update({ settings: { ...settings, pushHideContent: value } });
    } catch (e) {
      toast.error("Настройка не сохранена", {
        description: (e as Error).message,
      });
    }
  }

  return (
    <>
      <PushSwitch />
      <Switch
        label="Скрывать содержимое на экране блокировки"
        checked={settings.pushHideContent}
        onChange={(v) => void setHideContent(v)}
      />
      <p className="px-4 pb-3 text-sm text-blk-muted">
        Push об оценках — без баллов: «Новая оценка по …»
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
        Объявления от администрации и преподавателей приходят всегда (push —
        только «Важное» и «Срочное»).
      </p>
    </>
  );
}
