"use client";

import { toast } from "sonner";
import { NOTIFY_LABEL, type NotifyKind } from "@/lib/data";
import { useMyProfile } from "@/components/student-mobile/my-profile";

export function Switch({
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
      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm"
    >
      {label}
      <span
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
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

/**
 * Какие уведомления присылать (profiles.settings.notify — их читает notify()
 * в базе). Внутри MyProfileProvider. Объявления не выключаются.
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

  return (
    <>
      {kinds.map((kind) => (
        <Switch
          key={kind}
          label={NOTIFY_LABEL[kind]}
          checked={settings.notify[kind]}
          onChange={(v) => void toggle(kind, v)}
        />
      ))}
      <p className="px-4 py-3 text-sm text-blk-muted">
        Объявления от администрации и преподавателей приходят всегда.
      </p>
    </>
  );
}
