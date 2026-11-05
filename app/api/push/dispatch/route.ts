import { after, NextResponse } from "next/server";
import { dispatchPush, isDispatchSecret, vapidConfig } from "@/lib/push/server";
import { PUSH_SECRET_HEADER } from "@/lib/push/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

/** Рассылка идёт в after(): ответ — сразу, работа — до конца maxDuration. */
export const maxDuration = 60;
const BUDGET_MS = 45_000;
/** Вошедшие пользователи «пинают» не чаще (на инстанс). */
const USER_KICK_COOLDOWN_MS = 3_000;

let running: Promise<void> | null = null;
/** Пока шла рассылка, пришёл новый запрос — пройти очередь ещё раз. */
let again = false;
let lastUserKick = 0;

function start() {
  if (running) {
    again = true;
  } else {
    running = (async () => {
      try {
        do {
          again = false;
          await dispatchPush(createAdminClient(), BUDGET_MS);
        } while (again);
      } catch (e) {
        logError("push: dispatch", e);
      } finally {
        running = null;
      }
    })();
  }
  const current = running;
  after(() => current);
}

const configured = () =>
  vapidConfig() !== null && Boolean(process.env.SUPABASE_SECRET_KEY);

function unavailable() {
  return NextResponse.json(
    { ok: false, error: tr("common.route.push_ne_nastroen_na_servere") },
    { status: 503 },
  );
}

const accepted = () => NextResponse.json({ ok: true }, { status: 202 });

/**
 * POST — разбудить отправителя очереди push (claim_push_batch → web-push).
 * Доступ: заголовок x-push-secret = PUSH_DISPATCH_SECRET (триггер базы через
 * pg_net) или вошедший пользователь этого сайта (клиент после своих действий).
 * Пользователь только «пинает»: в ответе нет данных, рассылается вся очередь.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  if (!isDispatchSecret(request.headers.get(PUSH_SECRET_HEADER))) {
    const auth = await requireRole(request, ["student", "teacher", "admin"]);
    if (!auth.ok) return auth.response;
    if (Date.now() - lastUserKick < USER_KICK_COOLDOWN_MS) return accepted();
    lastUserKick = Date.now();
  }
  if (!configured()) return unavailable();
  start();
  return accepted();
}

/** GET — Vercel Cron (Authorization: Bearer CRON_SECRET), подстраховка раз в сутки. */
export async function GET(request: Request) {
  enterRequestLocale(request);
  const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!isDispatchSecret(bearer))
    return NextResponse.json({ error: tr("common.route.net_dostupa") }, { status: 401 });
  if (!configured()) return unavailable();
  start();
  return accepted();
}
