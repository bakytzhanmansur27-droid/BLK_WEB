import {
  compareGroupCodes,
  FILE_MAX_MB,
  FILE_TYPES,
  byNewest,
  formatClock,
  formatShortDate,
  groupRoster,
  studentName,
  subjectName,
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

/** Типы и предел — общие с бакетом materials (lib/data/files.ts). */
export const ACCEPTED_MATERIALS = Object.keys(FILE_TYPES.material);
export const MAX_MATERIAL_MB = FILE_MAX_MB.material;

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

/** Задание преподавателя в списке «Мои задания». */
export type AssignmentView = {
  id: string;
  group: string;
  subject: string;
  title: string;
  /** «28 сент., 23:59» */
  deadline: string;
  deadlineAt: string;
  maxScore: number;
  /** Активных студентов в группе */
  students: number;
  /** Сдали (без возвращённых на доработку) */
  submitted: number;
  toReview: number;
  graded: number;
  /** Все строки сдач, включая возвращённые — удалятся с заданием */
  all: number;
  /** Прикреплённые файлы */
  files: number;
};

/** Мои задания: по группам, внутри — ближайший срок сверху. */
export function assignmentViews(
  db: Database,
  teacherId: string,
): AssignmentView[] {
  return db.assignments
    .filter((a) => a.teacherId === teacherId)
    .sort(
      (a, b) =>
        compareGroupCodes(a.group, b.group) ||
        Date.parse(b.deadline) - Date.parse(a.deadline),
    )
    .map((a) => {
      const subs = db.submissions.filter((s) => s.assignmentId === a.id);
      const count = (status: SubmissionStatus) =>
        subs.filter((s) => s.status === status).length;
      return {
        id: a.id,
        group: a.group,
        subject: subjectName(db, a.subjectId),
        title: a.title,
        deadline: formatDateTime(a.deadline),
        deadlineAt: a.deadline,
        maxScore: a.maxScore,
        students: groupRoster(db, a.group).length,
        submitted: subs.length - count("На доработке"),
        toReview: count("На проверке"),
        graded: count("Проверено"),
        all: subs.length,
        files: db.materials.filter((m) => m.assignmentId === a.id).length,
      };
    });
}
