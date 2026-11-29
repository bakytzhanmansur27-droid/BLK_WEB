import "server-only";

import type { ImportKind, InviteResult } from "@/lib/data/import";
import type { AdminClient } from "./admin";
import { errorInfo, logError } from "./errors";
import { tr } from "@/lib/i18n";
import { readLocale } from "@/lib/i18n/config";
import { noteInvites } from "@/lib/telegram-notify/digest";

type AuthError = { code?: string; status?: number; message?: string };

/** Ошибка Auth/базы → понятная причина для отчёта. */
export function inviteErrorText(e: unknown) {
  const err = (e ?? {}) as AuthError;
  if (
    err.code === "over_email_send_rate_limit" ||
    err.status === 429 ||
    /rate limit/i.test(err.message ?? "")
  )
    return tr("errors.invite.limit_pisem_supabase_ischerpan_podklyuch");
  if (/invalid.*email|email.*invalid/i.test(err.message ?? ""))
    return tr("errors.invite.supabase_ne_prinyal_etot_email");
  return errorInfo(e).message;
}

/** id аккаунта по email (admin API не ищет по email — листаем страницы). */
async function findUserId(admin: AdminClient, email: string) {
  for (let page = 1; page < 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw error;
    const user = data.users.find(
      (u) => u.email?.toLowerCase() === email.toLowerCase(),
    );
    if (user) return user.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

/** Аккаунт уже принадлежит другому учреждению (или это разработчик платформы). */
export const FOREIGN_ACCOUNT = () => tr("errors.invite.etot_email_uzhe_ispolzuetsya_v");

/**
 * Профиль ↔ запись + учреждение и роль (админа не понижаем), имя — если
 * пустое. Секретный ключ обходит RLS — учреждение задаётся везде явно.
 */
async function link(
  admin: AdminClient,
  institutionId: string,
  kind: ImportKind,
  recordId: string,
  userId: string,
  fullName: string,
) {
  const { data: profile, error } = await admin
    .from("profiles")
    .select("role, full_name, institution_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (
    profile?.role === "developer" ||
    (profile?.institution_id && profile.institution_id !== institutionId)
  )
    throw new Error(FOREIGN_ACCOUNT());

  // Аккаунт привязан ровно к одной записи
  const unlink = await admin
    .from(kind)
    .update({ profile_id: null })
    .eq("profile_id", userId)
    .eq("institution_id", institutionId)
    .neq("id", recordId);
  if (unlink.error) throw unlink.error;
  const linked = await admin
    .from(kind)
    .update({ profile_id: userId })
    .eq("institution_id", institutionId)
    .eq("id", recordId);
  if (linked.error) throw linked.error;

  const patch: Record<string, string> = {};
  if (!profile?.institution_id) patch.institution_id = institutionId;
  if (profile?.role !== "admin")
    patch.role = kind === "teachers" ? "teacher" : "student";
  if (!profile?.full_name) patch.full_name = fullName;
  if (Object.keys(patch).length) {
    const updated = await admin.from("profiles").update(patch).eq("id", userId);
    if (updated.error) throw updated.error;
  }
}

/**
 * Пригласить людей по записям студентов/преподавателей учреждения админа:
 * создать аккаунт (или отправить письмо повторно, пока пароль не задан),
 * привязать профиль к учреждению и записи, выставить роль и записать INVITE
 * в audit_log от имени админа.
 */
export async function invitePeople(
  admin: AdminClient,
  {
    institutionId,
    kind,
    ids,
    actorId,
    origin,
  }: {
    institutionId: string;
    kind: ImportKind;
    ids: string[];
    actorId: string;
    origin: string;
  },
): Promise<InviteResult[]> {
  const { data: records, error } = await admin
    .from(kind)
    .select("id, full_name, email, profile_id")
    .eq("institution_id", institutionId)
    .in("id", ids);
  if (error) throw error;

  // Письмо — на языке учреждения: человек ещё не выбирал свой
  const { data: settings } = await admin
    .from("institution_settings")
    .select("locale")
    .eq("institution_id", institutionId)
    .maybeSingle();
  const locale = readLocale(settings?.locale);

  const results: InviteResult[] = [];
  for (const id of ids) {
    const record = records?.find((r) => r.id === id);
    if (!record) {
      results.push({
        id,
        email: "",
        status: "error",
        message: tr("errors.invite.zapis_ne_naydena"),
      });
      continue;
    }
    const email: string = record.email;
    let result: InviteResult;
    let userId: string | null = record.profile_id;
    try {
      let active = false;
      if (userId) {
        const { data } = await admin.auth.admin.getUserById(userId);
        active = Boolean(data.user?.email_confirmed_at);
      }
      let status: InviteResult["status"] = "active";
      if (!active) {
        const invited = await admin.auth.admin.inviteUserByEmail(email, {
          redirectTo: `${origin}/auth/accept`,
          data: { full_name: record.full_name, locale },
        });
        if (invited.error) {
          // Аккаунт уже есть и подтверждён — просто привязываем
          if (invited.error.code !== "email_exists") throw invited.error;
          userId = await findUserId(admin, email);
          if (!userId) throw invited.error;
        } else {
          userId = invited.data.user.id;
          status = record.profile_id ? "resent" : "sent";
        }
      }
      await link(admin, institutionId, kind, id, userId!, record.full_name);
      result = { id, email, status };
    } catch (e) {
      logError(`invite ${kind}/${id}`, e);
      result = { id, email, status: "error", message: inviteErrorText(e) };
    }
    results.push(result);
    const audit = await admin.from("audit_log").insert({
      institution_id: institutionId,
      actor_id: actorId,
      action: "INVITE",
      table_name: kind,
      record_id: id,
      new_data: {
        email,
        full_name: record.full_name,
        status: result.status,
        message: result.message ?? null,
        user_id: userId,
      },
    });
    if (audit.error) logError("invite: audit_log", audit.error);
  }
  // «Telegram-дежурный»: одно сообщение на рассылку (без бота — ничего)
  noteInvites(
    institutionId,
    kind,
    results.filter((r) => r.status === "sent" || r.status === "resent").map((r) => r.id),
  );
  return results;
}
