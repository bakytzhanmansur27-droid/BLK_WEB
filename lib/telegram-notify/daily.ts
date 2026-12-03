import "server-only";

import { timingSafeEqual } from "node:crypto";
import type { AdminClient } from "@/lib/supabase/admin";
import {
  dailyText,
  pilotBlock,
  periodText,
  pilotNotStarted,
  platformBlock,
  weeklyText,
  type PilotStats,
  type PlatformStats,
} from "./reports";
import { periodRanges, pilotConfig, reportRanges, type Range } from "./rules";

/** Bearer = CRON_SECRET (Vercel Cron), сравнение без утечки по времени. */
export function isCronSecret(authorization: string | null) {
  const secret = process.env.CRON_SECRET?.trim();
  const given = authorization?.replace(/^Bearer /, "");
  if (!secret || secret.length < 16 || !given) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const iso = (d: Date) => d.toISOString();

async function platform(admin: AdminClient, r: Range): Promise<PlatformStats> {
  const { data, error } = await admin.rpc("telegram_platform_stats", {
    p_from: iso(r.from),
    p_to: iso(r.to),
  });
  if (error) throw error;
  return data as PlatformStats;
}

async function pilot(admin: AdminClient, group: string, r: Range): Promise<PilotStats> {
  const { data, error } = await admin.rpc("telegram_pilot_stats", {
    p_group: group,
    p_from: iso(r.from),
    p_to: iso(r.to),
  });
  if (error) throw error;
  return data as PilotStats;
}

/**
 * Сообщения утренней сводки на момент now: сводка дня и по понедельникам
 * (или weekly) — недельная; days — вместо недельной сводка за последние
 * N дней против N дней перед ними. extra — строки «за ночь» (первые входы
 * и приглашения, накопленные в тихие часы).
 */
export async function dailyMessages(
  admin: AdminClient,
  now: Date,
  opts: { weekly?: boolean; days?: number; extra?: string[] } = {},
): Promise<string[]> {
  const { group, start } = pilotConfig();
  const r = reportRanges(now, start);

  const [dayStats, pilotBlockText] = await Promise.all([
    platform(admin, r.yesterday),
    r.pilotStarted
      ? Promise.all([pilot(admin, group, r.yesterday), pilot(admin, group, r.pilot)]).then(
          ([d, t]) => pilotBlock(group, d, t, `вчера ${r.yesterday.label}`, r.pilot.label),
        )
      : Promise.resolve(pilotNotStarted(group, start)),
  ]);
  const messages = [
    dailyText({
      date: r.today,
      pilot: pilotBlockText,
      platform: platformBlock(dayStats, `вчера ${r.yesterday.label}`),
      extra: opts.extra,
    }),
  ];

  const compare = async (cur: Range, prev: Range) => {
    const [c, p, pilotCur, pilotPrev] = await Promise.all([
      platform(admin, cur),
      platform(admin, prev),
      r.pilotStarted ? pilot(admin, group, cur) : Promise.resolve(undefined),
      r.pilotStarted ? pilot(admin, group, prev) : Promise.resolve(undefined),
    ]);
    return {
      label: cur.label,
      prevLabel: prev.label,
      cur: c,
      prev: p,
      pilotGroup: group,
      pilotCur,
      pilotPrev,
    };
  };

  if (opts.days) {
    const p = periodRanges(now, opts.days);
    messages.push(periodText(opts.days, await compare(p.cur, p.prev)));
  } else if (opts.weekly ?? r.isMonday) {
    messages.push(weeklyText(await compare(r.week, r.prevWeek)));
  }
  return messages;
}
