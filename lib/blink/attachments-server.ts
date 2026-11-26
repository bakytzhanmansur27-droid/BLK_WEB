import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { docxText } from "@/lib/ai/docx-text";
import { logError } from "@/lib/supabase/errors";
import { tr } from "@/lib/i18n";
import {
  BLINK_ATTACH_BUCKET,
  BLINK_ATTACH_DAYS,
  BLINK_ATTACH_MAX_BYTES,
  BLINK_ATTACH_TEXT_MAX,
  BLINK_INLINE_MAX_BYTES,
  attachmentMimeOfPath,
  attachmentName,
  isImageMime,
  sniffAttachment,
} from "./attachments";

/**
 * Вложения Blink на сервере: файлы скачиваются под сессией пользователя
 * (RLS бакета — только свои), тип — по содержимому и должен совпасть с
 * расширением пути (его ставит браузер по тому же sniffAttachment). Фото и
 * PDF — inline-данные для Gemini, TXT и DOCX — текст.
 */

/** Отказ по файлу: текст — для экрана, status — для ответа маршрута. */
export class AttachmentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type BlinkInlineFile = { mimeType: string; data: string };

export type LoadedAttachments = {
  /** Фото и PDF — Gemini inlineData */
  inline: BlinkInlineFile[];
  /** Текст TXT и DOCX */
  texts: { name: string; text: string }[];
  /** Все файлы по порядку: имя и вид — для промпта */
  files: { name: string; kind: "image" | "pdf" | "text" }[];
};

/** Распакованный document.xml DOCX — не больше (zip-бомба). */
const DOCX_XML_MAX = 8 * 1024 * 1024;

const tidy = (text: string) =>
  text
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const unsupported = () =>
  new AttachmentError(tr("common.blink_attach.unsupported"), 415);

export async function loadAttachments(
  supabase: SupabaseClient,
  list: { path: string; name: string }[],
): Promise<LoadedAttachments> {
  const blobs = await Promise.all(
    list.map((f) => supabase.storage.from(BLINK_ATTACH_BUCKET).download(f.path)),
  );
  const out: LoadedAttachments = { inline: [], texts: [], files: [] };
  let inlineBytes = 0;
  let textChars = 0;
  for (const [i, { data, error }] of blobs.entries()) {
    if (error || !data) {
      // Нет файла (удалён после 7 дней, чужой путь — RLS) — понятный текст
      logError("blink: attachment download", error);
      throw new AttachmentError(tr("common.blink_attach.missing"), 404);
    }
    if (data.size > BLINK_ATTACH_MAX_BYTES)
      throw new AttachmentError(
        tr("common.blink_attach.too_big", { max: 10 }),
        413,
      );
    const bytes = new Uint8Array(await data.arrayBuffer());
    const path = list[i].path;
    const name = attachmentName(list[i].name);
    const mime = sniffAttachment(bytes, path);
    if (!mime || mime === "image/heic" || mime !== attachmentMimeOfPath(path))
      throw unsupported();

    if (isImageMime(mime) || mime === "application/pdf") {
      inlineBytes += bytes.length;
      if (inlineBytes > BLINK_INLINE_MAX_BYTES)
        throw new AttachmentError(tr("common.blink_attach.total_too_big"), 413);
      out.inline.push({
        mimeType: mime,
        data: Buffer.from(bytes).toString("base64"),
      });
      out.files.push({ name, kind: isImageMime(mime) ? "image" : "pdf" });
      continue;
    }

    let text: string | null;
    if (mime === "text/plain") {
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw unsupported();
      }
    } else {
      // DOCX: ZIP с word/document.xml — иначе это не документ Word
      text = await docxText(bytes, DOCX_XML_MAX).catch(() => null);
      if (text === null) throw unsupported();
    }
    const left = Math.max(0, BLINK_ATTACH_TEXT_MAX - textChars);
    const clean = tidy(text).slice(0, left);
    textChars += clean.length;
    out.texts.push({ name, text: clean });
    out.files.push({ name, kind: "text" });
  }
  return out;
}

/**
 * Файлы владельца старше BLINK_ATTACH_DAYS — удалить (история чата живёт
 * столько же). Под его сессией: list и remove видят только свою папку.
 * Ошибка не мешает ответу — только в лог.
 */
export async function removeOldAttachments(
  supabase: SupabaseClient,
  institutionId: string,
  uid: string,
  now = Date.now(),
) {
  const folder = `${institutionId}/${uid}`;
  const { data, error } = await supabase.storage
    .from(BLINK_ATTACH_BUCKET)
    .list(folder, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
  if (error) {
    logError("blink: attachments list", error);
    return;
  }
  const from = now - BLINK_ATTACH_DAYS * 86_400_000;
  const old = (data ?? [])
    .filter((f) => f.id && f.created_at && Date.parse(f.created_at) < from)
    .map((f) => `${folder}/${f.name}`);
  if (!old.length) return;
  const { error: removeError } = await supabase.storage
    .from(BLINK_ATTACH_BUCKET)
    .remove(old);
  if (removeError) logError("blink: attachments remove", removeError);
}
