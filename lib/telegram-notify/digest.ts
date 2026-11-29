import "server-only";

import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import {
  firstLoginText,
  invitesText,
  mergeInvites,
  morningLines,
  pendingLogins,
  pendingTotal,
  progressSnapshot,
  type InviteItem,
  type ProgressRow,
} from "./digest-texts";
import { digestDue, isQuietHours } from "./rules";
import { dutyEnabled, inBackground, sendTelegram } from "./send";
import { readState, writeState } from "./state";

/**
 * Первые входы и приглашения. Сколько уже вошло — RPC telegram_login_progress
 * (миграция 20261202120200_telegram_logins), о чём уже сообщили — состояние
 * 'firstlogin' (counters.seen). В тихие часы ничего не шлём: разница
 * доезжает утренней сводкой (morningExtras).
 */

type Seen = { init?: boolean; seen?: Record<string, number> };

async function progress(admin: AdminClient): Promise<ProgressRow[]> {
  const { data, error } = await admin.rpc("telegram_login_progress");
  if (error) throw error;
  return (data ?? []) as ProgressRow[];
}

/** Проверка тика: дайджест, если накопилось ≥ 3 или прошло ≥ 30 мин. */
export async function checkFirstLogins(admin: AdminClient, now: Date) {
  if (isQuietHours(now)) return;
  const [row, rows] = await Promise.all([readState(admin, "firstlogin"), progress(admin)]);
  const counters = row.counters as Seen;
  const current = progressSnapshot(rows);
  // Первый запуск: точка отсчёта без сообщения (вошедшие раньше — в сводке)
  if (!counters.init) {
    await writeState(admin, row, { counters: { init: true, seen: current } });
    return;
  }
  const pending = pendingLogins(rows, counters.seen ?? {});
  const lastSent = row.last_alert_at ? Date.parse(row.last_alert_at) : null;
  if (!digestDue(pendingTotal(pending), lastSent, now)) return;
  const won = await writeState(admin, row, {
    counters: { init: true, seen: current },
    last_alert_at: now.toISOString(),
  });
  if (won) await sendTelegram(firstLoginText(pending));
}

/**
 * Строки «с прошлого сообщения» для утренней сводки: первые входы и
 * приглашения, накопленные ночью. commit() — сбросить накопленное, когда
 * сводка ушла (в ?dry=1 не зовётся).
 */
export async function morningExtras(
  admin: AdminClient,
  now: Date,
): Promise<{ lines: string[]; commit: () => Promise<void> }> {
  const [row, rows, inv] = await Promise.all([
    readState(admin, "firstlogin"),
    progress(admin),
    readState(admin, "invites"),
  ]);
  const counters = row.counters as Seen;
  const current = progressSnapshot(rows);
  const pending = counters.init ? pendingLogins(rows, counters.seen ?? {}) : [];
  const invites = ((inv.counters as { items?: InviteItem[] }).items ?? []).filter((i) => i.n > 0);
  const commit = async () => {
    if (!counters.init || pending.length)
      await writeState(admin, row, {
        counters: { init: true, seen: current },
        last_alert_at: pending.length ? now.toISOString() : row.last_alert_at,
      });
    // Пришедшие после чтения приглашения не теряются: проиграли гонку — остаются
    if (invites.length) await writeState(admin, inv, { counters: { items: [] } });
  };
  return { lines: morningLines(pending, invites), commit };
}

/** Добавить приглашения к ночному запасу (сравнение-и-запись, 3 попытки). */
async function stashInvites(admin: AdminClient, items: InviteItem[]) {
  for (let i = 0; i < 3; i++) {
    const row = await readState(admin, "invites");
    const prev = (row.counters as { items?: InviteItem[] }).items ?? [];
    if (await writeState(admin, row, { counters: { items: mergeInvites(prev, items) } })) return;
  }
}

/**
 * После рассылки приглашений (invitePeople): одно сообщение на рассылку —
 * сколько по каким группам. Ночью — копится до утренней сводки.
 */
export function noteInvites(
  institutionId: string,
  kind: "students" | "teachers",
  sentIds: string[],
) {
  if (!dutyEnabled() || !sentIds.length) return;
  inBackground(async () => {
    const admin = createAdminClient();
    const { data: inst, error: instError } = await admin
      .from("institutions")
      .select("name")
      .eq("id", institutionId)
      .maybeSingle();
    if (instError) throw instError;
    const institution = (inst?.name as string | undefined) ?? "—";
    let items: InviteItem[];
    if (kind === "students") {
      const { data, error } = await admin
        .from("students")
        .select("id, group_id")
        .eq("institution_id", institutionId)
        .in("id", sentIds);
      if (error) throw error;
      const byGroup = new Map<string, number>();
      for (const s of data ?? [])
        byGroup.set(s.group_id as string, (byGroup.get(s.group_id as string) ?? 0) + 1);
      items = [...byGroup].map(([label, n]) => ({ institution, label, n }));
    } else {
      items = [{ institution, label: "", n: sentIds.length }];
    }
    if (isQuietHours(new Date())) await stashInvites(admin, items);
    else await sendTelegram(invitesText(items));
  });
}
