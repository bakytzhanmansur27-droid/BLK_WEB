import { NextResponse } from "next/server";
import type { ImportKind } from "@/lib/data/import";
import {
  createAdminClient,
  requireAdmin,
  siteOrigin,
} from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { invitePeople } from "@/lib/supabase/invite";

/**
 * POST { kind: "students" | "teachers", ids: string[] } — пригласить
 * (или пригласить повторно) людей по их записям. Только для админа.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    kind?: ImportKind;
    ids?: unknown;
  } | null;
  const kind = body?.kind;
  const ids = body?.ids;
  if (
    (kind !== "students" && kind !== "teachers") ||
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 500 ||
    !ids.every((id) => typeof id === "string")
  )
    return NextResponse.json(
      { error: "Неверный запрос: нужны kind и список ids" },
      { status: 400 },
    );

  try {
    const results = await invitePeople(createAdminClient(), {
      institutionId: auth.institutionId,
      kind,
      ids,
      actorId: auth.userId,
      origin: siteOrigin(),
    });
    return NextResponse.json({ results });
  } catch (e) {
    const info = logError("api/admin/invite", e);
    return NextResponse.json(
      { error: info.message, code: info.code ?? null },
      { status: 500 },
    );
  }
}
