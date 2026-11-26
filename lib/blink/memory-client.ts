/**
 * Память Blink в браузере (экран «Память Blink», memory-panel.tsx): список
 * своих фактов, удалить один, очистить всё, переключатель. Мимо DataApi: это
 * не снимок кабинета. RLS: только свои факты; флаг — RPC set_my_blink_memory.
 * До миграции 20261126120000_blink_memory — SchemaPendingError («Функция
 * появится после обновления базы данных»). Демо — localStorage (ИИ в демо
 * нет, факты не появляются сами).
 */
import { toDataError, SchemaPendingError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isMemoryCategory, type MemoryFact } from "./memory";

export type BlinkMemoryState = {
  /** Переключатель пользователя (profiles.blink_memory_enabled) */
  enabled: boolean;
  /** Учреждение разрешило память (institution_settings.blink_memory_allowed) */
  allowed: boolean;
  /** Свежие первыми */
  facts: MemoryFact[];
};

/** Не blk:* — переживает выход (как оплата в демо). */
const DEMO_KEY = "blk-blink-memory-demo";

function demoRead(): BlinkMemoryState {
  try {
    const raw = JSON.parse(localStorage.getItem(DEMO_KEY) ?? "null") as
      | Partial<BlinkMemoryState>
      | null;
    return {
      enabled: raw?.enabled !== false,
      allowed: true,
      facts: Array.isArray(raw?.facts) ? raw.facts : [],
    };
  } catch {
    return { enabled: true, allowed: true, facts: [] };
  }
}

function demoWrite(state: BlinkMemoryState) {
  localStorage.setItem(
    DEMO_KEY,
    JSON.stringify({ enabled: state.enabled, facts: state.facts }),
  );
}

/** Нет RPC (PGRST202 / 42883) — как нет таблицы. */
function memoryError(e: unknown) {
  const code = (e as { code?: string } | null)?.code;
  if (code === "PGRST202" || code === "42883") return new SchemaPendingError();
  return toDataError(e);
}

async function load(): Promise<BlinkMemoryState> {
  if (!isSupabaseConfigured) return demoRead();
  const client = createClient();
  const { data: auth } = await client.auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return { enabled: false, allowed: false, facts: [] };
  const [profile, settings, facts] = await Promise.all([
    client
      .from("profiles")
      .select("blink_memory_enabled")
      .eq("id", uid)
      .maybeSingle(),
    client.from("institution_settings").select("blink_memory_allowed").maybeSingle(),
    client
      .from("blink_memory")
      .select("id, fact, category, updated_at")
      .order("updated_at", { ascending: false })
      .limit(100),
  ]);
  const failed = profile.error ?? settings.error ?? facts.error;
  if (failed) throw memoryError(failed);
  return {
    enabled:
      (profile.data as { blink_memory_enabled?: unknown } | null)
        ?.blink_memory_enabled !== false,
    allowed:
      (settings.data as { blink_memory_allowed?: unknown } | null)
        ?.blink_memory_allowed !== false,
    facts: (
      (facts.data ?? []) as {
        id: string;
        fact: string;
        category: string;
        updated_at: string;
      }[]
    ).map((f) => ({
      id: f.id,
      fact: f.fact,
      category: isMemoryCategory(f.category) ? f.category : "other",
      updatedAt: f.updated_at,
    })),
  };
}

async function remove(id: string): Promise<void> {
  if (!isSupabaseConfigured) {
    const state = demoRead();
    demoWrite({ ...state, facts: state.facts.filter((f) => f.id !== id) });
    return;
  }
  const { error } = await createClient()
    .from("blink_memory")
    .delete()
    .eq("id", id);
  if (error) throw memoryError(error);
}

async function clear(): Promise<void> {
  if (!isSupabaseConfigured) {
    demoWrite({ ...demoRead(), facts: [] });
    return;
  }
  const client = createClient();
  const { data: auth } = await client.auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) return;
  const { error } = await client
    .from("blink_memory")
    .delete()
    .eq("profile_id", uid);
  if (error) throw memoryError(error);
}

async function setEnabled(on: boolean): Promise<void> {
  if (!isSupabaseConfigured) {
    demoWrite({ ...demoRead(), enabled: on });
    return;
  }
  const { error } = await createClient().rpc("set_my_blink_memory", {
    p_enabled: on,
  });
  if (error) throw memoryError(error);
}

export const blinkMemoryApi = { load, remove, clear, setEnabled };

// ─── «Blink запомнил»: открытый экран памяти перечитывает список ──────────

const listeners = new Set<() => void>();

export function onMemoryChanged(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function memoryChanged() {
  listeners.forEach((fn) => fn());
}
