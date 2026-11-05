import { NextResponse } from "next/server";
import {
  certificatePdf,
  sha256Hex,
  type IssuedCertificate,
} from "@/lib/certificates/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const ISSUED =
  "id, institution_id, number, code, issued_at, status, student_id, student_name, group_id, fields, template, signer_name, signer_position, stamp_path, signature_path, storage_path, revoked_at, revoke_reason";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/**
 * POST — студент получает справку себе.
 *
 * 1. Под сессией студента: insert в certificates только со своим
 *    student_id — номер, код проверки, дату, данные на момент выдачи, шаблон
 *    и подписанта ставит база (триггер certificates_issue), там же лимит
 *    10 в день и «не настроены» (миграция 20261111120100_certificates).
 * 2. PDF собирается здесь; печать и подпись (закрытый бакет) читаются
 *    секретным ключом, им же пишутся файл (certificates/{inst}/{id}.pdf) и
 *    sha256 — клиенту эти колонки закрыты, подменить их студент не может.
 * 3. Сбой сборки или записи — справка удаляется (номер в году пропускается).
 * Ответ — { certificate } (без кода проверки и данных — их видно в PDF).
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, "student");
  if (!auth.ok) return auth.response;
  if (!process.env.SUPABASE_SECRET_KEY) {
    logError("api/certificates", "SUPABASE_SECRET_KEY не задан");
    return fail(503, tr("common.route.spravki_vremenno_nedostupny"));
  }

  const { data: studentId, error: idError } =
    await auth.supabase.rpc("current_student_id");
  if (idError) {
    logError("api/certificates: student", idError);
    return fail(500, tr("common.route.ne_udalos_poluchit_spravku_poprobuyte"));
  }
  if (typeof studentId !== "string" || !studentId)
    return fail(403, tr("common.route.kabinet_studenta_ne_privyazan_k"));

  const { data: row, error } = await auth.supabase
    .from("certificates")
    .insert({ student_id: studentId })
    .select(ISSUED)
    .single();
  if (error || !row) {
    const code = (error as { code?: string } | null)?.code ?? "";
    const message = (error as { message?: string } | null)?.message ?? "";
    // Тексты триггера выдачи — по-русски: «не настроены», лимит, не обучается
    if (code === "P0001" || (code === "42501" && /[а-яё]/i.test(message)))
      return fail(code === "P0001" ? 409 : 403, message);
    if (["PGRST205", "PGRST204", "42P01", "42703"].includes(code))
      return fail(
        503,
        tr("common.route.funkciya_poyavitsya_posle_obnovleniya_ba"),
      );
    logError("api/certificates: insert", error);
    return fail(500, tr("common.route.ne_udalos_poluchit_spravku_poprobuyte"));
  }
  const issued = row as unknown as IssuedCertificate & Record<string, unknown>;

  const admin = createAdminClient();
  const path = `${issued.institution_id}/${issued.id}.pdf`;
  try {
    const { data: settings } = await auth.supabase
      .from("institution_settings")
      .select("logo_path")
      .eq("institution_id", issued.institution_id)
      .maybeSingle();
    const pdf = await certificatePdf(
      issued,
      admin,
      (settings?.logo_path as string | null) ?? null,
    );
    const { error: uploadError } = await admin.storage
      .from("certificates")
      .upload(path, pdf, { contentType: "application/pdf", upsert: false });
    if (uploadError) throw uploadError;
    const { error: updateError } = await admin
      .from("certificates")
      .update({
        storage_path: path,
        size_bytes: pdf.length,
        pdf_sha256: sha256Hex(pdf),
      })
      .eq("id", issued.id);
    if (updateError) throw updateError;
  } catch (e) {
    logError("api/certificates: pdf", e);
    await admin.storage.from("certificates").remove([path]);
    const { error: rollback } = await admin
      .from("certificates")
      .delete()
      .eq("id", issued.id);
    if (rollback) logError("api/certificates: rollback", rollback);
    return fail(500, tr("common.route.ne_udalos_sformirovat_spravku_poprobuyte"));
  }

  return NextResponse.json({
    certificate: {
      id: issued.id,
      number: issued.number,
      issued_at: issued.issued_at,
      status: issued.status,
      student_id: issued.student_id,
      student_name: issued.student_name,
      group_id: issued.group_id,
      storage_path: path,
      revoked_at: null,
      revoke_reason: null,
    },
  });
}
