"use client";

import { LoaderCircle, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { SchemaPendingError } from "@/lib/data/supabase";
import { blinkSettingsApi } from "@/lib/blink/settings-api";
import { tr } from "@/lib/i18n";

/**
 * «Учреждение» → Blink: «Строгий режим Blink» (по умолчанию выключен) и
 * «Память Blink» (по умолчанию включена). Строгий режим выключен — Blink
 * помогает по полной: объясняет, решает задачи и примеры с объяснением,
 * проверяет решения и код; включён — без готовых полных решений домашних
 * заданий. Память: Blink помнит между чатами то, что студент или
 * преподаватель сам рассказал об учёбе; выключена — ничего не читает и не
 * пишет. Ответы на идущий тест закрыты в любом режиме. Только админ;
 * изменения — в журнал действий.
 */
export function BlinkSection() {
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card p-6">
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <Sparkles className="size-5 text-blk-accent" />
        Blink
      </h2>
      <p className="mt-1 text-sm text-blk-muted">
        {tr("admin.blink_section.opisanie")}
      </p>

      <FlagRow
        id="blink-strict"
        read={blinkSettingsApi.strict}
        save={blinkSettingsApi.setStrict}
        label={() => tr("admin.blink_section.strogiy_rezhim")}
        text={(on) =>
          on
            ? tr("admin.blink_section.strogiy_on_text")
            : tr("admin.blink_section.strogiy_off_text")
        }
        saved={(on) =>
          on
            ? tr("admin.blink_section.strogiy_vklyuchen")
            : tr("admin.blink_section.strogiy_vyklyuchen")
        }
      />
      <FlagRow
        id="blink-memory"
        read={blinkSettingsApi.memoryAllowed}
        save={blinkSettingsApi.setMemoryAllowed}
        label={() => tr("admin.blink_section.pamyat")}
        text={(on) =>
          on
            ? tr("admin.blink_section.pamyat_on_text")
            : tr("admin.blink_section.pamyat_off_text")
        }
        saved={(on) =>
          on
            ? tr("admin.blink_section.pamyat_vklyuchena")
            : tr("admin.blink_section.pamyat_vyklyuchena")
        }
      />
      <p className="mt-3 text-sm text-blk-muted">
        {tr("admin.blink_section.test_vsegda")}
      </p>
    </section>
  );
}

/** Переключатель настройки учреждения: своя загрузка и своя ошибка. */
function FlagRow({
  id,
  read,
  save,
  label,
  text,
  saved,
}: {
  id: string;
  read: () => Promise<boolean>;
  save: (on: boolean) => Promise<void>;
  label: () => string;
  text: (on: boolean) => string;
  saved: (on: boolean) => string;
}) {
  const [value, setValue] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    read()
      .then((v) => alive && setValue(v))
      .catch(
        (e) =>
          alive &&
          setMessage(
            e instanceof SchemaPendingError
              ? e.message
              : tr("admin.blink_section.ne_udalos_zagruzit"),
          ),
      );
    return () => {
      alive = false;
    };
  }, [read]);

  async function toggle() {
    if (value === null) return;
    const next = !value;
    setPending(true);
    try {
      await save(next);
      setValue(next);
      toast.success(saved(next));
    } catch (e) {
      toastDataError(e, tr("admin.blink_section.ne_sohraneno"));
    } finally {
      setPending(false);
    }
  }

  if (message)
    return (
      <div className="mt-5 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-3.5">
        <p className="text-sm font-medium">{label()}</p>
        <p className="mt-1 text-sm text-blk-muted">{message}</p>
      </div>
    );
  if (value === null)
    return (
      <p className="mt-5 flex items-center gap-2 text-sm text-blk-muted">
        <LoaderCircle className="size-4 animate-spin" />
        {tr("admin.blink_section.zagruzhaem")}
      </p>
    );
  return (
    <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-3.5">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-sm font-medium">
          {label()}
        </p>
        <p className="mt-1 text-sm text-blk-muted">{text(value)}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-labelledby={`${id}-label`}
        disabled={pending}
        onClick={() => void toggle()}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
          value
            ? "border-blk-accent/60 bg-blk-accent"
            : "border-blk-border bg-(--blk-surface-2)"
        }`}
      >
        <span
          className={`inline-block size-4.5 rounded-full bg-white shadow transition-transform ${
            value ? "translate-x-5.5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}
