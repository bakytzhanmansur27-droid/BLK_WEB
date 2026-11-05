import { createClient } from "@/lib/supabase/client";
import { tr } from "@/lib/i18n";

/**
 * Двухфакторная аутентификация (TOTP, Supabase MFA) из браузера: настройка,
 * вход с кодом, отключение. Обязательна админу и разработчику; кому нужна —
 * решает база (app_status().mfa_required, миграция 20261031120000_mfa_auth),
 * она же закрывает данные сессии без кода (aal1). Сброс потерянного фактора —
 * только разработчик (/dev → «Учреждения» → «Сбросить 2FA»).
 */

export const TOTP_DIGITS = 6;

export type TotpFactor = { id: string; createdAt: string };

/** Подтверждённый TOTP-фактор вошедшего; null — 2FA не подключена. */
export async function verifiedTotp(): Promise<TotpFactor | null> {
  const { data, error } = await createClient().auth.mfa.listFactors();
  if (error) throw new Error(mfaErrorText(error));
  const factor = data.totp[0];
  return factor ? { id: factor.id, createdAt: factor.created_at } : null;
}

/** Сессия уже прошла второй фактор (aal2). */
export async function sessionHasAal2() {
  const { data } =
    await createClient().auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.currentLevel === "aal2";
}

export type TotpEnrollment = {
  factorId: string;
  /** QR как data:image/svg+xml — только в <img> */
  qr: string;
  /** Секрет для ручного ввода в приложение-аутентификатор */
  secret: string;
};

/**
 * Начать подключение: прежние неподтверждённые попытки удаляются (иначе
 * Supabase не даст создать фактор с тем же именем), создаётся новый.
 */
export async function startTotpEnrollment(): Promise<TotpEnrollment> {
  const supabase = createClient();
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? [])
    if (f.factor_type === "totp" && f.status !== "verified")
      await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Blvck.App",
    friendlyName: `Blvck.App ${new Date().toISOString().slice(0, 16)}`,
  });
  if (error || !data) throw new Error(mfaErrorText(error));
  return {
    factorId: data.id,
    qr: data.totp.qr_code,
    secret: data.totp.secret,
  };
}

/** Проверить код (вход или подтверждение настройки); null — верно. */
export async function verifyTotp(
  factorId: string,
  code: string,
): Promise<string | null> {
  const clean = code.replace(/\s+/g, "");
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(clean))
    return tr("common.auth_mfa.kod_cifr_iz_prilozheniya_autentifikatora", { TOTP_DIGITS });
  const { error } = await createClient().auth.mfa.challengeAndVerify({
    factorId,
    code: clean,
  });
  return error ? mfaErrorText(error) : null;
}

/** Отключить 2FA (нужна сессия aal2 — Supabase проверяет сам). */
export async function disableTotp(factorId: string) {
  const { error } = await createClient().auth.mfa.unenroll({ factorId });
  if (error) throw new Error(mfaErrorText(error));
}

function mfaErrorText(
  error: { code?: string; message?: string; status?: number } | null,
) {
  switch (error?.code) {
    case "mfa_verification_failed":
    case "mfa_verification_rejected":
      return tr("common.auth_mfa.nevernyy_kod_proverte_chto_vremya");
    case "mfa_challenge_expired":
      return tr("common.auth_mfa.kod_ustarel_vvedite_novyy");
    case "over_request_rate_limit":
    case "too_many_requests":
      return tr("common.auth_mfa.slishkom_mnogo_popytok_podozhdite_minutu");
    case "insufficient_aal":
      return tr("common.auth_mfa.snachala_podtverdite_vhod_kodom");
    case "mfa_totp_enroll_not_enabled":
    case "mfa_totp_verify_not_enabled":
      return tr("common.auth_mfa.dvuhfaktornaya_autentifikaciya_vyklyuche");
  }
  if (error?.status === 429) return tr("common.auth_mfa.slishkom_mnogo_popytok_podozhdite_minutu");
  return tr("common.auth_mfa.ne_poluchilos_poprobuyte_esche_raz");
}
