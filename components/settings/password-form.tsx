"use client";

import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { useDataApi } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const PASSWORD_MIN = 8;

/** Смена пароля: текущий + новый дважды. */
export function PasswordForm({ onDone }: { onDone: () => void }) {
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
      toast.error(tr("common.student_settings_screen.parol_ne_izmenen"), {
        description: (e as Error).message,
      });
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
