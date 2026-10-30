import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SITE_URL } from "@/lib/supabase/env";
import {
  buildCertificatePdf,
  type CertificateImage,
  type CertificatePdfInput,
} from "./pdf";
import {
  renderCertificateText,
  verifyLink,
  type CertificateFields,
} from "./template";

/** Шрифты PT Sans (lib/certificates/fonts, outputFileTracingIncludes в next.config.ts). */
let fonts: Promise<CertificatePdfInput["fonts"]> | null = null;
export function certificateFonts() {
  const dir = join(process.cwd(), "lib", "certificates", "fonts");
  fonts ??= Promise.all([
    readFile(join(dir, "PTSans-Regular.ttf")),
    readFile(join(dir, "PTSans-Bold.ttf")),
  ]).then(([regular, bold]) => ({
    regular: new Uint8Array(regular),
    bold: new Uint8Array(bold),
  }));
  return fonts;
}

/** Тип картинки по сигнатуре: PNG / JPEG; остальное (WebP) в PDF не встроить. */
export function imageOf(bytes: Uint8Array | null): CertificateImage | null {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e)
    return { bytes, type: "png" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { bytes, type: "jpg" };
  return null;
}

/** Файл из Storage или null (нет пути, нет файла, сбой — справка без картинки). */
export async function storageBytes(
  client: SupabaseClient,
  bucket: string,
  path: string | null | undefined,
) {
  if (!path) return null;
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

/** Только PNG (печать и подпись) — иначе null. */
export const pngOnly = (bytes: Uint8Array | null) =>
  imageOf(bytes)?.type === "png" ? bytes : null;

export const sha256Hex = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** Строка certificates, нужная для PDF. */
export type IssuedCertificate = {
  id: string;
  institution_id: string;
  number: string;
  code: string;
  issued_at: string;
  fields: CertificateFields;
  template: string;
  signer_name: string;
  signer_position: string;
  stamp_path: string | null;
  signature_path: string | null;
};

/**
 * PDF выданной справки. assets — клиент, которому видны печать и подпись
 * (сервер — секретным ключом), logoPath — логотип учреждения (branding).
 */
export async function certificatePdf(
  row: IssuedCertificate,
  assets: SupabaseClient,
  logoPath: string | null,
) {
  const [stamp, signature, logo] = await Promise.all([
    storageBytes(assets, "certificate-assets", row.stamp_path),
    storageBytes(assets, "certificate-assets", row.signature_path),
    storageBytes(assets, "branding", logoPath),
  ]);
  const link = verifyLink(row.code, SITE_URL);
  return buildCertificatePdf({
    institution: row.fields.institution,
    logo: imageOf(logo),
    number: row.number,
    date: row.fields.date,
    text: renderCertificateText(row.template, row.fields),
    signerName: row.signer_name,
    signerPosition: row.signer_position,
    stamp: pngOnly(stamp),
    signature: pngOnly(signature),
    verify: { ...link, code: row.code },
    issuedAt: new Date(row.issued_at),
    fonts: await certificateFonts(),
  });
}
