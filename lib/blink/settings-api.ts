/**
 * Настройки Blink учреждения: «Строгий режим Blink» —
 * institution_settings.blink_strict (миграция 20261121120000_blink_strict).
 * Читают все вошедшие своего учреждения, меняет только админ (RLS и право
 * update на колонку). Мимо DataApi: это не снимок базы. Колонки ещё нет —
 * SchemaPendingError («Функция появится после обновления базы данных»).
 * Демо — localStorage (ИИ в демо всё равно нет).
 */
import { DataError } from "@/lib/data/api";
import { toDataError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

const DEMO_KEY = "blk-blink-strict-demo";

async function strictRead(): Promise<boolean> {
  if (!isSupabaseConfigured)
    return typeof window !== "undefined" &&
      window.localStorage.getItem(DEMO_KEY) === "1";
  const { data, error } = await createClient()
    .from("institution_settings")
    .select("blink_strict")
    .maybeSingle();
  if (error) throw toDataError(error);
  return (data as { blink_strict?: unknown } | null)?.blink_strict === true;
}

async function strictSave(on: boolean): Promise<void> {
  if (!isSupabaseConfigured) {
    window.localStorage.setItem(DEMO_KEY, on ? "1" : "0");
    return;
  }
  const client = createClient();
  const { data: institution, error: instError } = await client.rpc(
    "current_institution",
  );
  if (instError) throw toDataError(instError);
  const { data, error } = await client
    .from("institution_settings")
    .update({ blink_strict: on })
    .eq("institution_id", institution as string)
    .select("institution_id");
  if (error) throw toDataError(error);
  if (!data?.length)
    throw new DataError(tr("admin.blink_section.tolko_administrator"));
}

export const blinkSettingsApi = { strict: strictRead, setStrict: strictSave };
