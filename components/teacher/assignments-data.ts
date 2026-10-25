import {
  FILE_MAX_MB,
  FILE_TYPES,
  byNewest,
  formatClock,
  formatShortDate,
  studentName,
  type Database,
  type SubmissionStatus,
} from "@/lib/data";

export { fileExtension, formatSize, type SubmissionStatus } from "@/lib/data";

/** Типы и предел — общие с бакетом materials (lib/data/files.ts). */
export const ACCEPTED_MATERIALS = Object.keys(FILE_TYPES.material);
export const MAX_MATERIAL_MB = FILE_MAX_MB.material;

/** Сдача с подставленными ФИО студента и заданием. */
export type SubmissionView = {
  id: string;
  studentId: string;
  student: string;
  group: string;
  assignment: string;
  /** Файл сдачи; null — только текст */
  file: string | null;
  size: number | null;
  /** Текстовый ответ; "" — без текста */
  answer: string;
  submittedAt: string;
  late: boolean;
  status: SubmissionStatus;
  grade: number | null;
  /** Максимальный балл задания */
  maxScore: number;
  comment: string;
  storagePath: string | null;
};

/** «28 сент., 21:14» */
export const formatDateTime = (iso: string) =>
  `${formatShortDate(iso)}, ${formatClock(iso)}`;

/** Сдачи по заданиям преподавателя, новые сверху. */
export function submissionViews(
  db: Database,
  teacherId: string,
): SubmissionView[] {
  return [...db.submissions]
    .sort(byNewest((s) => s.submittedAt))
    .flatMap((s) => {
      const a = db.assignments.find((x) => x.id === s.assignmentId);
      if (!a || a.teacherId !== teacherId) return [];
      return [
        {
          id: s.id,
          studentId: s.studentId,
          student: studentName(db, s.studentId),
          group: a.group,
          assignment: a.title,
          file: s.fileName,
          size: s.size,
          answer: s.answer,
          submittedAt: formatDateTime(s.submittedAt),
          late: Date.parse(s.submittedAt) > Date.parse(a.deadline),
          status: s.status,
          grade: s.grade,
          maxScore: a.maxScore,
          comment: s.feedback,
          storagePath: s.storagePath,
        },
      ];
    });
}
