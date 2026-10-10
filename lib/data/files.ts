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

/** Прогресс загрузки 0–100. */
export type OnProgress = (percent: number) => void;

/** «842 КБ», «5,2 МБ» */
export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;
}
