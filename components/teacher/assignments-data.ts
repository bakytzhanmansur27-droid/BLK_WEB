import {
  byNewest,
  formatClock,
  formatShortDate,
  studentName,
  type Database,
  type MaterialCategory,
  type SubmissionStatus,
} from "@/lib/data";

export {
  fileExtension,
  formatSize,
  MATERIAL_CATEGORIES,
  type MaterialCategory,
  type SubmissionStatus,
} from "@/lib/data";

export const ACCEPTED_MATERIALS = [
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
  ".xls",
  ".xlsx",
  ".zip",
  ".txt",
];
export const MAX_MATERIAL_MB = 25;

/** Значение селекта «для группы», когда материал общий. */
export const ALL_GROUPS = "Все группы";

/** Материал в списке: из базы или загружаемый прямо сейчас. */
export type MaterialView = {
  id: string;
  name: string;
  size: number;
  category: MaterialCategory;
  group: string;
  date: string;
  /** 0–100 во время загрузки, null — загружен. */
  progress: number | null;
  /** null — ещё загружается */
  storagePath: string | null;
  /** Задание, к которому прикреплён файл (название) */
  assignment: string | null;
};

/** Сдача с подставленными ФИО студента и заданием. */
export type SubmissionView = {
  id: string;
  studentId: string;
  student: string;
  group: string;
  assignment: string;
  file: string;
  size: number;
  submittedAt: string;
  late: boolean;
  status: SubmissionStatus;
  grade: number | null;
  comment: string;
  storagePath: string;
};

/** «28 сент., 21:14» */
export const formatDateTime = (iso: string) =>
  `${formatShortDate(iso)}, ${formatClock(iso)}`;

export function materialViews(db: Database, teacherId: string): MaterialView[] {
  return db.materials
    .filter((m) => m.teacherId === teacherId)
    .sort(byNewest((m) => m.createdAt))
    .map((m) => ({
      id: m.id,
      name: m.name,
      size: m.size,
      category: m.category,
      group: m.group ?? ALL_GROUPS,
      date: formatShortDate(m.createdAt),
      progress: null,
      storagePath: m.storagePath,
      assignment:
        db.assignments.find((a) => a.id === m.assignmentId)?.title ?? null,
    }));
}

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
          submittedAt: formatDateTime(s.submittedAt),
          late: Date.parse(s.submittedAt) > Date.parse(a.deadline),
          status: s.status,
          grade: s.grade,
          comment: s.feedback,
          storagePath: s.storagePath,
        },
      ];
    });
}
