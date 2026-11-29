import { NextResponse, type NextRequest } from "next/server";
import {
  afterConfirm,
  emailLinkType,
  linkErrorHref,
  linkFailure,
  type LinkFailure,
} from "@/lib/auth/email-link";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { logError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { noteSignIn } from "@/lib/telegram-notify/alerts";

export const dynamic = "force-dynamic";

/**
 * GET /auth/confirm?token_hash=…&type=recovery|invite|magiclink|email_change —
 * ссылка из письма (шаблоны Supabase с {{ .TokenHash }}, lib/auth/email-link.ts).
 * verifyOtp на сервере ставит сессию в куки ответа: ссылка работает на любом
 * устройстве, не только в браузере, где её запросили. Дальше — afterConfirm():
 * задать пароль (/auth/accept) или /login (proxy уведёт в кабинет или на 2FA).
 * Ошибка — /auth/link-error без деталей; код и статус — только в лог.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const type = emailLinkType(searchParams.get("type"));
  const tokenHash = searchParams.get("token_hash");
  // Относительный Location: браузер остаётся на хосте ссылки, где лягут куки
  // сессии (request.url за прокси / next start может назвать другой хост).
  // 303 — повторно открытая страница не отправит ссылку заново.
  const go = (path: string) =>
    new NextResponse(null, {
      status: 303,
      headers: { Location: path, "Cache-Control": "no-store" },
    });
  const fail = (failure: LinkFailure) => go(linkErrorHref(type, failure));

  if (!isSupabaseConfigured) return fail("unavailable");
  if (!type || !tokenHash || tokenHash.length > 512) return fail("invalid");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    type,
    token_hash: tokenHash,
  });
  if (error) {
    const failure = linkFailure(error);
    // Истёкшая или уже открытая ссылка — обычное дело, не сбой
    if (failure !== "expired")
      logError(`auth/confirm: ${type}`, {
        code: error.code,
        status: error.status,
        message: error.message,
      });
    return fail(failure);
  }
  // «Telegram-дежурный»: первый вход приглашённого — в дайджест
  noteSignIn();
  return go(afterConfirm(type));
}
