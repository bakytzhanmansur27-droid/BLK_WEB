/**
 * Настройки Blink учреждения: «Строгий режим Blink» —
 * institution_settings.blink_strict (миграция 20261121120000_blink_strict) и
 * «Память Blink» — institution_settings.blink_memory_allowed (миграция
 * 20261126120000_blink_memory). Читают все вошедшие своего учреждения,
 * меняет только админ (RLS и право update на колонку). Мимо DataApi: это не
 * снимок базы. Колонки ещё нет — SchemaPendingError («Функция появится после
 * обновления базы данных»). Демо — localStorage (ИИ в демо всё равно нет).
 */
import { DataError } from "@/lib/data/api";
import { toDataError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

type Flag = "blink_strict" | "blink_memory_allowed";

/** Ключ демо и значение по умолчанию флага. */
const FLAGS: Record<Flag, { demo: string; fallback: boolean }> = {
  blink_strict: { demo: "blk-blink-strict-demo", fallback: false },
  blink_memory_allowed: { demo: "blk-blink-memory-allowed-demo", fallback: true },
};

async function read(flag: Flag): Promise<boolean> {
  const { demo, fallback } = FLAGS[flag];
  if (!isSupabaseConfigured) {
    if (typeof window === "undefined") return fallback;
    const v = window.localStorage.getItem(demo);
    return v === null ? fallback : v === "1";
  }
  const { data, error } = await createClient()
    .from("institution_settings")
    .select(flag)
    .maybeSingle();
  if (error) throw toDataError(error);
  const value = (data as Record<string, unknown> | null)?.[flag];
  return typeof value === "boolean" ? value : fallback;
}

async function save(flag: Flag, on: boolean): Promise<void> {
  if (!isSupabaseConfigured) {
    window.localStorage.setItem(FLAGS[flag].demo, on ? "1" : "0");
    return;
  }
  const client = createClient();
  const { data: institution, error: instError } = await client.rpc(
    "current_institution",
  );
  if (instError) throw toDataError(instError);
  const { data, error } = await client
    .from("institution_settings")
    .update({ [flag]: on })
    .eq("institution_id", institution as string)
    .select("institution_id");
  if (error) throw toDataError(error);
  if (!data?.length)
    throw new DataError(tr("admin.blink_section.tolko_administrator"));
}

export const blinkSettingsApi = {
  strict: () => read("blink_strict"),
  setStrict: (on: boolean) => save("blink_strict", on),
  memoryAllowed: () => read("blink_memory_allowed"),
  setMemoryAllowed: (on: boolean) => save("blink_memory_allowed", on),
};
