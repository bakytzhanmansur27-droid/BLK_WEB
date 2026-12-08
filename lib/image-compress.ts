/**
 * Сжатие фото фона в браузере (Настройки → «Фоны» → «Своё фото»): до
 * PHOTO_MAX_SIDE по длинной стороне, WebP (или JPEG, если браузер WebP не
 * кодирует) с качеством ~0.82, цель — не больше PHOTO_TARGET_BYTES. Поворот
 * по EXIF применяет сам браузер (createImageBitmap с imageOrientation:
 * "from-image", у <img> — image-orientation: from-image по умолчанию).
 */

/** Входной файл — до 15 МБ. */
export const PHOTO_INPUT_MAX_BYTES = 15 * 1024 * 1024;
/** Цель после сжатия. */
export const PHOTO_TARGET_BYTES = 400 * 1024;
/** Потолок бакета student-backgrounds (миграция). */
export const PHOTO_BUCKET_MAX_BYTES = 1024 * 1024;
export const PHOTO_MAX_SIDE = 1920;
export const PHOTO_QUALITY = 0.82;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const EXTENSIONS = /\.(jpe?g|png|webp)$/i;

export type PhotoError = "type" | "size" | "decode";

/** Проверка до чтения файла: тип (jpg / png / webp) и размер. */
export function photoInputError(file: {
  type: string;
  name: string;
  size: number;
}): PhotoError | null {
  const typeOk =
    (PHOTO_TYPES as readonly string[]).includes(file.type) ||
    (!file.type && EXTENSIONS.test(file.name));
  if (!typeOk) return "type";
  if (file.size > PHOTO_INPUT_MAX_BYTES) return "size";
  return null;
}

/** Размер после вписывания в квадрат side × side (не увеличиваем). */
export function fitSize(width: number, height: number, side = PHOTO_MAX_SIDE) {
  const scale = Math.min(1, side / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Шаги, пока файл больше цели: сначала качество, потом сторона. Первый шаг —
 * обычное качество и полный размер.
 */
export const COMPRESS_STEPS: { side: number; quality: number }[] = [
  { side: PHOTO_MAX_SIDE, quality: PHOTO_QUALITY },
  { side: PHOTO_MAX_SIDE, quality: 0.72 },
  { side: 1600, quality: 0.72 },
  { side: 1440, quality: 0.66 },
  { side: 1280, quality: 0.6 },
];

type Decoded = { source: CanvasImageSource; width: number; height: number; close?: () => void };

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Старый Safari не знает опций — ниже через <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, quality),
  );
}

export type CompressedPhoto = {
  blob: Blob;
  ext: "webp" | "jpg";
  width: number;
  height: number;
};

/**
 * Сжать фото. Ошибка — PhotoError ("decode": файл не открылся). Результат
 * больше потолка бакета не бывает: последний шаг — 1280 px.
 */
export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  let decoded: Decoded;
  try {
    decoded = await decode(file);
  } catch {
    throw "decode" satisfies PhotoError;
  }
  try {
    let type: "image/webp" | "image/jpeg" = "image/webp";
    let best: CompressedPhoto | null = null;
    for (const step of COMPRESS_STEPS) {
      const size = fitSize(decoded.width, decoded.height, step.side);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw "decode" satisfies PhotoError;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(decoded.source, 0, 0, size.width, size.height);
      let blob = await toBlob(canvas, type, step.quality);
      // Браузер не кодирует WebP (отдаёт PNG или null) — дальше JPEG
      if (type === "image/webp" && blob?.type !== "image/webp") {
        type = "image/jpeg";
        blob = await toBlob(canvas, type, step.quality);
      }
      if (!blob) throw "decode" satisfies PhotoError;
      best = {
        blob,
        ext: type === "image/webp" ? "webp" : "jpg",
        ...size,
      };
      if (blob.size <= PHOTO_TARGET_BYTES) break;
    }
    if (!best || best.blob.size > PHOTO_BUCKET_MAX_BYTES)
      throw "size" satisfies PhotoError;
    return best;
  } finally {
    decoded.close?.();
  }
}
