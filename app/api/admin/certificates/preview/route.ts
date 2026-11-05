import { NextResponse } from "next/server";
import { buildCertificatePdf } from "@/lib/certificates/pdf";
import {
  certificateFonts,
  imageOf,
  pngOnly,
  storageBytes,
} from "@/lib/certificates/server";
import {
  renderCertificateText,
  templateError,
  verifyLink,
  type CertificateFields,
} from "@/lib/certificates/template";
import { logError } from "@/lib/supabase/errors";
import { SITE_URL } from "@/lib/supabase/env";
import { requireRole } from "@/lib/supabase/route-auth";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const SAMPLE_CODE = () => tr("common.route.obrazec");

const text = (v: unknown, max: number) =>
  typeof v === "string" && v.length <= max ? v : null;
const optionalText = (v: unknown, max: number) =>
  v === null || v === undefined ? null : text(v, max);
const intOrNull = (v: unknown) =>
  v === null ? null : Number.isInteger(v) ? (v as number) : undefined;

/** Данные студента из тела — только строки и числа нужной длины. */
function fieldsOf(v: unknown): CertificateFields | null {
  if (!v || typeof v !== "object") return null;
  const f = v as Record<string, unknown>;
  const fields = {
    full_name: text(f.full_name, 300),
    course: intOrNull(f.course),
    group: optionalText(f.group, 100),
    specialty: optionalText(f.specialty, 300),
    study_form: optionalText(f.study_form, 40),
    funding: optionalText(f.funding, 40),
    academic_year: intOrNull(f.academic_year),
    institution: text(f.institution, 300),
    number: text(f.number, 40),
    date: text(f.date, 20),
  };
  if (
    fields.full_name === null ||
    fields.institution === null ||
    fields.number === null ||
    fields.date === null ||
    fields.course === undefined ||
    fields.academic_year === undefined
  )
    return null;
  return fields as CertificateFields;
}

/**
 * POST { template: { body, signerName, signerPosition, stampPath,
 * signaturePath }, fields } — предпросмотр справки по черновику шаблона
 * (ещё не сохранённому) с пометкой «ОБРАЗЕЦ»: application/pdf. Только админ;
 * в базу ничего не пишется, секретный ключ не нужен — печать и подпись
 * читаются под его сессией и только из папки своего учреждения.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireRole(request, "admin");
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    template?: Record<string, unknown>;
    fields?: unknown;
  } | null;
  const t = body?.template;
  const template = {
    body: text(t?.body, 5000),
    signerName: text(t?.signerName, 120),
    signerPosition: text(t?.signerPosition, 160),
    stampPath: optionalText(t?.stampPath, 300),
    signaturePath: optionalText(t?.signaturePath, 300),
  };
  const fields = fieldsOf(body?.fields);
  if (
    template.body === null ||
    template.signerName === null ||
    template.signerPosition === null ||
    !fields
  )
    return NextResponse.json({ error: tr("common.route.nevernyy_zapros") }, { status: 400 });
  const invalid = templateError(template.body);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  const own = `${auth.institutionId}/`;
  for (const path of [template.stampPath, template.signaturePath])
    if (path && !path.startsWith(own))
      return NextResponse.json(
        { error: tr("common.route.pechat_i_podpis_tolko_iz") },
        { status: 403 },
      );

  try {
    const { data: settings } = await auth.supabase
      .from("institution_settings")
      .select("logo_path")
      .eq("institution_id", auth.institutionId)
      .maybeSingle();
    const [stamp, signature, logo] = await Promise.all([
      storageBytes(auth.supabase, "certificate-assets", template.stampPath),
      storageBytes(auth.supabase, "certificate-assets", template.signaturePath),
      storageBytes(
        auth.supabase,
        "branding",
        (settings?.logo_path as string | null) ?? null,
      ),
    ]);
    const link = verifyLink(SAMPLE_CODE(), SITE_URL);
    const pdf = await buildCertificatePdf({
      institution: fields.institution,
      logo: imageOf(logo),
      number: fields.number,
      date: fields.date,
      text: renderCertificateText(template.body, fields),
      signerName: template.signerName.trim(),
      signerPosition: template.signerPosition.trim(),
      stamp: pngOnly(stamp),
      signature: pngOnly(signature),
      verify: { ...link, code: SAMPLE_CODE() },
      issuedAt: new Date(),
      sample: true,
      fonts: await certificateFonts(),
    });
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logError("api/admin/certificates/preview", error);
    return NextResponse.json(
      { error: tr("common.route.ne_udalos_sobrat_predprosmotr_poprobuyte") },
      { status: 500 },
    );
  }
}
