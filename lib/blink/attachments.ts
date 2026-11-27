/**
 * Вложения Blink — общее для браузера и сервера: форматы, лимиты, путь в
 * Storage и тип файла по содержимому (не по расширению).
 *
 * Файл грузится прямо в приватный бакет blink-attachments
 * ({institution_id}/{uid}/<uuid>.<ext>, миграция
 * 20261120120000_blink_attachments), в /api/ai/blink уходят только пути.
 * Сервер скачивает их под сессией пользователя (RLS — только свои), ещё раз
 * проверяет тип и размер: фото и PDF — в Gemini как inline-данные, TXT и
 * DOCX — извлечённым текстом.
 */
import { isContinuation } from "./continuation";

export const BLINK_ATTACH_BUCKET = "blink-attachments";
/** Не больше файлов в одном сообщении. */
export const BLINK_ATTACH_MAX = 3;
export const BLINK_ATTACH_MAX_MB = 10;
export const BLINK_ATTACH_MAX_BYTES = BLINK_ATTACH_MAX_MB * 1024 * 1024;
/**
 * Фото и PDF вместе (inline в base64 — плюс треть): запрос к Gemini с
 * inline-данными — до 20 МБ.
 */
export const BLINK_INLINE_MAX_BYTES = 14 * 1024 * 1024;
/** Сколько символов текста файлов (TXT, DOCX) уходит в модель. */
export const BLINK_ATTACH_TEXT_MAX = 20_000;
/** Фото крупнее — уменьшаются в браузере перед загрузкой (JPEG). */
export const BLINK_IMAGE_MAX_SIDE = 2560;
/** Срок хранения файла — как у истории чата (lib/blink/history.ts). */
export const BLINK_ATTACH_DAYS = 7;
/** Имя файла в сообщении и в промпте. */
export const BLINK_ATTACH_NAME_MAX = 120;

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type BlinkAttachmentMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf"
  | "text/plain"
  | typeof DOCX_MIME;

export const BLINK_ATTACH_EXT: Record<BlinkAttachmentMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "txt",
  [DOCX_MIME]: "docx",
};

const MIME_OF_EXT = Object.fromEntries(
  Object.entries(BLINK_ATTACH_EXT).map(([mime, ext]) => [ext, mime]),
) as Record<string, BlinkAttachmentMime>;

/** Вложение в сообщении (история чата на устройстве и тело запроса). */
export type BlinkAttachment = {
  path: string;
  name: string;
  size: number;
  mime: BlinkAttachmentMime;
};

/** Что выбирает «Файл» (фото — отдельные пункты меню). */
export const BLINK_FILE_ACCEPT = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
  ".pdf",
  ".txt",
  ".docx",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
  "text/plain",
  DOCX_MIME,
].join(",");

export const isImageMime = (mime: string) => mime.startsWith("image/");

function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

const startsWith = (b: Uint8Array, bytes: number[], at = 0) =>
  b.length >= at + bytes.length && bytes.every((x, i) => b[at + i] === x);

const ascii = (b: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...b.subarray(from, to));

const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "mif1",
  "msf1",
]);

/** Похоже на текст: UTF-8 без нулевых байтов (неполный символ в конце — не ошибка). */
function looksLikeText(b: Uint8Array) {
  if (b.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(b, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Тип по первым байтам файла (браузеру — первые 4 КБ, серверу — весь файл).
 * Расширение нужно только там, где сигнатуры нет или она общая: TXT
 * (.txt и похоже на текст), DOCX (ZIP и .docx; что внутри документ Word —
 * сервер проверяет отдельно). "image/heic" — фото iPhone: браузер
 * переводит его в JPEG до загрузки, серверу оно не приходит.
 */
export function sniffAttachment(
  bytes: Uint8Array,
  name: string,
): BlinkAttachmentMime | "image/heic" | null {
  const b = bytes;
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP")
    return "image/webp";
  if (b.length >= 12 && ascii(b, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(b, 8, 12)))
    return "image/heic";
  const ext = extensionOf(name);
  if (ext === "docx" && startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return DOCX_MIME;
  if (ext === "txt" && looksLikeText(b)) return "text/plain";
  return null;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Путь в бакете: {institution_id}/{uid}/{uuid}.{ext}. */
export const blinkAttachmentPath = (
  institutionId: string,
  uid: string,
  id: string,
  mime: BlinkAttachmentMime,
) => `${institutionId}/${uid}/${id}.${BLINK_ATTACH_EXT[mime]}`;

/** Путь из своей папки (учреждение и uid — из сессии, не из запроса). */
export function isOwnAttachmentPath(
  path: string,
  institutionId: string | null,
  uid: string,
) {
  if (!institutionId) return false;
  const exts = Object.values(BLINK_ATTACH_EXT).join("|");
  return new RegExp(`^${institutionId}/${uid}/${UUID}\\.(${exts})$`).test(path);
}

/** Тип по расширению пути — каким его загрузили (сервер сверяет с содержимым). */
export const attachmentMimeOfPath = (path: string): BlinkAttachmentMime | null =>
  MIME_OF_EXT[extensionOf(path)] ?? null;

/** Имя для экрана и промпта: без пути, управляющих символов и не длиннее предела. */
export function attachmentName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return (clean || "file").slice(0, BLINK_ATTACH_NAME_MAX);
}

/** Вложение из истории или тела запроса — только нужные поля и правильных типов. */
export function isBlinkAttachment(x: unknown): x is BlinkAttachment {
  const a = x as Partial<BlinkAttachment> | null;
  return (
    !!a &&
    typeof a.path === "string" &&
    typeof a.name === "string" &&
    typeof a.size === "number" &&
    typeof a.mime === "string" &&
    a.mime in BLINK_ATTACH_EXT
  );
}

/**
 * Текст вопроса для истории модели, если сообщение — только файлы: в
 * диалоге у каждого сообщения пользователя должен быть текст.
 */
export const attachmentsLabel = (files: { name: string }[]) =>
  `[${files.map((f) => f.name).join(", ")}]`;

/**
 * Последние вложения диалога (до BLINK_ATTACH_MAX, не старше
 * BLINK_ATTACH_DAYS): ИИ видит их и в следующих вопросах, пока не прикрепят
 * новые или не очистят чат. Файла, которого уже нет в бакете, сервер не
 * найдёт и пропустит.
 */
export function lastAttachments(
  messages: readonly { role: string; at?: number; attachments?: BlinkAttachment[] }[],
  now = Date.now(),
): BlinkAttachment[] {
  const from = now - BLINK_ATTACH_DAYS * 86_400_000;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user" && m.attachments?.length)
      return (m.at ?? 0) >= from ? m.attachments.slice(0, BLINK_ATTACH_MAX) : [];
  }
  return [];
}

/** Вопрос явно про файл или фото: «на картинке», «в методичке», «в PDF», «лаба». */
const ABOUT_FILES =
  /картин|фото|сурет|скрин|изображ|файл|документ|pdf|пдф|методич|лаб|зертхана|тетрад|конспект на|на листе|image|photo|picture|file|document|screenshot|\blab/i;

/** Вопрос явно про файл или фото («на картинке», «в методичке», «лаба»). */
export const aboutFiles = (question: string) => ABOUT_FILES.test(question);

/**
 * Прежние вложения диалога — в запрос, только если вопрос про них: короткое
 * продолжение («подробнее», «ещё») сразу после сообщения с вложениями или явное
 * упоминание файла / фото. Иначе старый файл перебивал разговор: «вот по этим
 * предметам» после карточки пар уходило в модель с давней методичкой.
 */
export function earlierAttachmentsFor(
  question: string,
  messages: readonly { role: string; at?: number; attachments?: BlinkAttachment[] }[],
  now = Date.now(),
): BlinkAttachment[] {
  const files = lastAttachments(messages, now);
  if (!files.length) return [];
  const users = messages.filter((m) => m.role === "user");
  const previous = users[users.length - 1];
  if (previous?.attachments?.length && isContinuation(question)) return files;
  return aboutFiles(question) ? files : [];
}
