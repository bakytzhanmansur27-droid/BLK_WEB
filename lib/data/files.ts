import { tr } from "@/lib/i18n";

/** Файлы в Storage: пути объектов и проверки. */

export function fileExtension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot).toLowerCase();
}

/**
 * Ключи Storage не допускают кириллицу, поэтому объект называется по id,
 * а исходное имя хранится в таблице (materials.name, submissions.file_name).
 * Материал — в папке учреждения и преподавателя: {institution_id}/{teacher_id}/…
 * (коды преподавателей в разных учреждениях совпадают). Без учреждения (демо) —
 * {teacher_id}/…, как до мультиарендности.
 */
export const materialPath = (
  institutionId: string | null,
  teacherId: string,
  id: string,
  name: string,
) =>
  `${institutionId ? `${institutionId}/` : ""}${teacherId}/${id}${fileExtension(name)}`;

export const submissionPath = (
  assignmentId: string,
  studentId: string,
  id: string,
  name: string,
) => `${assignmentId}/${studentId}/${id}${fileExtension(name)}`;

export type FileKind = "material" | "submission";
export const BUCKETS: Record<FileKind, string> = {
  material: "materials",
  submission: "submissions",
};

/**
 * Допустимые файлы: расширение → MIME, с которым файл уходит в Storage.
 * Тип ставит клиент по расширению (браузеры для .py/.ipynb шлют пустой), а
 * бакет принимает только эти типы — миграция 20261030120000_security_storage
 * (allowed_mime_types, file_size_limit). Меняешь здесь — поменяй и там.
 */
export const FILE_TYPES: Record<FileKind, Record<string, string>> = {
  material: {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx":
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx":
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xls": "application/vnd.ms-excel",
    ".xlsx":
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".zip": "application/zip",
    ".txt": "text/plain",
  },
  submission: {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx":
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".zip": "application/zip",
    ".py": "text/x-python",
    ".cpp": "text/x-c++src",
    ".java": "text/x-java",
    ".ipynb": "application/x-ipynb+json",
    ".sql": "application/sql",
    ".txt": "text/plain",
  },
};

/**
 * Предел размера файла, МБ (= file_size_limit бакета, миграция
 * 20261108120000_modules; на Supabase Free — 50 МБ на файл, 1 ГБ всего).
 */
export const FILE_MAX_MB: Record<FileKind, number> = {
  material: 15,
  submission: 5,
};

/**
 * Квота хранилища учреждения по умолчанию, МБ (institutions.storage_quota_mb,
 * меняет разработчик в /dev → «Учреждения»). Новый файл сверх квоты база не
 * примет (storage_limits()); ещё одна запись на тот же файл места не занимает.
 */
export const STORAGE_QUOTA_DEFAULT_MB = 600;

/** MIME файла для Storage по расширению; null — такой файл не принимаем. */
export function storageContentType(kind: FileKind, name: string) {
  return FILE_TYPES[kind][fileExtension(name)] ?? null;
}

/** Временные ссылки на файлы Storage — не дольше часа. */
export const SIGNED_URL_TTL_SEC = {
  download: 300,
  avatar: 3600,
} as const;

/** Прогресс загрузки 0–100. */
export type OnProgress = (percent: number) => void;

/** «842 КБ», «5,2 МБ» */
export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return tr("errors.files.kb", { max: Math.max(1, Math.round(bytes / 1024)) });
  return tr("errors.files.mb", { replace: (bytes / 1024 / 1024).toFixed(1).replace(".", ",") });
}

/**
 * Имя-код вместо названия: «kfgm66ycbhhz8ukb.pdf», uuid. Так называют файлы
 * мессенджеры и выгрузки; настоящего названия в materials нет.
 */
export function isOpaqueFileName(name: string) {
  const stem = name.replace(/\.[^.]+$/, "");
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(stem)) return true;
  if (!/^[a-z0-9_-]{12,}$/i.test(stem)) return false;
  const letters = stem.replace(/[^a-z]/gi, "");
  const digits = stem.length - letters.length;
  const vowels = letters.replace(/[^aeiouy]/gi, "").length;
  return digits >= 2 && vowels / (letters.length || 1) < 0.25;
}
