import "server-only";

import { timingSafeEqual } from "node:crypto";
import {
  sendNotification,
  WebPushError,
  type PushSubscription,
} from "web-push";
import type { AdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import {
  isPushEndpoint,
  lockScreenText,
  pushUrl,
  VAPID_PUBLIC_KEY,
  type PushPayload,
} from "./shared";

/**
 * Отправка Web Push (пакет web-push: шифрование и подпись VAPID). Приватный
 * ключ VAPID_PRIVATE_KEY — только здесь: без NEXT_PUBLIC_, «server-only» не
 * даёт импортировать модуль в браузер.
 */

/** Сколько живёт push у push-сервиса, если устройство офлайн (= push_max_age()). */
const PUSH_TTL_SEC = 12 * 60 * 60;
const BATCH = 100;
const PARALLEL = 10;
const SEND_TIMEOUT_MS = 10_000;

type Vapid = { subject: string; publicKey: string; privateKey: string };

/** Ключи VAPID из окружения; null — push не настроен. */
export function vapidConfig(): Vapid | null {
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!VAPID_PUBLIC_KEY || !privateKey || !subject) return null;
  return { subject, publicKey: VAPID_PUBLIC_KEY, privateKey };
}

/** Секрет совпадает с PUSH_DISPATCH_SECRET или CRON_SECRET (без утечки по времени). */
export function isDispatchSecret(value: string | null | undefined) {
  if (!value) return false;
  const given = Buffer.from(value);
  return [process.env.PUSH_DISPATCH_SECRET, process.env.CRON_SECRET].some(
    (s) => {
      const secret = s?.trim();
      if (!secret || secret.length < 16) return false;
      const expected = Buffer.from(secret);
      return (
        expected.length === given.length && timingSafeEqual(expected, given)
      );
    },
  );
}

type ClaimedRow = {
  id: string;
  profile_id: string;
  role: string;
  kind: string;
  title: string;
  body: string;
  level: string | null;
  key: string | null;
  /** Название дисциплины из ref.subject_id */
  subject: string | null;
  /** profiles.settings.pushHideContent (по умолчанию true) */
  hide_content: boolean;
};

type SubscriptionRow = {
  id: string;
  profile_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string;
};

/** ok — доставлено; gone — подписки больше нет; retry — временный сбой. */
type SendResult = "ok" | "gone" | "retry";

async function sendOne(
  vapid: Vapid,
  sub: SubscriptionRow,
  payload: PushPayload,
): Promise<SendResult> {
  if (!isPushEndpoint(sub.endpoint)) return "gone";
  const subscription: PushSubscription = {
    endpoint: sub.endpoint,
    keys: { p256dh: sub.p256dh, auth: sub.auth },
  };
  try {
    await sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: vapid,
      TTL: PUSH_TTL_SEC,
      urgency: payload.urgent ? "high" : "normal",
      timeout: SEND_TIMEOUT_MS,
    });
    return "ok";
  } catch (e) {
    if (e instanceof WebPushError) {
      // 404/410 — подписка отозвана; 400/403 — битая или под другим
      // VAPID-ключом (сменили ключи): браузер подпишется заново при открытии
      if ([400, 403, 404, 410].includes(e.statusCode)) return "gone";
      // Слишком большое — повтор не поможет
      if (e.statusCode === 413) {
        logError("push: payload too large", e.body);
        return "ok";
      }
    }
    return "retry";
  }
}

/** Выполнить fn для всех items, не больше limit одновременно. */
async function pool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

export type DispatchStats = { sent: number; removed: number; items: number };

/**
 * Разослать очередь: claim_push_batch() пачками, пока есть строки и время.
 * Уведомление закрывается (finish_push_batch), если хоть одно устройство
 * получило его или все ответы окончательные; если все — временный сбой,
 * строка остаётся в очереди (аренда истечёт, pg_cron разбудит снова).
 */
export async function dispatchPush(
  admin: AdminClient,
  budgetMs: number,
): Promise<DispatchStats> {
  const stats: DispatchStats = { sent: 0, removed: 0, items: 0 };
  const vapid = vapidConfig();
  if (!vapid) return stats;
  const deadline = Date.now() + budgetMs;

  while (Date.now() < deadline) {
    const { data, error } = await admin.rpc("claim_push_batch", {
      p_limit: BATCH,
    });
    if (error) throw error;
    const items = (data ?? []) as ClaimedRow[];
    if (items.length === 0) break;
    stats.items += items.length;

    const profiles = [...new Set(items.map((i) => i.profile_id))];
    const { data: subRows, error: subError } = await admin
      .from("push_subscriptions")
      .select("id, profile_id, endpoint, p256dh, auth, user_agent")
      .in("profile_id", profiles);
    if (subError) throw subError;
    const subs = (subRows ?? []) as SubscriptionRow[];

    const done: string[] = [];
    const ok = new Set<string>();
    const gone = new Set<string>();
    await pool(items, PARALLEL, async (item) => {
      let delivered = false;
      let retry = false;
      for (const sub of subs) {
        if (sub.profile_id !== item.profile_id || gone.has(sub.id)) continue;
        const text = lockScreenText({
          kind: item.kind,
          title: item.title,
          body: item.body,
          subject: item.subject,
          hideContent: item.hide_content !== false,
        });
        const result = await sendOne(vapid, sub, {
          id: item.id,
          title: text.title,
          body: text.body,
          url: pushUrl(item.role, sub.user_agent, item.id, item.kind),
          tag: item.key ?? item.id,
          urgent: item.level === "urgent",
        });
        if (result === "ok") {
          delivered = true;
          ok.add(sub.id);
          stats.sent++;
        } else if (result === "gone") gone.add(sub.id);
        else retry = true;
      }
      if (delivered || !retry) done.push(item.id);
    });

    if (gone.size) {
      const { error: e } = await admin
        .from("push_subscriptions")
        .delete()
        .in("id", [...gone]);
      if (e) logError("push: delete subscriptions", e);
      else stats.removed += gone.size;
    }
    if (ok.size) {
      const { error: e } = await admin
        .from("push_subscriptions")
        .update({ last_ok_at: new Date().toISOString() })
        .in("id", [...ok]);
      if (e) logError("push: last_ok_at", e);
    }
    if (done.length) {
      const { error: e } = await admin.rpc("finish_push_batch", {
        p_ids: done,
      });
      if (e) throw e;
    }
    if (items.length < BATCH) break;
  }
  return stats;
}
