"use client";

import { LoaderCircle, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { SchemaPendingError } from "@/lib/data/supabase";
import { blinkSettingsApi } from "@/lib/blink/settings-api";
import { tr } from "@/lib/i18n";

/**
 * «Учреждение» → Blink: «Строгий режим Blink» (по умолчанию выключен).
 * Выключен — Blink помогает по полной: объясняет, решает задачи и примеры с
 * объяснением, проверяет решения и код. Включён — без готовых полных
 * решений домашних заданий, только объяснение и шаги. Ответы на идущий тест
 * закрыты в любом режиме. Только админ; изменение — в журнал действий.
 */
export function BlinkSection() {
  const [strict, setStrict] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    blinkSettingsApi
      .strict()
      .then((v) => alive && setStrict(v))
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
  }, []);

  async function toggle() {
    if (strict === null) return;
    const next = !strict;
    setPending(true);
    try {
      await blinkSettingsApi.setStrict(next);
      setStrict(next);
      toast.success(
        next
          ? tr("admin.blink_section.strogiy_vklyuchen")
          : tr("admin.blink_section.strogiy_vyklyuchen"),
      );
    } catch (e) {
      toastDataError(e, tr("admin.blink_section.ne_sohraneno"));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card p-6">
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <Sparkles className="size-5 text-blk-accent" />
        Blink
      </h2>
      <p className="mt-1 text-sm text-blk-muted">
        {tr("admin.blink_section.opisanie")}
      </p>

      {message ? (
        <p className="mt-5 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-6 text-center text-sm text-blk-muted">
          {message}
        </p>
      ) : strict === null ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-blk-muted">
          <LoaderCircle className="size-4 animate-spin" />
          {tr("admin.blink_section.zagruzhaem")}
        </p>
      ) : (
        <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-3.5">
          <div className="min-w-0">
            <p id="blink-strict-label" className="text-sm font-medium">
              {tr("admin.blink_section.strogiy_rezhim")}
            </p>
            <p className="mt-1 text-sm text-blk-muted">
              {strict
                ? tr("admin.blink_section.strogiy_on_text")
                : tr("admin.blink_section.strogiy_off_text")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={strict}
            aria-labelledby="blink-strict-label"
            disabled={pending}
            onClick={() => void toggle()}
            className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
              strict
                ? "border-blk-accent/60 bg-blk-accent"
                : "border-blk-border bg-(--blk-surface-2)"
            }`}
          >
            <span
              className={`inline-block size-4.5 rounded-full bg-white shadow transition-transform ${
                strict ? "translate-x-5.5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
      )}
      <p className="mt-3 text-sm text-blk-muted">
        {tr("admin.blink_section.test_vsegda")}
      </p>
    </section>
  );
}
