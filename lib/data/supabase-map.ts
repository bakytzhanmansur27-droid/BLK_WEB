/**
 * Соответствие таблиц Supabase (supabase/migrations) и типов приложения.
 * Чистые функции без клиента — их проверяет scripts/verify-seed.ts.
 */
import { ATTENDANCE_STATUS_LABEL } from "./attendance";
import { academicYear } from "./calendar";
import {
  ACCENT_IDS,
  DEFAULT_INSTITUTION,
  type AccentId,
  type Institution,
  type InstitutionInput,
} from "./institution";
import { compareGroupCodes } from "./groups";
import { compareSpecialties } from "./specialties";
import { compareModules } from "./modules";
import { dayText, moneyText } from "./payments";
import { DATA_VERSION } from "./version";
import {
  importActivityText,
  peopleLabel,
  scheduleActivityText,
} from "./selectors";
import type { ScheduleImportPayload } from "./schedule-import";
import type {
  ActivityEntry,
  Assignment,
  ControlForm,
  TestKind,
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatus,
  CurriculumItem,
  Database,
  DeanRequest,
  DeliveryStatus,
  Department,
  DocumentType,
  Funding,
  StudyForm,
  Specialty,
  SpecialtyInput,
  SpecialtyLevel,
  Grade,
  Group,
  InboxItem,
  InboxKind,
  InboxTarget,
  Lesson,
  LessonType,
  Material,
  MaterialCategory,
  Module,
  ModuleCheckpoint,
  ModuleInput,
  ModuleVideo,
  Notification,
  NotificationType,
  Room,
  RoomType,
  Student,
  StudentStatus,
  Subject,
  Submission,
  SubmissionStatus,
  Teacher,
  TeacherStatus,
  Test,
  TestKey,
  TestQuestion,
  TestResult,
  TestStatus,
} from "./types";

// ---------- Перечисления: база (англ.) ↔ приложение (рус.)

function invert<K extends string, V extends string>(map: Record<K, V>) {
  return Object.fromEntries(
    Object.entries(map).map(([k, v]) => [v, k]),
  ) as Record<V, K>;
}

export const STUDENT_STATUS_TO_DB = {
  Активен: "active",
  Академ: "academic_leave",
  Отчислен: "expelled",
} as const satisfies Record<StudentStatus, string>;
export const STUDENT_STATUS_FROM_DB = invert(STUDENT_STATUS_TO_DB);

export const FUNDING_TO_DB = {
  Грант: "grant",
  Платное: "paid",
} as const satisfies Record<Funding, string>;
export const FUNDING_FROM_DB = invert(FUNDING_TO_DB);

export const STUDY_FORM_TO_DB = {
  Очная: "full_time",
  Заочная: "part_time",
  Вечерняя: "evening",
  Дистанционная: "distance",
} as const satisfies Record<StudyForm, string>;
export const STUDY_FORM_FROM_DB = invert(STUDY_FORM_TO_DB);

export const CONTROL_FORM_TO_DB = {
  Экзамен: "exam",
  "Дифференцированный зачёт": "diff_credit",
  Зачёт: "credit",
  "Курсовая работа": "coursework",
} as const satisfies Record<ControlForm, string>;
export const CONTROL_FORM_FROM_DB = invert(CONTROL_FORM_TO_DB);

export const TEST_KIND_TO_DB = {
  Обычный: "regular",
  РК1: "rk1",
  РК2: "rk2",
  Экзамен: "exam",
  Сессия: "session",
} as const satisfies Record<TestKind, string>;
export const TEST_KIND_FROM_DB = invert(TEST_KIND_TO_DB);

export const TEACHER_STATUS_TO_DB = {
  Активен: "active",
  "В отпуске": "on_leave",
  Неактивен: "inactive",
} as const satisfies Record<TeacherStatus, string>;
export const TEACHER_STATUS_FROM_DB = invert(TEACHER_STATUS_TO_DB);

export const LESSON_TYPE_TO_DB = {
  Лекция: "lecture",
  Практика: "practice",
  Лабораторная: "lab",
} as const satisfies Record<LessonType, string>;
export const LESSON_TYPE_FROM_DB = invert(LESSON_TYPE_TO_DB);

export const NOTIFICATION_TYPE_TO_DB = {
  Инфо: "info",
  Важное: "important",
  Срочное: "urgent",
} as const satisfies Record<NotificationType, string>;
export const NOTIFICATION_TYPE_FROM_DB = invert(NOTIFICATION_TYPE_TO_DB);

export const MATERIAL_CATEGORY_TO_DB = {
  Силлабус: "syllabus",
  Лекция: "lecture",
  Лабораторная: "lab",
} as const satisfies Record<MaterialCategory, string>;
export const MATERIAL_CATEGORY_FROM_DB = invert(MATERIAL_CATEGORY_TO_DB);

export const MODULE_CHECKPOINT_TO_DB = {
  РК1: "rk1",
  РК2: "rk2",
} as const satisfies Record<ModuleCheckpoint, string>;
export const MODULE_CHECKPOINT_FROM_DB = invert(MODULE_CHECKPOINT_TO_DB);

export const SUBMISSION_STATUS_TO_DB = {
  "На проверке": "submitted",
  Проверено: "graded",
  "На доработке": "returned",
} as const satisfies Record<SubmissionStatus, string>;
export const SUBMISSION_STATUS_FROM_DB = invert(SUBMISSION_STATUS_TO_DB);

export const DOCUMENT_TYPE_TO_DB = {
  "Справка с места учебы": "enrollment_certificate",
  Транскрипт: "transcript",
} as const satisfies Record<DocumentType, string>;
export const DOCUMENT_TYPE_FROM_DB = invert(DOCUMENT_TYPE_TO_DB);

export const REQUEST_FORMAT_TO_DB = {
  Электронный: "electronic",
  Бумажный: "paper",
} as const satisfies Record<DeanRequest["format"], string>;
export const REQUEST_FORMAT_FROM_DB = invert(REQUEST_FORMAT_TO_DB);

export const REQUEST_STATUS_TO_DB = {
  "В обработке": "processing",
  Готово: "ready",
  Отклонено: "rejected",
} as const satisfies Record<DeanRequest["status"], string>;
export const REQUEST_STATUS_FROM_DB = invert(REQUEST_STATUS_TO_DB);

export const ROOM_TYPE_TO_DB = {
  Лекционная: "lecture",
  "Компьютерный класс": "computer_lab",
  Спортзал: "gym",
} as const satisfies Record<RoomType, string>;
export const ROOM_TYPE_FROM_DB = invert(ROOM_TYPE_TO_DB);

export const SPECIALTY_LEVEL_TO_DB = {
  Колледж: "college",
  Бакалавриат: "bachelor",
} as const satisfies Record<SpecialtyLevel, string>;
export const SPECIALTY_LEVEL_FROM_DB = invert(SPECIALTY_LEVEL_TO_DB);

/** «R-0987» ↔ 987 (dean_requests.id — bigint identity). */
export const requestCode = (id: number) => `R-${String(id).padStart(4, "0")}`;
export const requestNumber = (code: string) => Number(code.replace(/\D/g, ""));

export const DELIVERY_STATUS_FROM_DB: Record<string, DeliveryStatus> = {
  sent: "Отправлено",
  delivered: "Доставлено",
};

// ---------- Строки таблиц (только читаемые колонки)

export type GroupRow = {
  id: string;
  course: number;
  /** Прежняя groups.program клиент не читает (удалится после пилота) */
  specialty_id: string | null;
  /** Миграция 20261111120000: до неё колонки нет (newColumns) */
  study_form?: keyof typeof STUDY_FORM_FROM_DB | null;
  curator_id: string | null;
  headman_id: string | null;
};
export type RoomRow = {
  id: string;
  name: string;
  capacity: number;
  building: string;
  type: keyof typeof ROOM_TYPE_FROM_DB;
};
export type CurriculumRow = {
  id: string;
  group_id: string;
  semester: number;
  subject_id: string;
  teacher_id: string | null;
  hours: number;
  credits: number;
  /** Нет в ответе старой cabinet_snapshot (миграция не применена) */
  control?: keyof typeof CONTROL_FORM_FROM_DB | null;
};
export type SubjectRow = { id: string; name: string; credits: number };
export type StudentRow = {
  id: string;
  full_name: string;
  email: string;
  group_id: string;
  status: keyof typeof STUDENT_STATUS_FROM_DB;
  archived_at: string | null;
  avatar_path: string | null;
};
/** Личные данные — только админу (RLS); остальным таблицы пустые. */
export type StudentPrivateRow = { student_id: string; iin: string };
export type TeacherPrivateRow = { teacher_id: string; phone: string };
/** Основа обучения — админу все, студенту своя строка (RLS); нет строки — не указана. */
export type StudentFundingRow = {
  student_id: string;
  funding: keyof typeof FUNDING_FROM_DB;
};
export type TeacherRow = {
  id: string;
  full_name: string;
  email: string;
  /** null — без кафедры */
  department: string | null;
  position: string;
  status: keyof typeof TEACHER_STATUS_FROM_DB;
  archived_at: string | null;
};
export type TeacherSubjectRow = { teacher_id: string; subject_id: string };
export type DepartmentRow = { id: string; name: string };
export type SpecialtyRow = {
  id: string;
  code: string | null;
  name: string;
  department_id: string | null;
  level: keyof typeof SPECIALTY_LEVEL_FROM_DB;
  duration_months: number | null;
};
export type LessonRow = {
  id: string;
  day: number;
  slot: number;
  group_id: string;
  subject_id: string;
  teacher_id: string;
  room_id: string;
  type: keyof typeof LESSON_TYPE_FROM_DB;
};
export type GradeRow = {
  student_id: string;
  subject_id: string;
  /** Нет — база ещё без миграции grade_terms (см. mapGrade) */
  academic_year?: number;
  semester?: number;
  rk1: number | null;
  rk2: number | null;
  exam: number | null;
  updated_at?: string | null;
};
export type AttendanceRow = {
  lesson_id: string;
  date: string;
  student_id: string;
  present: boolean;
  status: AttendanceStatus;
  method: AttendanceMethod;
  score: number | null;
  marked_at: string;
};
export type NotificationRow = {
  id: string;
  title: string;
  message: string;
  type: keyof typeof NOTIFICATION_TYPE_FROM_DB;
  audience: "all_students" | "teachers" | "everyone" | "group";
  group_id: string | null;
  status: string;
  created_at: string;
};
export type InboxRow = {
  id: string;
  kind: InboxKind;
  title: string;
  body: string;
  target: InboxTarget;
  ref: {
    subject_id?: string;
    assignment_id?: string;
    test_id?: string;
    lesson_id?: string;
    date?: string;
    level?: keyof typeof NOTIFICATION_TYPE_FROM_DB;
    ticket_id?: string;
  };
  key: string | null;
  notification_id: string | null;
  created_at: string;
  read_at: string | null;
};
export type AuditRow = {
  id: number;
  action: "INSERT" | "UPDATE" | "DELETE" | "EXPORT" | "INVITE" | "IMPORT";
  table_name: string;
  record_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
};

export type ModuleRow = {
  id: string;
  teacher_id: string;
  group_id: string;
  subject_id: string;
  title: string;
  description: string;
  checkpoint: keyof typeof MODULE_CHECKPOINT_FROM_DB | null;
  position: number;
  hidden: boolean;
  created_at: string;
};
export type ModuleVideoRow = {
  id: string;
  module_id: string;
  teacher_id: string;
  title: string;
  youtube_id: string;
  created_at: string;
};
export type MaterialRow = {
  id: string;
  teacher_id: string;
  group_id: string | null;
  subject_id: string | null;
  assignment_id: string | null;
  module_id: string | null;
  category: keyof typeof MATERIAL_CATEGORY_FROM_DB;
  name: string;
  storage_path: string;
  size_bytes: number;
  created_at: string;
};
export type AssignmentRow = {
  id: string;
  module_id: string;
  subject_id: string;
  group_id: string;
  teacher_id: string;
  title: string;
  description: string | null;
  deadline: string;
  max_score: number;
};
export type SubmissionRow = {
  id: string;
  assignment_id: string;
  student_id: string;
  file_name: string | null;
  storage_path: string | null;
  size_bytes: number | null;
  answer: string | null;
  status: keyof typeof SUBMISSION_STATUS_FROM_DB;
  grade: number | null;
  feedback: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};
export type TestRow = {
  id: string;
  title: string;
  subject_id: string;
  group_id: string;
  teacher_id: string;
  time_limit_min: number;
  status: "draft" | "active" | "finished";
  /** Нет в ответе старой cabinet_snapshot (миграция не применена) */
  kind?: keyof typeof TEST_KIND_FROM_DB;
  started_at: string | null;
  created_at: string;
};
export type TestQuestionRow = {
  id: string;
  test_id: string;
  position: number;
  text: string;
  options: string[];
};
export type TestKeyRow = { question_id: string; correct_options: number[] };
export type TestResultRow = {
  id: string;
  test_id: string;
  student_id: string;
  answers: Record<string, number[]> | null;
  correct_count: number;
  total: number;
  score: number;
  timed_out: boolean;
  submitted_at: string;
};
export type DeanRequestRow = {
  id: number;
  student_id: string;
  type: keyof typeof DOCUMENT_TYPE_FROM_DB;
  purpose: string;
  language: DeanRequest["language"];
  format: keyof typeof REQUEST_FORMAT_FROM_DB;
  status: keyof typeof REQUEST_STATUS_FROM_DB;
  created_at: string;
};

/** institution_settings: строка своего учреждения (RLS отдаёт только её). */
export type InstitutionRow = {
  name: string;
  short_name: string;
  logo_path: string | null;
  accent: string;
  kind: Institution["kind"];
  bell: {
    first_start: string;
    duration: number;
    break: number;
    long_break: number;
    long_break_after: number;
    count: number;
  };
  slots: { start: string; end: string }[];
  grade_scale: { min: number; letter: string; points: number }[];
  weight_rk1: number | string;
  weight_rk2: number | string;
  weight_exam: number | string;
  final_formula: Institution["formula"];
  semester1_start: string;
  semester1_end: string;
  semester2_start: string;
  semester2_end: string;
  rk1_week: number;
  rk2_week: number;
  quality_score: number;
  attendance_min: number;
  updated_at: string | null;
};

export function mapInstitution(r: InstitutionRow | undefined): Institution {
  if (!r) return DEFAULT_INSTITUTION;
  return {
    name: r.name,
    shortName: r.short_name,
    logoPath: r.logo_path,
    accent: (ACCENT_IDS as string[]).includes(r.accent)
      ? (r.accent as AccentId)
      : "rose",
    kind: r.kind,
    bell: {
      firstStart: r.bell.first_start,
      duration: r.bell.duration,
      breakMin: r.bell.break,
      longBreak: r.bell.long_break,
      longBreakAfter: r.bell.long_break_after,
      count: r.bell.count,
    },
    slots: r.slots.map(({ start, end }) => ({ start, end })),
    scale: r.grade_scale.map(({ letter, min, points }) => ({
      letter,
      min,
      points: Number(points),
    })),
    // numeric приходит строкой
    weights: {
      rk1: Number(r.weight_rk1),
      rk2: Number(r.weight_rk2),
      exam: Number(r.weight_exam),
    },
    formula: r.final_formula,
    semesters: [
      { start: r.semester1_start, end: r.semester1_end },
      { start: r.semester2_start, end: r.semester2_end },
    ],
    rk1Week: r.rk1_week,
    rk2Week: r.rk2_week,
    qualityScore: r.quality_score,
    attendanceMin: r.attendance_min,
    updatedAt: r.updated_at,
  };
}

/** Поля формы → колонки institution_settings (без логотипа — отдельный RPC). */
export function institutionToDb(i: InstitutionInput) {
  return {
    name: i.name.trim(),
    short_name: i.shortName.trim(),
    accent: i.accent,
    kind: i.kind,
    bell: {
      first_start: i.bell.firstStart,
      duration: i.bell.duration,
      break: i.bell.breakMin,
      long_break: i.bell.longBreak,
      long_break_after: i.bell.longBreakAfter,
      count: i.bell.count,
    },
    slots: i.slots.map(({ start, end }) => ({ start, end })),
    grade_scale: i.scale.map((r) => ({
      min: r.min,
      letter: r.letter.trim(),
      points: r.points,
    })),
    weight_rk1: i.weights.rk1,
    weight_rk2: i.weights.rk2,
    weight_exam: i.weights.exam,
    final_formula: i.formula,
    semester1_start: i.semesters[0].start,
    semester1_end: i.semesters[0].end,
    semester2_start: i.semesters[1].start,
    semester2_end: i.semesters[1].end,
    rk1_week: i.rk1Week,
    rk2_week: i.rk2Week,
    quality_score: i.qualityScore,
    attendance_min: i.attendanceMin,
  };
}

export type Rows = {
  institution: InstitutionRow[];
  groups: GroupRow[];
  rooms: RoomRow[];
  subjects: SubjectRow[];
  curriculum: CurriculumRow[];
  students: StudentRow[];
  teachers: TeacherRow[];
  departments: DepartmentRow[];
  specialties: SpecialtyRow[];
  studentPrivate: StudentPrivateRow[];
  teacherPrivate: TeacherPrivateRow[];
  studentFunding: StudentFundingRow[];
  teacherSubjects: TeacherSubjectRow[];
  lessons: LessonRow[];
  grades: GradeRow[];
  attendance: AttendanceRow[];
  notifications: NotificationRow[];
  inbox: InboxRow[];
  audit: AuditRow[];
  modules: ModuleRow[];
  moduleVideos: ModuleVideoRow[];
  materials: MaterialRow[];
  assignments: AssignmentRow[];
  submissions: SubmissionRow[];
  tests: TestRow[];
  testQuestions: TestQuestionRow[];
  testKeys: TestKeyRow[];
  testResults: TestResultRow[];
  deanRequests: DeanRequestRow[];
};

// ---------- Колонки запросов (в одном месте с типами строк)

export const COLUMNS = {
  institution:
    "name, short_name, logo_path, accent, kind, bell, slots, grade_scale, weight_rk1, weight_rk2, weight_exam, final_formula, semester1_start, semester1_end, semester2_start, semester2_end, rk1_week, rk2_week, quality_score, attendance_min, updated_at",
  groups: "id, course, specialty_id, study_form, curator_id, headman_id",
  rooms: "id, name, capacity, building, type",
  subjects: "id, name, credits",
  curriculum:
    "id, group_id, semester, subject_id, teacher_id, hours, credits, control",
  students: "id, full_name, email, group_id, status, archived_at, avatar_path",
  teachers: "id, full_name, email, department, position, status, archived_at",
  departments: "id, name",
  specialties: "id, code, name, department_id, level, duration_months",
  studentPrivate: "student_id, iin",
  teacherPrivate: "teacher_id, phone",
  studentFunding: "student_id, funding",
  teacherSubjects: "teacher_id, subject_id",
  lessons: "id, day, slot, group_id, subject_id, teacher_id, room_id, type",
  grades:
    "student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_at",
  attendance:
    "lesson_id, date, student_id, present, status, method, score, marked_at",
  notifications:
    "id, title, message, type, audience, group_id, status, created_at",
  inbox:
    "id, kind, title, body, target, ref, key, notification_id, created_at, read_at",
  audit: "id, action, table_name, record_id, old_data, new_data, created_at",
  modules:
    "id, teacher_id, group_id, subject_id, title, description, checkpoint, position, hidden, created_at",
  moduleVideos: "id, module_id, teacher_id, title, youtube_id, created_at",
  materials:
    "id, teacher_id, group_id, subject_id, assignment_id, module_id, category, name, storage_path, size_bytes, created_at",
  assignments:
    "id, module_id, subject_id, group_id, teacher_id, title, description, deadline, max_score",
  submissions:
    "id, assignment_id, student_id, file_name, storage_path, size_bytes, answer, status, grade, feedback, submitted_at, reviewed_at",
  tests:
    "id, title, subject_id, group_id, teacher_id, time_limit_min, status, kind, started_at, created_at",
  testQuestions: "id, test_id, position, text, options",
  testKeys: "question_id, correct_options",
  testResults:
    "id, test_id, student_id, answers, correct_count, total, score, timed_out, submitted_at",
  deanRequests:
    "id, student_id, type, purpose, language, format, status, created_at",
} as const satisfies Record<keyof Rows, string>;

// ---------- Строки → приложение

export const mapGroup = (r: GroupRow): Group => ({
  id: r.id,
  course: r.course,
  specialtyId: r.specialty_id,
  studyForm: (r.study_form && STUDY_FORM_FROM_DB[r.study_form]) ?? null,
  curatorId: r.curator_id,
  headmanId: r.headman_id,
});
export const mapRoom = (r: RoomRow): Room => ({
  id: r.id,
  name: r.name,
  capacity: r.capacity,
  building: r.building,
  type: ROOM_TYPE_FROM_DB[r.type],
});
export const mapCurriculum = (r: CurriculumRow): CurriculumItem => ({
  id: r.id,
  group: r.group_id,
  semester: r.semester,
  subjectId: r.subject_id,
  teacherId: r.teacher_id,
  hours: r.hours,
  credits: r.credits,
  control: (r.control && CONTROL_FORM_FROM_DB[r.control]) ?? null,
});
export const mapSubject = (r: SubjectRow): Subject => ({ ...r });
export const mapSpecialty = (r: SpecialtyRow): Specialty => ({
  id: r.id,
  code: r.code ?? "",
  name: r.name,
  departmentId: r.department_id,
  level: SPECIALTY_LEVEL_FROM_DB[r.level],
  durationMonths: r.duration_months,
});
/** Поля формы → колонки specialties (код "" — null: у перенесённых его нет). */
export const specialtyToDb = (s: SpecialtyInput) => ({
  code: s.code || null,
  name: s.name,
  department_id: s.departmentId,
  level: SPECIALTY_LEVEL_TO_DB[s.level],
  duration_months: s.durationMonths,
});

/** Курс студента берётся из группы (в таблице students его нет). */
export function mapStudent(
  r: StudentRow,
  groups: Group[],
  personal: StudentPrivateRow[],
  funding: StudentFundingRow[] = [],
): Student {
  const f = funding.find((p) => p.student_id === r.id)?.funding;
  return {
    id: r.id,
    name: r.full_name,
    email: r.email,
    group: r.group_id,
    course: groups.find((g) => g.id === r.group_id)?.course ?? 1,
    status: STUDENT_STATUS_FROM_DB[r.status],
    iin: personal.find((p) => p.student_id === r.id)?.iin ?? null,
    funding: (f && FUNDING_FROM_DB[f]) ?? null,
    archivedAt: r.archived_at,
    // Нет фото — поля нет (как в демо-данных)
    ...(r.avatar_path ? { avatarPath: r.avatar_path } : {}),
  };
}

export function mapTeacher(
  r: TeacherRow,
  links: TeacherSubjectRow[],
  personal: TeacherPrivateRow[],
): Teacher {
  return {
    id: r.id,
    name: r.full_name,
    email: r.email,
    phone: personal.find((p) => p.teacher_id === r.id)?.phone ?? "",
    department: r.department ?? "",
    position: r.position,
    subjectIds: links
      .filter((l) => l.teacher_id === r.id)
      .map((l) => l.subject_id),
    status: TEACHER_STATUS_FROM_DB[r.status],
    archivedAt: r.archived_at,
  };
}

export const mapLesson = (r: LessonRow): Lesson => ({
  id: r.id,
  day: r.day,
  slot: r.slot,
  group: r.group_id,
  subjectId: r.subject_id,
  type: LESSON_TYPE_FROM_DB[r.type],
  teacherId: r.teacher_id,
  roomId: r.room_id,
});

export const mapGrade = (r: GradeRow): Grade => ({
  studentId: r.student_id,
  subjectId: r.subject_id,
  // База без миграции 20261106120000_grade_terms (код задеплоен раньше SQL):
  // колонок нет — прежняя ведомость, 1-й семестр учебного года настроек
  year: r.academic_year ?? academicYear(),
  semester: r.semester ?? 1,
  rk1: r.rk1,
  rk2: r.rk2,
  exam: r.exam,
  ...(r.updated_at ? { updatedAt: r.updated_at } : {}),
});

export function mapAttendance(r: AttendanceRow): AttendanceRecord {
  const record: AttendanceRecord = {
    lessonId: r.lesson_id,
    date: r.date,
    studentId: r.student_id,
    present: r.present,
    status: r.status,
    method: r.method,
    markedAt: r.marked_at,
  };
  if (r.score !== null) record.score = r.score;
  return record;
}

export function mapNotification(r: NotificationRow): Notification {
  return {
    id: r.id,
    title: r.title,
    message: r.message,
    type: NOTIFICATION_TYPE_FROM_DB[r.type],
    recipient:
      r.audience === "group"
        ? `group:${r.group_id}`
        : r.audience === "teachers" || r.audience === "everyone"
          ? r.audience
          : "students",
    createdAt: r.created_at,
    status: DELIVERY_STATUS_FROM_DB[r.status] ?? "Отправлено",
  };
}

/** Получатель приложения → колонки notifications. */
export function recipientToDb(recipient: string) {
  if (recipient.startsWith("group:"))
    return { audience: "group" as const, group_id: recipient.slice(6) };
  return {
    audience:
      recipient === "teachers" || recipient === "everyone"
        ? recipient
        : ("all_students" as const),
    group_id: null,
  };
}

export function mapInbox(r: InboxRow): InboxItem {
  const ref: InboxItem["ref"] = {};
  if (r.ref.subject_id) ref.subjectId = r.ref.subject_id;
  if (r.ref.assignment_id) ref.assignmentId = r.ref.assignment_id;
  if (r.ref.test_id) ref.testId = r.ref.test_id;
  if (r.ref.lesson_id) ref.lessonId = r.ref.lesson_id;
  if (r.ref.date) ref.date = r.ref.date;
  if (r.ref.level) ref.level = NOTIFICATION_TYPE_FROM_DB[r.ref.level];
  if (r.ref.ticket_id) ref.ticketId = r.ref.ticket_id;
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    target: r.target,
    ref,
    key: r.key,
    notificationId: r.notification_id,
    createdAt: r.created_at,
    readAt: r.read_at,
  };
}

export const mapModule = (r: ModuleRow): Module => ({
  id: r.id,
  teacherId: r.teacher_id,
  group: r.group_id,
  subjectId: r.subject_id,
  title: r.title,
  description: r.description,
  checkpoint: r.checkpoint ? MODULE_CHECKPOINT_FROM_DB[r.checkpoint] : null,
  position: r.position,
  hidden: r.hidden,
  createdAt: r.created_at,
});

export const mapModuleVideo = (r: ModuleVideoRow): ModuleVideo => ({
  id: r.id,
  moduleId: r.module_id,
  teacherId: r.teacher_id,
  title: r.title,
  youtubeId: r.youtube_id,
  createdAt: r.created_at,
});

/** Поля модуля → колонки (группа и дисциплина — только у нового). */
export const moduleRow = (input: ModuleInput) => ({
  title: input.title.trim(),
  description: input.description.trim(),
  checkpoint: input.checkpoint
    ? MODULE_CHECKPOINT_TO_DB[input.checkpoint]
    : null,
});

export const mapMaterial = (r: MaterialRow): Material => ({
  id: r.id,
  teacherId: r.teacher_id,
  group: r.group_id,
  subjectId: r.subject_id,
  assignmentId: r.assignment_id,
  moduleId: r.module_id,
  category: MATERIAL_CATEGORY_FROM_DB[r.category],
  name: r.name,
  storagePath: r.storage_path,
  size: Number(r.size_bytes),
  createdAt: r.created_at,
});

export const mapAssignment = (r: AssignmentRow): Assignment => ({
  id: r.id,
  moduleId: r.module_id,
  subjectId: r.subject_id,
  group: r.group_id,
  teacherId: r.teacher_id,
  title: r.title,
  description: r.description ?? "",
  deadline: r.deadline,
  maxScore: r.max_score,
});

export const mapSubmission = (r: SubmissionRow): Submission => ({
  id: r.id,
  assignmentId: r.assignment_id,
  studentId: r.student_id,
  fileName: r.file_name,
  storagePath: r.storage_path,
  size: r.size_bytes === null ? null : Number(r.size_bytes),
  answer: r.answer ?? "",
  status: SUBMISSION_STATUS_FROM_DB[r.status],
  grade: r.grade,
  feedback: r.feedback ?? "",
  submittedAt: r.submitted_at,
  ...(r.reviewed_at ? { reviewedAt: r.reviewed_at } : {}),
});

export const TEST_STATUS_FROM_DB: Record<TestRow["status"], TestStatus> = {
  draft: "Черновик",
  active: "Активен",
  finished: "Завершен",
};

/** Черновики приходят только автору (студенту их не отдаёт RLS). */
export function mapTests(rows: TestRow[]): Test[] {
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subjectId: r.subject_id,
    group: r.group_id,
    teacherId: r.teacher_id,
    timeLimit: r.time_limit_min,
    status: TEST_STATUS_FROM_DB[r.status],
    kind: (r.kind && TEST_KIND_FROM_DB[r.kind]) ?? "Обычный",
    startedAt: r.started_at ?? r.created_at,
  }));
}

export const mapTestQuestion = (r: TestQuestionRow): TestQuestion => ({
  id: r.id,
  testId: r.test_id,
  position: r.position,
  text: r.text,
  options: r.options,
});

export const mapTestKey = (r: TestKeyRow): TestKey => ({
  questionId: r.question_id,
  correct: r.correct_options,
});

export const mapTestResult = (r: TestResultRow): TestResult => ({
  id: r.id,
  testId: r.test_id,
  studentId: r.student_id,
  answers: r.answers ?? {},
  correct: r.correct_count,
  total: r.total,
  score: r.score,
  timedOut: r.timed_out,
  submittedAt: r.submitted_at,
});

export const mapDeanRequest = (r: DeanRequestRow): DeanRequest => ({
  id: requestCode(Number(r.id)),
  studentId: r.student_id,
  type: DOCUMENT_TYPE_FROM_DB[r.type],
  purpose: r.purpose,
  language: r.language,
  format: REQUEST_FORMAT_FROM_DB[r.format],
  status: REQUEST_STATUS_FROM_DB[r.status],
  createdAt: r.created_at,
});

// ---------- audit_log → «Последние действия»

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Человекочитаемый текст записи аудита; null — не показывать в ленте. */
/** Строка журнала по чеку оплаты: загружен, подтверждён, отклонён, аннулирован. */
export function paymentActivityText(
  action: string,
  row: Record<string, unknown>,
): string | null {
  const money = (x: unknown) => moneyText(Number(x) || 0);
  const what = `${str(row.student_id)}: ${money(row.amount)} от ${dayText(str(row.paid_on))}`;
  if (action === "INSERT") return `Чек на проверке — ${what}`;
  if (action !== "UPDATE") return null;
  switch (row.status) {
    case "confirmed":
      return `Чек подтверждён — ${what}${
        Number(row.confirmed_amount) !== Number(row.amount)
          ? `, засчитано ${money(row.confirmed_amount)}`
          : ""
      }`;
    case "rejected":
      return `Чек отклонён — ${what}: ${str(row.reject_reason)}`;
    case "annulled":
      return `Платёж аннулирован — ${what}: ${str(row.annul_reason)}`;
    default:
      return null;
  }
}

export function activityText(r: AuditRow, subjects: Subject[]): string | null {
  const row = r.new_data ?? r.old_data ?? {};
  if (r.action === "INVITE") {
    const who = `${str(row.full_name)} (${str(row.email)})`;
    switch (row.status) {
      case "sent":
        return `Приглашение отправлено: ${who}`;
      case "resent":
        return `Приглашение отправлено повторно: ${who}`;
      case "active":
        return `Аккаунт привязан: ${who}`;
      default:
        return `Приглашение не отправлено: ${who}`;
    }
  }
  if (r.action === "IMPORT") {
    if (r.table_name === "lessons")
      return scheduleActivityText(
        str(row.source),
        Array.isArray(row.groups) ? row.groups.map(String) : [],
        Number(row.inserted) || 0,
        Number(row.updated) || 0,
        Number(row.deleted) || 0,
      );
    if (
      r.table_name !== "students" &&
      r.table_name !== "teachers" &&
      r.table_name !== "groups"
    )
      return null;
    return importActivityText(
      r.table_name,
      Number(row.added) || 0,
      Number(row.skipped) || 0,
      Array.isArray(row.groups) ? row.groups.length : 0,
    );
  }
  if (r.action === "EXPORT") {
    const count = Number(row.count) || 0;
    if (r.table_name === "analytics")
      return `Выгрузка аналитики в Excel: в группе риска ${peopleLabel("students", count)}`;
    if (r.table_name === "certificates")
      return `Выгрузка справок в Excel: ${count}`;
    if (r.table_name === "payments")
      return `Выгрузка должников в Excel: ${peopleLabel("students", count)}`;
    // Куратор (миграция 20261201120000_curator_group)
    if (r.table_name === "curator_group")
      return `Куратор выгрузил группу ${str(row.group)} в Excel: ${peopleLabel("students", count)}`;
    return r.table_name === "students" || r.table_name === "teachers"
      ? `Выгрузка в Excel: ${peopleLabel(r.table_name, count)}`
      : null;
  }
  const verb = { INSERT: "добавлен", UPDATE: "изменён", DELETE: "удалён" }[
    r.action
  ];
  // Что именно поменялось в UPDATE — архив, перевод, статус, кафедра
  const was = r.old_data ?? {};
  const changed = (key: string) =>
    r.action === "UPDATE" && was[key] !== row[key];
  switch (r.table_name) {
    case "students": {
      const who = `Студент ${str(row.full_name)}`;
      if (changed("archived_at"))
        return row.archived_at
          ? `${who} перенесён в архив`
          : `${who} восстановлен из архива`;
      if (changed("group_id")) return `${who} переведён в ${str(row.group_id)}`;
      if (changed("status"))
        return `${who}: статус «${STUDENT_STATUS_FROM_DB[str(row.status) as keyof typeof STUDENT_STATUS_FROM_DB] ?? str(row.status)}»`;
      return `${who} (${str(row.group_id)}) ${verb}`;
    }
    case "teachers": {
      const who = `Преподаватель ${str(row.full_name)}`;
      if (changed("archived_at"))
        return row.archived_at
          ? `${who} перенесён в архив`
          : `${who} восстановлен из архива`;
      if (changed("status"))
        return `${who}: статус «${TEACHER_STATUS_FROM_DB[str(row.status) as keyof typeof TEACHER_STATUS_FROM_DB] ?? str(row.status)}»`;
      if (changed("department"))
        return row.department
          ? `${who}: кафедра «${str(row.department)}»`
          : `${who}: без кафедры`;
      return `${who} ${verb}`;
    }
    case "lessons": {
      const subject =
        subjects.find((s) => s.id === row.subject_id)?.name ??
        str(row.subject_id);
      const what = {
        INSERT: "добавлено",
        UPDATE: "изменено",
        DELETE: "удалено",
      }[r.action];
      return `Занятие ${str(row.group_id)} · ${subject} ${what}`;
    }
    case "assignments":
      return `Задание «${str(row.title)}» (${str(row.group_id)}) ${{ INSERT: "добавлено", UPDATE: "изменено", DELETE: "удалено" }[r.action]}`;
    case "grades":
      return `Оценки ${str(row.student_id)} изменены`;
    case "groups":
      if (changed("id"))
        return `Группа ${str(was.id)} переименована в ${str(row.id)}`;
      return `Группа ${str(row.id)} ${{ INSERT: "добавлена", UPDATE: "изменена", DELETE: "удалена" }[r.action]}`;
    case "specialties": {
      const code = str(row.code);
      return `Специальность ${code ? `${code} ` : ""}«${str(row.name)}» ${{ INSERT: "добавлена", UPDATE: "изменена", DELETE: "удалена" }[r.action]}`;
    }
    case "departments":
      if (changed("name"))
        return `Кафедра «${str(was.name)}» переименована в «${str(row.name)}»`;
      return `Кафедра «${str(row.name)}» ${{ INSERT: "добавлена", UPDATE: "изменена", DELETE: "удалена" }[r.action]}`;
    case "rooms":
      return `Аудитория ${str(row.name)} ${{ INSERT: "добавлена", UPDATE: "изменена", DELETE: "удалена" }[r.action]}`;
    // Справки (миграция 20261111120100_certificates): журнал пишет только аннулирование
    case "certificates":
      if (row.status === "revoked")
        return `Справка № ${str(row.number)} (${str(row.student_name)}) аннулирована: ${str(row.revoke_reason)}`;
      // Подтверждение куратором (миграция 20261201120000_curator_group)
      return changed("curator_confirmed_at") && row.curator_confirmed_at
        ? `Справка № ${str(row.number)} (${str(row.student_name)}) подтверждена куратором`
        : null;
    // Контакты студента (куратор, админ) — без значений в ленте
    case "student_contacts":
      return `Контакты студента ${str(row.student_id)} ${{ INSERT: "добавлены", UPDATE: "изменены", DELETE: "удалены" }[r.action]}`;
    // Объявление группе (преподаватель, куратор)
    case "notifications":
      return r.action === "INSERT" && row.audience === "group"
        ? `Объявление группе ${str(row.group_id)}: «${str(row.title)}»`
        : null;
    // Оплата (миграция 20261112120000_tuition_payments): чеки и планы; график —
    // вместе с планом, отдельных строк в ленте нет
    case "payments":
      return paymentActivityText(r.action, row);
    case "tuition_plans":
      return `План оплаты ${str(row.student_id)} на ${str(row.academic_year)}–${Number(row.academic_year) + 1} ${{ INSERT: "задан", UPDATE: "изменён", DELETE: "удалён" }[r.action]}`;
    case "payment_schedule":
      return null;
    case "certificate_templates":
      return `Шаблон справки ${{ INSERT: "настроен", UPDATE: "изменён", DELETE: "удалён" }[r.action]}`;
    case "curriculum": {
      const subject =
        subjects.find((s) => s.id === row.subject_id)?.name ??
        str(row.subject_id);
      return `Учебный план ${str(row.group_id)} · ${subject} ${verb}`;
    }
    case "institution_settings": {
      // Что поменялось — разделы экрана «Настройки учреждения»
      const parts: [string, string[]][] = [
        [
          "название и оформление",
          ["name", "short_name", "logo_path", "accent", "kind"],
        ],
        ["расписание звонков", ["slots", "bell"]],
        ["шкала оценок", ["grade_scale"]],
        ["пороги аналитики", ["quality_score", "attendance_min"]],
        ["реквизиты для оплаты", ["payment_details"]],
        [
          "формула итога",
          ["weight_rk1", "weight_rk2", "weight_exam", "final_formula"],
        ],
        [
          "учебный год",
          [
            "semester1_start",
            "semester1_end",
            "semester2_start",
            "semester2_end",
            "rk1_week",
            "rk2_week",
          ],
        ],
      ];
      const differs = (k: string) =>
        JSON.stringify(was[k] ?? null) !== JSON.stringify(row[k] ?? null);
      const list = parts
        .filter(([, keys]) => keys.some(differs))
        .map(([label]) => label);
      const recalculated = Number(row.recalculated) || 0;
      return `Настройки учреждения изменены${list.length ? `: ${list.join(", ")}` : ""}${
        recalculated ? ` (пересчитано итогов: ${recalculated})` : ""
      }`;
    }
    case "attendance_sessions": {
      const subject =
        subjects.find((s) => s.id === row.subject_id)?.name ??
        str(row.subject_id);
      const what = `${str(row.group_id)} · ${subject}`;
      if (r.action === "INSERT") return `Открыта отметка по QR: ${what}`;
      const late = Number(row.late) || 0;
      return `Отметка по QR завершена${row.auto_closed ? " автоматически" : ""}: ${what} — присутствовали ${Number(row.present) || 0}${
        late ? `, опоздали ${late}` : ""
      }, отсутствовали ${Number(row.absent) || 0}`;
    }
    case "attendance":
      // Первое сохранение журнала — десятки строк; в ленте только правки
      return r.action === "UPDATE"
        ? `Посещаемость ${str(row.student_id)} изменена вручную: ${
            ATTENDANCE_STATUS_LABEL[
              str(row.status) as keyof typeof ATTENDANCE_STATUS_LABEL
            ] ?? str(row.status)
          }`
        : null;
    // Значения ИИН и телефона в ленту не выводим
    case "student_private":
      return r.action === "UPDATE"
        ? `ИИН студента ${str(row.student_id)} изменён`
        : null;
    case "student_funding": {
      const value =
        FUNDING_FROM_DB[str(row.funding) as keyof typeof FUNDING_FROM_DB];
      return r.action === "DELETE"
        ? `Основа обучения студента ${str(row.student_id)}: не указана`
        : `Основа обучения студента ${str(row.student_id)}: ${value ?? str(row.funding)}`;
    }
    case "teacher_private":
      return r.action === "UPDATE"
        ? `Телефон преподавателя ${str(row.teacher_id)} изменён`
        : null;
    case "profiles":
      return r.action === "INSERT"
        ? `Новый пользователь ${str(row.email)}`
        : null;
    default:
      return null;
  }
}

export function mapActivity(
  rows: AuditRow[],
  subjects: Subject[],
): ActivityEntry[] {
  return rows.flatMap((r) => {
    const text = activityText(r, subjects);
    return text ? [{ id: String(r.id), text, at: r.created_at }] : [];
  });
}

// ---------- Все строки → Database

const byRu = (a: string, b: string) => a.localeCompare(b, "ru");

export function mapDatabase(rows: Rows): Database {
  const groups = rows.groups
    .map(mapGroup)
    .sort((a, b) => compareGroupCodes(a.id, b.id));
  const subjects = rows.subjects
    .map(mapSubject)
    .sort((a, b) => byRu(a.name, b.name));
  return {
    version: DATA_VERSION,
    institution: mapInstitution(rows.institution[0]),
    groups,
    rooms: rows.rooms.map(mapRoom),
    subjects,
    curriculum: rows.curriculum.map(mapCurriculum),
    students: rows.students.map((r) =>
      mapStudent(r, groups, rows.studentPrivate, rows.studentFunding),
    ),
    teachers: rows.teachers.map((r) =>
      mapTeacher(r, rows.teacherSubjects, rows.teacherPrivate),
    ),
    departments: rows.departments
      .map((r): Department => ({ id: r.id, name: r.name }))
      .sort((a, b) => byRu(a.name, b.name)),
    specialties: rows.specialties.map(mapSpecialty).sort(compareSpecialties),
    lessons: rows.lessons.map(mapLesson),
    // Строка без единой оценки (все null) — оценок ещё нет, а не «0 баллов»
    grades: rows.grades
      .filter((r) => r.rk1 !== null || r.rk2 !== null || r.exam !== null)
      .map(mapGrade),
    attendance: rows.attendance.map(mapAttendance),
    notifications: rows.notifications.map(mapNotification),
    inbox: rows.inbox.map(mapInbox),
    activity: mapActivity(rows.audit, subjects),
    modules: rows.modules.map(mapModule).sort(compareModules),
    moduleVideos: rows.moduleVideos.map(mapModuleVideo),
    materials: rows.materials.map(mapMaterial),
    assignments: rows.assignments.map(mapAssignment),
    submissions: rows.submissions.map(mapSubmission),
    tests: mapTests(rows.tests),
    testQuestions: rows.testQuestions.map(mapTestQuestion),
    testKeys: rows.testKeys.map(mapTestKey),
    testResults: rows.testResults.map(mapTestResult),
    deanRequests: rows.deanRequests.map(mapDeanRequest),
  };
}

// ---------- Импорт расписания → аргумент RPC import_schedule

/** ScheduleImportPayload → { p } для public.import_schedule (колонки и enum базы). */
export function scheduleImportArgs(payload: ScheduleImportPayload) {
  return {
    p: {
      source: payload.source,
      groups: payload.groups,
      subjects: payload.subjects,
      rooms: payload.rooms.map((r) => ({
        id: r.id,
        name: r.name,
        capacity: r.capacity,
        building: r.building,
        type: ROOM_TYPE_TO_DB[r.type],
      })),
      delete: payload.delete,
      update: payload.update.map((u) => ({
        id: u.id,
        subject_id: u.subjectId,
        teacher_id: u.teacherId,
        room_id: u.roomId,
        type: LESSON_TYPE_TO_DB[u.type],
        ack: u.ack,
      })),
      insert: payload.insert.map((l) => ({
        day: l.day,
        slot: l.slot,
        group_id: l.group,
        subject_id: l.subjectId,
        teacher_id: l.teacherId,
        room_id: l.roomId,
        type: LESSON_TYPE_TO_DB[l.type],
        ack: l.ack,
      })),
    },
  };
}
