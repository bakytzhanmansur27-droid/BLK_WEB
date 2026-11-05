/**
 * Справки из браузера: шаблон и печать/подпись (админ), выдача и список
 * своих (студент), журнал и аннулирование (админ). Только Supabase и мимо
 * снимка базы (DataApi): справки — реестр, кабинетам они нужны по запросу.
 * Права проверяет база (RLS, миграция 20261111120100_certificates).
 */
import { DataError } from "@/lib/data/api";
import { almatyDate } from "@/lib/data/calendar";
import { SIGNED_URL_TTL_SEC } from "@/lib/data/files";
import {
  PAGE_SIZE_DEFAULT,
  readAllPages,
  type Page,
} from "@/lib/data/pagination";
import { SchemaPendingError, toDataError } from "@/lib/data/supabase";
import { createClient } from "@/lib/supabase/client";
import {
  assetError,
  certificateFileName,
  CERTIFICATE_ASSET_TYPE,
  type CertificateFields,
} from "./template";
import {
  CERTIFICATE_COLUMNS,
  certificateRange,
  mapCertificate,
  type CertificateFilter,
  type CertificateRecord,
  type CertificateRow,
  type CertificateStatus,
} from "./list";
import { tr } from "@/lib/i18n";

export type CertificateTemplate = {
  body: string;
  signerName: string;
  signerPosition: string;
  stampPath: string | null;
  signaturePath: string | null;
  updatedAt: string | null;
};

export type { CertificateRecord, CertificateStatus };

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
    throw new DataError(tr("errors.supabase.net_soedineniya_s_serverom"));
  }
  const body = (await res.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!res.ok || !body)
    throw new DataError(body?.error ?? tr("errors.payments_api.server_otvetil", { status: res.status }));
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
      throw new DataError(tr("errors.supabase.net_soedineniya_s_serverom"));
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new DataError(body?.error ?? tr("errors.payments_api.server_otvetil", { status: res.status }));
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

  /** Свои справки (RLS): студенту, не больше 10 в день. Админу — page(). */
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
    if (!c.storagePath) throw new DataError(tr("errors.client.fayl_spravki_nedostupen"));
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
  /** Страница журнала: поиск и фильтры — на сервере. */
  page(filter: CertificateFilter, page: number) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE_DEFAULT),
    });
    if (filter.query) params.set("q", filter.query);
    if (filter.status) params.set("status", filter.status);
    if (filter.group) params.set("group", filter.group);
    if (filter.year) params.set("year", String(filter.year));
    return route<Page<CertificateRecord>>(`/api/admin/certificates?${params}`);
  },

  /** Всё, что подходит под фильтры, — пакетами: для «Скачать Excel». */
  async exportRows(filter: CertificateFilter): Promise<CertificateRecord[]> {
    const rows = await readAllPages<CertificateRow>((from, to) =>
      certificateRange(
        client().from("certificates").select(CERTIFICATE_COLUMNS),
        filter,
        from,
        to,
      ),
    ).catch((e: unknown) => {
      throw dataError(e);
    });
    return rows.map(mapCertificate);
  },

  /** Шапка журнала: выдано, аннулировано, годы выдачи (новые первыми). */
  async journalStats() {
    const head = () =>
      client()
        .from("certificates")
        .select("id", { count: "exact", head: true });
    const [all, revoked, first] = await Promise.all([
      head(),
      head().eq("status", "revoked"),
      client()
        .from("certificates")
        .select("issued_at")
        .order("issued_at")
        .limit(1)
        .maybeSingle(),
    ]);
    const error = all.error ?? revoked.error ?? first.error;
    if (error) throw dataError(error);
    const yearOf = (d: Date) => Number(almatyDate(d.toISOString()).slice(0, 4));
    const last = yearOf(new Date());
    const from = first.data ? yearOf(new Date(first.data.issued_at)) : last;
    return {
      issued: all.count ?? 0,
      revoked: revoked.count ?? 0,
      years: Array.from({ length: last - from + 1 }, (_, i) => last - i),
    };
  },

  async revoke(id: string, reason: string) {
    const updated = await run<{ id: string }[]>(
      client()
        .from("certificates")
        .update({ status: "revoked", revoke_reason: reason.trim() })
        .eq("id", id)
        .select("id"),
    );
    if (!updated.length) throw new DataError(tr("common.route.spravka_ne_naydena"));
  },
};

/** Таблиц справок ещё нет в базе (код раньше миграции). */
export const isSchemaPending = (e: unknown) => e instanceof SchemaPendingError;
