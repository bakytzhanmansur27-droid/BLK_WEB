import "server-only";

import type { AdminClient } from "@/lib/supabase/admin";
import { alertStep, type AlertAction } from "./rules";

/**
 * Состояние алертов и счётчики (миграция 20261202120000_telegram_duty) —
 * секретным ключом. Запись — сравнение-и-запись по version: два инстанса,
 * одновременно увидевшие алерт, пошлют его один раз.
 */

export type StateRow = {
  key: string;
  last_alert_at: string | null;
  last_value: number | null;
  alerting: boolean;
  counters: Record<string, unknown>;
  version: number;
};

export async function readState(admin: AdminClient, key: string): Promise<StateRow> {
  const { data, error } = await admin
    .from("telegram_alert_state")
    .select("key, last_alert_at, last_value, alerting, counters, version")
    .eq("key", key)
    .maybeSingle();
  if (error) throw error;
  if (data) return data as StateRow;
  const { error: insertError } = await admin
    .from("telegram_alert_state")
    .upsert({ key }, { onConflict: "key", ignoreDuplicates: true });
  if (insertError) throw insertError;
  return { key, last_alert_at: null, last_value: null, alerting: false, counters: {}, version: 0 };
}

/** Записать, если никто не успел раньше; false — проиграли гонку. */
export async function writeState(
  admin: AdminClient,
  row: StateRow,
  patch: Partial<Omit<StateRow, "key" | "version">>,
): Promise<boolean> {
  const { data, error } = await admin
    .from("telegram_alert_state")
    .update({ ...patch, version: row.version + 1, updated_at: new Date().toISOString() })
    .eq("key", row.key)
    .eq("version", row.version)
    .select("key");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * Шаг алерта по ключу: alert / recovered — только тому инстансу, который
 * записал состояние; остальным — none.
 */
export async function alertTransition(
  admin: AdminClient,
  key: string,
  firing: boolean,
  cooldownMs: number,
  value: number,
  now = new Date(),
): Promise<AlertAction> {
  const row = await readState(admin, key);
  const { action, next } = alertStep(
    {
      alerting: row.alerting,
      lastAlertAt: row.last_alert_at ? Date.parse(row.last_alert_at) : null,
    },
    firing,
    now.getTime(),
    cooldownMs,
  );
  if (action === "none") return "none";
  const won = await writeState(admin, row, {
    alerting: next.alerting,
    last_alert_at: next.lastAlertAt === null ? null : new Date(next.lastAlertAt).toISOString(),
    last_value: value,
  });
  return won ? action : "none";
}

export type CounterKind = "server_5xx" | "login_ok" | "login_fail";

export async function bump(admin: AdminClient, kind: CounterKind, label = "", n = 1) {
  const { error } = await admin.rpc("telegram_bump", { p_kind: kind, p_label: label, p_n: n });
  if (error) throw error;
}

/** Суммы счётчика за последние minutes минут, по меткам. */
export async function windowCounts(
  admin: AdminClient,
  kind: CounterKind,
  minutes: number,
  now = new Date(),
): Promise<{ label: string; n: number }[]> {
  const { data, error } = await admin
    .from("telegram_event_counts")
    .select("label, n")
    .eq("kind", kind)
    .gte("bucket", new Date(now.getTime() - minutes * 60_000).toISOString())
    .limit(1000);
  if (error) throw error;
  return (data ?? []) as { label: string; n: number }[];
}

export const sumCounts = (rows: { n: number }[]) => rows.reduce((a, r) => a + r.n, 0);
