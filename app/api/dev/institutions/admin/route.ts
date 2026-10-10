import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import type { DevCreatedAdmin } from "@/lib/dev/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { requireDeveloper } from "@/lib/supabase/route-auth";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Без похожих символов (0/O, 1/l/I) — пароль диктуют и переписывают. */
const PASSWORD_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const PASSWORD_LENGTH = 14;

function temporaryPassword() {
  let out = "";
  for (let i = 0; i < PASSWORD_LENGTH; i++)
    out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

/**
 * POST { institutionId, email, fullName } — «Создать админа» в панели
 * разработчика: аккаунт с подтверждённым email и временным паролем, профиль —
 * админ учреждения с must_change_password (после входа —
 * /auth/change-password). Пароль возвращается один раз и нигде не хранится.
 * Секретный ключ — только здесь, после requireDeveloper().
 */
export async function POST(request: Request) {
  const auth = await requireDeveloper(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    institutionId?: unknown;
    email?: unknown;
    fullName?: unknown;
  } | null;
  const institutionId =
    typeof body?.institutionId === "string" ? body.institutionId : "";
  const email =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName =
    typeof body?.fullName === "string"
      ? body.fullName.trim().slice(0, 200)
      : "";
  if (!UUID_RE.test(institutionId))
    return NextResponse.json(
      { error: "Не выбрано учреждение" },
      { status: 400 },
    );
  if (!EMAIL_RE.test(email) || email.length > 254)
    return NextResponse.json({ error: "Проверьте email" }, { status: 400 });

  try {
    const admin = createAdminClient();
    const { data: institution, error: findError } = await admin
      .from("institutions")
      .select("id")
      .eq("id", institutionId)
      .maybeSingle();
    if (findError) throw findError;
    if (!institution)
      return NextResponse.json(
        { error: "Учреждение не найдено" },
        { status: 404 },
      );

    const password = temporaryPassword();
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (created.error) {
      if (
        created.error.code === "email_exists" ||
        /already/i.test(created.error.message)
      )
        return NextResponse.json(
          { error: "Аккаунт с таким email уже есть — укажите другой" },
          { status: 409 },
        );
      throw created.error;
    }
    const userId = created.data.user.id;

    try {
      // Подтверждённый email мог привязаться к записи по совпадению
      // (link_person) — админ нового учреждения не связан с чужими записями
      for (const table of ["teachers", "students"] as const) {
        const unlink = await admin
          .from(table)
          .update({ profile_id: null })
          .eq("profile_id", userId)
          .neq("institution_id", institutionId);
        if (unlink.error) throw unlink.error;
      }
      const profile = await admin
        .from("profiles")
        .update({
          role: "admin",
          institution_id: institutionId,
          must_change_password: true,
          ...(fullName ? { full_name: fullName } : {}),
        })
        .eq("id", userId);
      if (profile.error) throw profile.error;
    } catch (e) {
      // Без профиля админа аккаунт не нужен
      await admin.auth.admin.deleteUser(userId);
      throw e;
    }

    return NextResponse.json<DevCreatedAdmin>(
      { email, password },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    const info = logError("api/dev/institutions/admin", e);
    return NextResponse.json(
      { error: info.message, code: info.code ?? null },
      { status: 500 },
    );
  }
}
