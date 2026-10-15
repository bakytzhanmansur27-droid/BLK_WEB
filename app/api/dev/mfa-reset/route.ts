import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { requireDeveloper } from "@/lib/supabase/route-auth";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * POST { email } — сброс 2FA пользователя, потерявшего приложение-
 * аутентификатор (раздел «Учреждения» в /dev). Удаляет все его факторы
 * Supabase MFA — Supabase сам завершает его сессии; админ при следующем
 * входе настроит 2FA заново. Аккаунт разработчика так не сбросить (только
 * SQL владельцем проекта). Ответ — только число удалённых факторов.
 * Секретный ключ — только здесь, после requireDeveloper().
 */
export async function POST(request: Request) {
  const auth = await requireDeveloper(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
  } | null;
  const email =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254)
    return NextResponse.json({ error: "Проверьте email" }, { status: 400 });

  try {
    const admin = createAdminClient();
    const { data: profile, error: findError } = await admin
      .from("profiles")
      .select("id, role")
      .ilike("email", email.replace(/[\\%_]/g, "\\$&"))
      .maybeSingle();
    if (findError) throw findError;
    if (!profile)
      return NextResponse.json(
        { error: "Аккаунт с таким email не найден" },
        { status: 404 },
      );
    if (profile.role === "developer")
      return NextResponse.json(
        { error: "2FA разработчика сбрасывается только в Supabase (SQL)" },
        { status: 403 },
      );

    const { data: list, error: listError } =
      await admin.auth.admin.mfa.listFactors({ userId: profile.id });
    if (listError) throw listError;
    let removed = 0;
    for (const factor of list?.factors ?? []) {
      const { error } = await admin.auth.admin.mfa.deleteFactor({
        id: factor.id,
        userId: profile.id,
      });
      if (error) throw error;
      removed++;
    }
    return NextResponse.json({ removed });
  } catch (e) {
    logError("dev/mfa-reset", e);
    return NextResponse.json(
      { error: "Не удалось сбросить 2FA — попробуйте ещё раз" },
      { status: 502 },
    );
  }
}
