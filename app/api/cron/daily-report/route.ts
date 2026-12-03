import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { sameSite } from "@/lib/supabase/route-auth";
import { isCronSecret, dailyMessages } from "@/lib/telegram-notify/daily";
import { parseReportDays } from "@/lib/telegram-notify/rules";
import { dutyTick } from "@/lib/telegram-notify/alerts";
import { morningExtras } from "@/lib/telegram-notify/digest";
import { dutyEnabled, sendTelegram } from "@/lib/telegram-notify/send";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET — утренняя сводка «Telegram-дежурного» (Vercel Cron, 03:00 UTC =
 * 08:00 Алматы; по понедельникам — ещё недельная). Доступ — только
 * Authorization: Bearer CRON_SECRET. ?dry=1 — тексты в ответе без отправки,
 * ?weekly=1 — недельная в любой день, ?days=N (1–60) — вместо недельной
 * сводка за последние N дней против N дней перед ними (иное значение — 400).
 * В тексте только числа и названия
 * групп и учреждений.
 */
export async function GET(request: Request) {
  enterRequestLocale(request);
  if (!sameSite(request))
    return NextResponse.json(
      { error: tr("common.route.zapros_s_chuzhogo_sayta_otklonen") },
      { status: 403 },
    );
  if (!isCronSecret(request.headers.get("authorization")))
    return NextResponse.json({ error: tr("common.route.net_dostupa") }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const dry = params.get("dry") === "1";
  const days = parseReportDays(params.get("days"));
  if (days === "invalid")
    return NextResponse.json({ ok: false, error: "invalid_days" }, { status: 400 });
  if (!process.env.SUPABASE_SECRET_KEY || (!dry && !dutyEnabled()))
    return NextResponse.json({ ok: false, error: "telegram_not_configured" }, { status: 503 });

  try {
    const admin = createAdminClient();
    const now = new Date();
    const extras = await morningExtras(admin, now);
    const messages = await dailyMessages(admin, now, {
      weekly: params.get("weekly") === "1" ? true : undefined,
      days: days ?? undefined,
      extra: extras.lines,
    });
    if (dry) return NextResponse.json({ ok: true, messages });
    let sent = 0;
    for (const text of messages) if (await sendTelegram(text)) sent++;
    // Накопленное за ночь сброшено, только если сводка дошла
    if (sent > 0) await extras.commit();
    // Заодно — проверки алертов («восстановилось» после тихой ночи)
    await dutyTick(admin, { force: true });
    return NextResponse.json({ ok: true, sent, total: messages.length });
  } catch (e) {
    logError("cron/daily-report", e);
    return NextResponse.json({ ok: false, error: "report_failed" }, { status: 500 });
  }
}
