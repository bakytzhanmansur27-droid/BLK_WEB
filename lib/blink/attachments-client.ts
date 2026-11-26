/**
 * Вложения Blink в браузере: проверка и подготовка файла, загрузка в свою
 * папку бакета blink-attachments (подписанная ссылка + XHR — ради прогресса,
 * как чеки оплаты), временные ссылки для показа, удаление.
 *
 * Фото HEIC (iPhone) переводится в JPEG, крупные фото уменьшаются до
 * BLINK_IMAGE_MAX_SIDE: в Gemini они уходят inline, лишние мегабайты только
 * замедляют ответ. Не вышло открыть HEIC (браузер его не знает) — понятная
 * ошибка, без новой библиотеки.
 */
import { createClient } from "@/lib/supabase/client";
import { SUPABASE_PUBLISHABLE_KEY } from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";
import {
  BLINK_ATTACH_BUCKET,
  BLINK_ATTACH_EXT,
  BLINK_ATTACH_MAX_BYTES,
  BLINK_ATTACH_MAX_MB,
  BLINK_IMAGE_MAX_SIDE,
  attachmentName,
  blinkAttachmentPath,
  isImageMime,
  sniffAttachment,
  type BlinkAttachment,
  type BlinkAttachmentMime,
} from "./attachments";

/** Файл не принят: текст — для тоста. */
export class AttachError extends Error {}

export type PreparedFile = {
  blob: Blob;
  name: string;
  mime: BlinkAttachmentMime;
};

/** Фото тяжелее — уменьшается (и PNG-скриншоты), меньше — как есть. */
const IMAGE_REENCODE_BYTES = 3 * 1024 * 1024;
const JPEG_QUALITY = 0.86;
/** Временная ссылка для показа — коротко, переспросим при необходимости. */
const URL_TTL_SEC = 300;

export const tooBigText = () =>
  tr("common.blink_attach.too_big", { max: BLINK_ATTACH_MAX_MB });
export const unsupportedText = () => tr("common.blink_attach.unsupported");

async function decodeImage(file: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // Safari старше — через <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function toJpeg(file: Blob): Promise<Blob> {
  const image = await decodeImage(file);
  const scale = Math.min(
    1,
    BLINK_IMAGE_MAX_SIDE / Math.max(image.width, image.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  // Прозрачный PNG — на белом, а не на чёрном
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  if ("close" in image && typeof image.close === "function") image.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  if (!blob) throw new Error("no blob");
  return blob;
}

const withExt = (name: string, ext: string) =>
  `${name.replace(/\.[^.]*$/, "") || "photo"}.${ext}`;

/**
 * Проверить и подготовить файл: размер, тип по содержимому, HEIC → JPEG,
 * крупное фото — уменьшить. Ошибка — AttachError с текстом для экрана.
 */
export async function prepareAttachment(file: File): Promise<PreparedFile> {
  if (file.size > BLINK_ATTACH_MAX_BYTES) throw new AttachError(tooBigText());
  if (file.size === 0) throw new AttachError(unsupportedText());
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const sniffed = sniffAttachment(head, file.name);
  if (!sniffed) throw new AttachError(unsupportedText());
  const name = attachmentName(file.name);

  if (sniffed === "image/heic") {
    try {
      const blob = await toJpeg(file);
      return { blob, name: withExt(name, "jpg"), mime: "image/jpeg" };
    } catch {
      throw new AttachError(tr("common.blink_attach.heic_failed"));
    }
  }
  if (isImageMime(sniffed) && file.size > IMAGE_REENCODE_BYTES) {
    try {
      const blob = await toJpeg(file);
      if (blob.size < file.size)
        return { blob, name: withExt(name, "jpg"), mime: "image/jpeg" };
    } catch {
      // Не открылось — отправим как есть (сервер проверит сам)
    }
  }
  return { blob: file, name, mime: sniffed };
}

const client = () => createClient();

/** Загрузить подготовленный файл в свою папку. */
export async function uploadAttachment(
  owner: { uid: string; institutionId: string },
  file: PreparedFile,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<BlinkAttachment> {
  const path = blinkAttachmentPath(
    owner.institutionId,
    owner.uid,
    crypto.randomUUID(),
    file.mime,
  );
  const failed = () => new AttachError(tr("common.blink_attach.upload_failed"));
  const { data, error } = await client()
    .storage.from(BLINK_ATTACH_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) throw failed();
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", data.signedUrl);
    if (SUPABASE_PUBLISHABLE_KEY)
      xhr.setRequestHeader("apikey", SUPABASE_PUBLISHABLE_KEY);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress?.(Math.min(99, (e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(failed());
    xhr.onerror = () => reject(failed());
    xhr.onabort = () => reject(new DOMException("aborted", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append(
      "",
      new File([file.blob], `${file.name}`, { type: file.mime }),
    );
    xhr.send(body);
  });
  onProgress?.(100);
  return {
    path,
    name: file.name,
    size: file.blob.size,
    mime: file.mime,
  };
}

const urls = new Map<string, { url: string; until: number }>();

/** Временная ссылка на своё вложение (кеш — до истечения срока). */
export async function attachmentUrl(
  path: string,
  download?: string,
): Promise<string | null> {
  const key = download ? `${path}#${download}` : path;
  const cached = urls.get(key);
  if (cached && cached.until > Date.now()) return cached.url;
  const { data, error } = await client()
    .storage.from(BLINK_ATTACH_BUCKET)
    .createSignedUrl(path, URL_TTL_SEC, download ? { download } : undefined);
  if (error || !data) return null;
  urls.set(key, { url: data.signedUrl, until: Date.now() + (URL_TTL_SEC - 30) * 1000 });
  return data.signedUrl;
}

/** Удалить свои файлы (убрали из сообщения, «Очистить чат»); ошибка — молча. */
export async function removeAttachments(paths: string[]) {
  if (!paths.length) return;
  try {
    await client().storage.from(BLINK_ATTACH_BUCKET).remove(paths);
  } catch {
    // Останутся до очистки на сервере (BLINK_ATTACH_DAYS)
  }
}

export const attachmentExt = (mime: BlinkAttachmentMime) =>
  BLINK_ATTACH_EXT[mime].toUpperCase();
