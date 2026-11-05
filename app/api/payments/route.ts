import { NextResponse } from "next/server";
import {
  isOwnReceiptPath,
  RECEIPT_EXTENSION,
  RECEIPT_MAX_BYTES,
  RECEIPT_SIZE_ERROR,
  RECEIPT_TYPE_ERROR,
  receiptInputErrors,
  receiptTypeOf,
  almatyToday,
} from "@/lib/data/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const BUCKET = "payment-receipts";
const PAYMENT =
  "id, student_id, plan_id, amount, paid_on, file_name, size_bytes, mime_type, storage_path, status, confirmed_amount, reject_reason, reviewed_at, reviewed_by, annul_reason, annulled_at, created_at";

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

type Body = {
  planId?: unknown;
  amount?: unknown;
  paidOn?: unknown;
  path?: unknown;
  fileName?: unknown;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * POST — студент регистрирует чек, файл которого уже загрузил в свою папку
 * бакета payment-receipts ({institution_id}/{uid}/<uuid>.<ext> — политика
 * Storage и лимиты: миграция 20261112120000_tuition_payments).
 *
 * 1. Под сессией студента — его код (current_student_id); тело даёт только
 *    план, сумму, дату, путь и имя файла; учреждение и uid — из сессии.
 * 2. Файл скачивается секретным ключом: ≤ 5 МБ, тип — по содержимому
 *    (PDF / JPEG / PNG), не по расширению; иначе файл удаляется.
 * 3. Строку вставляет секретный ключ (клиентам insert закрыт), триггер
 *    payments_submit проверяет ещё раз: платная основа, план свой, файл в
 *    папке студента, дата, ≤ 5 на проверке, ≤ 10 за сутки. Отказ — файл
 *    удаляется, ответ — текст базы.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, "student");
  if (!auth.ok) return auth.response;
  if (!process.env.SUPABASE_SECRET_KEY) {
    logError("api/payments", "SUPABASE_SECRET_KEY не задан");
    return fail(503, tr("common.route.zagruzka_chekov_vremenno_nedostupna"));
  }

  const body = (await request.json().catch(() => null)) as Body | null;
  const planId = typeof body?.planId === "string" ? body.planId : "";
  const amount = typeof body?.amount === "number" ? body.amount : null;
  const paidOn = typeof body?.paidOn === "string" ? body.paidOn : "";
  const path = typeof body?.path === "string" ? body.path : "";
  const fileName =
    typeof body?.fileName === "string"
      ? body.fileName.trim().slice(0, 200)
      : "";
  if (!UUID.test(planId) || !fileName)
    return fail(400, tr("common.route.ne_hvataet_dannyh_cheka"));
  const invalid = receiptInputErrors({ amount, paidOn }, almatyToday());
  if (invalid.amount ?? invalid.paidOn)
    return fail(400, (invalid.amount ?? invalid.paidOn)!);
  // Только своя папка: учреждение и uid — из сессии, не из тела
  if (!isOwnReceiptPath(path, auth.institutionId, auth.userId))
    return fail(403, tr("common.route.fayl_cheka_tolko_iz_svoey"));

  const { data: studentId, error: idError } =
    await auth.supabase.rpc("current_student_id");
  if (idError) {
    logError("api/payments: student", idError);
    return fail(500, tr("common.route.ne_udalos_zagruzit_chek_poprobuyte"));
  }
  if (typeof studentId !== "string" || !studentId)
    return fail(403, tr("common.route.kabinet_studenta_ne_privyazan_k"));

  const admin = createAdminClient();
  const remove = async () => {
    const { error } = await admin.storage.from(BUCKET).remove([path]);
    if (error) logError("api/payments: remove", error);
  };

  const { data: file, error: downloadError } = await admin.storage
    .from(BUCKET)
    .download(path);
  if (downloadError || !file)
    return fail(400, tr("common.route.fayl_cheka_ne_nayden_zagruzite"));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0 || bytes.length > RECEIPT_MAX_BYTES) {
    await remove();
    return fail(400, RECEIPT_SIZE_ERROR());
  }
  const mimeType = receiptTypeOf(bytes);
  // Расширение в пути — по настоящему типу (иначе ссылка отдаст не тот файл)
  if (!mimeType || !path.endsWith(RECEIPT_EXTENSION[mimeType])) {
    await remove();
    return fail(400, RECEIPT_TYPE_ERROR());
  }

  const { data: row, error } = await admin
    .from("payments")
    .insert({
      institution_id: auth.institutionId,
      student_id: studentId,
      plan_id: planId,
      amount,
      paid_on: paidOn,
      storage_path: path,
      file_name: fileName,
      size_bytes: bytes.length,
      mime_type: mimeType,
      submitted_by: auth.userId,
    })
    .select(PAYMENT)
    .single();
  if (error || !row) {
    await remove();
    const code = (error as { code?: string } | null)?.code ?? "";
    const message = (error as { message?: string } | null)?.message ?? "";
    // Тексты триггера — по-русски: лимиты, не платная основа, план, дата
    if (/[а-яё]/i.test(message) && ["P0001", "42501", "23514"].includes(code))
      return fail(code === "42501" ? 403 : 409, message);
    if (["PGRST205", "PGRST204", "42P01", "42703"].includes(code))
      return fail(
        503,
        tr("common.route.funkciya_poyavitsya_posle_obnovleniya_ba"),
      );
    logError("api/payments: insert", error);
    return fail(500, tr("common.route.ne_udalos_zagruzit_chek_poprobuyte"));
  }
  return NextResponse.json({ payment: row });
}
