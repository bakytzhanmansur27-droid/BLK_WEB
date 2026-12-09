"use client";

import { Library, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { BANK_DEFAULTS, type BankSettings } from "@/lib/exams/bank-import";
import { bankSettingsApi, bankSettingsErrors } from "@/lib/exams/bank-settings";
import { tr } from "@/lib/i18n";

const FIELDS: { key: keyof BankSettings; label: () => string; hint: () => string; unit?: () => string }[] = [
  {
    key: "maxQuestions",
    label: () => tr("common.exam_bank.settings_max_questions"),
    hint: () => tr("common.exam_bank.settings_max_questions_hint"),
  },
  {
    key: "maxFileMb",
    label: () => tr("common.exam_bank.settings_max_file"),
    hint: () => tr("common.exam_bank.settings_max_file_hint"),
    unit: () => tr("common.exam_bank.settings_mb"),
  },
  {
    key: "aiDailyLimit",
    label: () => tr("common.exam_bank.settings_ai_daily"),
    hint: () => tr("common.exam_bank.settings_ai_daily_hint"),
  },
];

/**
 * «Учреждение» → «Банк вопросов» (только админ): вопросов в банке экзамена,
 * размер файла импорта, дневной лимит ИИ-обработки учреждения. Значения —
 * institution_settings (миграция 20261130130000_exam_bank_limits); колонок
 * ещё нет — по умолчанию, сохранение — «Функция появится…».
 */
export function ExamBankSection() {
  const [saved, setSaved] = useState<BankSettings | null>(null);
  const [draft, setDraft] = useState<Record<keyof BankSettings, string> | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    bankSettingsApi
      .get()
      .then((s) => {
        if (!alive) return;
        setSaved(s);
        setDraft(toDraft(s));
      })
      .catch(() => alive && setLoadError(tr("admin.blink_section.ne_udalos_zagruzit")));
    return () => {
      alive = false;
    };
  }, []);

  const value: BankSettings | null = draft
    ? {
        maxQuestions: Number(draft.maxQuestions),
        maxFileMb: Number(draft.maxFileMb),
        aiDailyLimit: Number(draft.aiDailyLimit),
      }
    : null;
  const errors = value ? bankSettingsErrors(value) : {};
  const dirty =
    !!value && !!saved && (Object.keys(saved) as (keyof BankSettings)[]).some((k) => saved[k] !== value[k]);

  async function save() {
    if (!value || Object.keys(errors).length) return;
    setSaving(true);
    try {
      await bankSettingsApi.save(value);
      setSaved(value);
      toast.success(tr("common.exam_bank.settings_saved"));
    } catch (e) {
      toastDataError(e, tr("admin.blink_section.ne_sohraneno"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card p-6" data-exam-bank-settings>
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <Library className="size-5 text-blk-accent" />
        {tr("common.exam_bank.settings_title")}
      </h2>
      <p className="mt-1 text-sm text-blk-muted">{tr("common.exam_bank.settings_intro")}</p>

      {loadError ? (
        <p className="mt-5 text-sm text-blk-muted">{loadError}</p>
      ) : !draft ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-blk-muted">
          <LoaderCircle className="size-4 animate-spin" />
          {tr("admin.blink_section.zagruzhaem")}
        </p>
      ) : (
        <form
          className="mt-5 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {FIELDS.map((f) => (
            <label key={f.key} className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{f.label()}</span>
              <span className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={draft[f.key]}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  aria-invalid={!!errors[f.key]}
                  aria-describedby={`bank-setting-${f.key}`}
                  className={`${fieldClass} max-w-48 tabular-nums`}
                />
                {f.unit && <span className="text-sm text-blk-muted">{f.unit()}</span>}
              </span>
              <span id={`bank-setting-${f.key}`} className="text-sm text-blk-muted">
                {errors[f.key] ? <span className="text-[#ff8a94]">{errors[f.key]}</span> : f.hint()}
              </span>
            </label>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={!dirty || saving || Object.keys(errors).length > 0}
              className={`${primaryButtonClass} disabled:opacity-50`}
            >
              {saving && <LoaderCircle className="size-4 animate-spin" />}
              {tr("common.exam_bank.settings_save")}
            </button>
            <button
              type="button"
              onClick={() => setDraft(toDraft(BANK_DEFAULTS))}
              className="min-h-10 rounded-xl px-3 text-sm text-blk-muted hover:text-blk-text"
            >
              {tr("common.exam_bank.settings_defaults")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

const toDraft = (s: BankSettings): Record<keyof BankSettings, string> => ({
  maxQuestions: String(s.maxQuestions),
  maxFileMb: String(s.maxFileMb),
  aiDailyLimit: String(s.aiDailyLimit),
});
