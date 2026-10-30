/**
 * Справки из браузера: шаблон и печать/подпись (админ), выдача и список
 * своих (студент), журнал и аннулирование (админ). Только Supabase и мимо
 * снимка базы (DataApi): справки — реестр, кабинетам они нужны по запросу.
 * Права проверяет база (RLS, миграция 20261111120100_certificates).
 */
import { DataError } from "@/lib/data/api";
import { SIGNED_URL_TTL_SEC } from "@/lib/data/files";
import { SchemaPendingError, toDataError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import {
  assetError,
  certificateFileName,
  CERTIFICATE_ASSET_TYPE,
  type CertificateFields,
} from "./template";

export type CertificateTemplate = {
  body: string;
  signerName: string;
  signerPosition: string;
  stampPath: string | null;
  signaturePath: string | null;
  updatedAt: string | null;
};

export type CertificateStatus = "valid" | "revoked";

export type CertificateRecord = {
  id: string;
  number: string;
  issuedAt: string;
  status: CertificateStatus;
  studentId: string | null;
  studentName: string;
  group: string | null;
  storagePath: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
};

type CertificateRow = {
  id: string;
  number: string;
  issued_at: string;
  status: CertificateStatus;
  student_id: string | null;
  student_name: string;
  group_id: string | null;
  storage_path: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
};

const CERTIFICATE_COLUMNS =
  "id, number, issued_at, status, student_id, student_name, group_id, storage_path, revoked_at, revoke_reason";

const mapCertificate = (r: CertificateRow): CertificateRecord => ({
  id: r.id,
  number: r.number,
  issuedAt: r.issued_at,
  status: r.status,
  studentId: r.student_id,
  studentName: r.student_name,
  group: r.group_id,
  storagePath: r.storage_path,
  revokedAt: r.revoked_at,
  revokeReason: r.revoke_reason,
});

/** Ошибка базы → DataError: тексты триггеров справок — как есть (по-русски). */
function dataError(e: unknown) {
  const { message = "", code = "" } =
    (e as { message?: string; code?: string } | null) ?? {};
  // Нет функции (certificates_configured): код выкатили раньше миграции
  if (code === "PGRST202" || code === "42883") return new SchemaPendingError();
  return /[а-яё]/i.test(message) && !/row-level security/i.test(message)
    ? new DataError(message)
    : toDataError(e);
}

async function run<T>(
  query: PromiseLike<{ data: T | null; error: unknown }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw dataError(error);
  return data as T;
}

/** Ответ маршрута /api/*: JSON или ошибка с текстом сервера. */
async function route<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { cache: "no-store", ...init });
  } catch {
    throw new DataError("Нет соединения с сервером");
  }
  const body = (await res.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!res.ok || !body)
    throw new DataError(body?.error ?? `Сервер ответил ${res.status}`);
  return body as T;
}

const client = () => createClient();

export const certificatesApi = {
  // ---------- Шаблон (админ)
  async template(): Promise<CertificateTemplate | null> {
    const row = await run(
      client()
        .from("certificate_templates")
        .select(
          "body, signer_name, signer_position, stamp_path, signature_path, updated_at",
        )
        .maybeSingle(),
    );
    if (!row) return null;
    const r = row as Record<string, string | null>;
    return {
      body: r.body ?? "",
      signerName: r.signer_name ?? "",
      signerPosition: r.signer_position ?? "",
      stampPath: r.stamp_path,
      signaturePath: r.signature_path,
      updatedAt: r.updated_at,
    };
  },

  /** Сохранить шаблон учреждения (строка — одна на учреждение). */
  async saveTemplate(t: Omit<CertificateTemplate, "updatedAt">) {
    await run(
      client().from("certificate_templates").upsert(
        {
          body: t.body.trim(),
          signer_name: t.signerName.trim(),
          signer_position: t.signerPosition.trim(),
          stamp_path: t.stampPath,
          signature_path: t.signaturePath,
        },
        { onConflict: "institution_id" },
      ),
    );
  },

  /** Печать или подпись: PNG до 1 МБ в {institution_id}/<uuid>.png. */
  async uploadAsset(file: File): Promise<string> {
    const invalid = assetError(file);
    if (invalid) throw new DataError(invalid);
    const institution = await run<string>(client().rpc("current_institution"));
    const path = `${institution}/${crypto.randomUUID()}.png`;
    const { error } = await client()
      .storage.from("certificate-assets")
      .upload(path, file, { contentType: CERTIFICATE_ASSET_TYPE });
    if (error) throw dataError(error);
    return path;
  },

  async removeAsset(path: string) {
    await client().storage.from("certificate-assets").remove([path]);
  },

  /** Временная ссылка на печать или подпись — для предпросмотра. */
  async assetUrl(path: string) {
    const { data, error } = await client()
      .storage.from("certificate-assets")
      .createSignedUrl(path, SIGNED_URL_TTL_SEC.avatar);
    if (error || !data) throw dataError(error);
    return data.signedUrl;
  },

  /** PDF-образец по черновику шаблона (ничего не сохраняет). */
  async preview(
    t: Omit<CertificateTemplate, "updatedAt">,
    fields: CertificateFields,
  ): Promise<Blob> {
    let res: Response;
    try {
      res = await fetch("/api/admin/certificates/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template: t, fields }),
      });
    } catch {
      throw new DataError("Нет соединения с сервером");
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new DataError(body?.error ?? `Сервер ответил ${res.status}`);
    }
    return res.blob();
  },

  // ---------- Студент
  /** Настроены ли справки в учреждении (шаблон сохранён). */
  async configured(): Promise<boolean> {
    return (
      (await run<boolean>(client().rpc("certificates_configured"))) === true
    );
  },

  /** Свои справки (RLS) или — админу — все справки учреждения, новые сверху. */
  async list(): Promise<CertificateRecord[]> {
    const rows = await run<CertificateRow[]>(
      client()
        .from("certificates")
        .select(CERTIFICATE_COLUMNS)
        .order("issued_at", { ascending: false })
        .limit(5000),
    );
    return rows.map(mapCertificate);
  },

  /** Получить справку: номер, данные и PDF ставит сервер (POST /api/certificates). */
  async issue(): Promise<CertificateRecord> {
    const { certificate } = await route<{ certificate: CertificateRow }>(
      "/api/certificates",
      { method: "POST" },
    );
    return mapCertificate(certificate);
  },

  /** Скачать PDF справки (временная ссылка с именем файла). */
  async download(c: Pick<CertificateRecord, "number" | "storagePath">) {
    if (!c.storagePath) throw new DataError("Файл справки недоступен");
    const { data, error } = await client()
      .storage.from("certificates")
      .createSignedUrl(c.storagePath, SIGNED_URL_TTL_SEC.download, {
        download: certificateFileName(c.number),
      });
    if (error || !data) throw dataError(error);
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.rel = "noopener";
    a.click();
  },

  // ---------- Админ: журнал
  async revoke(id: string, reason: string) {
    const updated = await run<{ id: string }[]>(
      client()
        .from("certificates")
        .update({ status: "revoked", revoke_reason: reason.trim() })
        .eq("id", id)
        .select("id"),
    );
    if (!updated.length) throw new DataError("Справка не найдена");
  },
};

/** Таблиц справок ещё нет в базе (код раньше миграции). */
export const isSchemaPending = (e: unknown) => e instanceof SchemaPendingError;
