import "server-only";

import type { AdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { deviceLabel } from "./device";

/** Журнал входов хранится столько дней (миграция 20261103120100_login_events). */
const KEEP_DAYS = 180;

/**
 * Запись в журнал входов после верного пароля (из /api/auth/login, в after()).
 * Разработчик вне учреждения не записывается. Сбой не влияет на вход.
 */
export async function recordLogin(
  admin: AdminClient,
  profileId: string,
  userAgent: string | null,
  /**
   * Учреждение аккаунта, если вход его уже прочитал (null — вне учреждения,
   * undefined — не знаем: читаем профиль здесь).
   */
  knownInstitutionId?: string | null,
) {
  try {
    let institutionId = knownInstitutionId;
    if (institutionId === undefined) {
      const { data: profile, error } = await admin
        .from("profiles")
        .select("institution_id")
        .eq("id", profileId)
        .maybeSingle();
      if (error) throw error;
      institutionId = profile?.institution_id as string | null | undefined;
    }
    if (!institutionId) return;
    const { error: insertError } = await admin.from("login_events").insert({
      institution_id: institutionId,
      profile_id: profileId,
      device: deviceLabel(userAgent).slice(0, 200),
    });
    if (insertError) throw insertError;
    const { error: cleanupError } = await admin
      .from("login_events")
      .delete()
      .eq("institution_id", institutionId)
      .lt(
        "created_at",
        new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      );
    if (cleanupError) throw cleanupError;
  } catch (e) {
    logError("auth/login: journal", e);
  }
}
