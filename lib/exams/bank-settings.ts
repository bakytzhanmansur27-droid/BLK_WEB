/**
 * Настройки банка вопросов учреждения (миграция
 * 20261130130000_exam_bank_limits): exam_bank_max_questions,
 * exam_bank_max_file_mb, ai_daily_question_limit. Читают все своего
 * учреждения, меняет только админ (RLS и право update на колонки). Колонок
 * ещё нет — значения по умолчанию (BANK_DEFAULTS), запись — «Функция
 * появится…». Остаток дневного лимита ИИ — RPC exam_bank_ai_left
 * (преподаватель и админ). Демо — localStorage.
 */
import { DataError } from "@/lib/data/api";
import { SchemaPendingError, toDataError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";
import { BANK_DEFAULTS, type BankSettings } from "./bank-import";

const DEMO_KEY = "blk-exam-bank-settings-demo";

/** Пределы полей — как check institution_settings_* в базе. */
export const BANK_SETTINGS_RANGE: Record<keyof BankSettings, [number, number]> = {
  maxQuestions: [100, 100_000],
  maxFileMb: [1, 200],
  aiDailyLimit: [0, 100_000],
};

const COLUMNS = {
  maxQuestions: "exam_bank_max_questions",
  maxFileMb: "exam_bank_max_file_mb",
  aiDailyLimit: "ai_daily_question_limit",
} as const;

/** Ошибки полей формы; пусто — можно сохранять. */
export function bankSettingsErrors(s: BankSettings): Partial<Record<keyof BankSettings, string>> {
  const out: Partial<Record<keyof BankSettings, string>> = {};
  for (const key of Object.keys(BANK_SETTINGS_RANGE) as (keyof BankSettings)[]) {
    const [min, max] = BANK_SETTINGS_RANGE[key];
    const v = s[key];
    if (!Number.isInteger(v) || v < min || v > max)
      out[key] = tr("common.exam_bank.settings_range", { min, max });
  }
  return out;
}

const isPending = (e: unknown) => {
  const code = (e as { code?: string } | null)?.code ?? "";
  return ["PGRST204", "42703", "PGRST202", "42883"].includes(code);
};

function readDemo(): BankSettings {
  try {
    const raw = window.localStorage.getItem(DEMO_KEY);
    if (raw) return { ...BANK_DEFAULTS, ...(JSON.parse(raw) as Partial<BankSettings>) };
  } catch {
    // нет хранилища
  }
  return BANK_DEFAULTS;
}

export const bankSettingsApi = {
  /** Настройки своего учреждения; колонок нет — по умолчанию. */
  async get(): Promise<BankSettings> {
    if (!isSupabaseConfigured) return typeof window === "undefined" ? BANK_DEFAULTS : readDemo();
    const { data, error } = await createClient()
      .from("institution_settings")
      .select(Object.values(COLUMNS).join(", "))
      .maybeSingle();
    if (error) {
      if (isPending(error)) return BANK_DEFAULTS;
      throw toDataError(error);
    }
    const row = (data ?? {}) as unknown as Record<string, unknown>;
    const num = (k: keyof BankSettings) =>
      typeof row[COLUMNS[k]] === "number" ? (row[COLUMNS[k]] as number) : BANK_DEFAULTS[k];
    return { maxQuestions: num("maxQuestions"), maxFileMb: num("maxFileMb"), aiDailyLimit: num("aiDailyLimit") };
  },

  /** Только админ своего учреждения. */
  async save(s: BankSettings): Promise<void> {
    if (!isSupabaseConfigured) {
      window.localStorage.setItem(DEMO_KEY, JSON.stringify(s));
      return;
    }
    const client = createClient();
    const { data: institution, error: instError } = await client.rpc("current_institution");
    if (instError) throw toDataError(instError);
    const { data, error } = await client
      .from("institution_settings")
      .update({
        [COLUMNS.maxQuestions]: s.maxQuestions,
        [COLUMNS.maxFileMb]: s.maxFileMb,
        [COLUMNS.aiDailyLimit]: s.aiDailyLimit,
      })
      .eq("institution_id", institution as string)
      .select("institution_id");
    if (error) throw isPending(error) ? new SchemaPendingError() : toDataError(error);
    if (!data?.length) throw new DataError(tr("admin.blink_section.tolko_administrator"));
  },

  /**
   * Остаток дневного лимита ИИ учреждения; null — неизвестен (демо, нет
   * миграции, нет связи) — тогда счётчик не показываем, решает сервер.
   */
  async aiLeft(): Promise<{ limit: number; used: number; remaining: number } | null> {
    if (!isSupabaseConfigured) return null;
    const { data, error } = await createClient().rpc("exam_bank_ai_left");
    if (error || !data) return null;
    const d = data as { limit?: number; used?: number; remaining?: number };
    if (typeof d.remaining !== "number") return null;
    return { limit: d.limit ?? 0, used: d.used ?? 0, remaining: d.remaining };
  },
};
