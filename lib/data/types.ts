import type { Institution } from "./institution";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";
export const LESSON_TYPES = ["Лекция", "Практика", "Лабораторная"] as const;
export type LessonType = (typeof LESSON_TYPES)[number];

export const STUDENT_STATUSES = ["Активен", "Академ", "Отчислен"] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

export const TEACHER_STATUSES = ["Активен", "В отпуске", "Неактивен"] as const;
export type TeacherStatus = (typeof TEACHER_STATUSES)[number];

export const COURSES = [1, 2, 3, 4];

/** Форма обучения группы (groups.study_form) — в справке студента. */
export const STUDY_FORMS = [
  "Очная",
  "Заочная",
  "Вечерняя",
  "Дистанционная",
] as const;
export type StudyForm = (typeof STUDY_FORMS)[number];
export const studyFormText = (f: StudyForm | null) =>
  f ? f.toLowerCase() : tr("errors.types.ne_ukazana");

export type Group = {
  /** Код группы — он же первичный ключ: «CS-2401». */
  id: string;
  course: number;
  /** Специальность (справочник specialties); null — не указана */
  specialtyId: string | null;
  /** Форма обучения (STUDY_FORMS); null — не указана */
  studyForm: StudyForm | null;
  /** Куратор — преподаватель */
  curatorId: string | null;
  /** Староста — студент этой группы */
  headmanId: string | null;
};
export type GroupInput = Group;

export const ROOM_TYPES = [
  "Лекционная",
  "Компьютерный класс",
  "Спортзал",
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export type Room = {
  id: string;
  /** Короткое отображение: «402», «Спортзал». */
  name: string;
  capacity: number;
  building: string;
  type: RoomType;
};
export type RoomInput = Omit<Room, "id">;

export type Subject = {
  id: string;
  name: string;
  credits: number;
};

/**
 * Основа обучения: государственный грант или платное. Нет — не указана.
 * Видят админ и сам студент (student_funding), преподаватель — нет.
 */
export const FUNDINGS = ["Грант", "Платное"] as const;
export type Funding = (typeof FUNDINGS)[number];
/** Подпись в профиле студента и в транскрипте. */
export const fundingText = (f: Funding | null) =>
  f ? valueLabel(f) : tr("errors.types.ne_ukazana");

export type Student = {
  id: string;
  name: string;
  email: string;
  group: string;
  course: number;
  status: StudentStatus;
  /** ИИН — 12 цифр; необязателен */
  iin: string | null;
  /** Основа обучения; null — не указана (преподавателю всегда null) */
  funding: Funding | null;
  /** В архиве (ISO): скрыт из списков, оценки и посещаемость сохранены */
  archivedAt: string | null;
  /** Фото: путь в бакете avatars (в демо — data: URL); нет — инициалы */
  avatarPath?: string | null;
};
export type StudentInput = Omit<Student, "id" | "archivedAt">;
/** Массовое изменение выбранных студентов */
export type StudentBulkPatch = Partial<Pick<Student, "group" | "status">>;

/** Кафедра — справочник учреждения; у преподавателя — её название. */
export type Department = { id: string; name: string };

export const SPECIALTY_LEVELS = ["Колледж", "Бакалавриат"] as const;
export type SpecialtyLevel = (typeof SPECIALTY_LEVELS)[number];

/** Специальность (образовательная программа) — справочник учреждения. */
export type Specialty = {
  id: string;
  /** Код по классификатору: «6B06102», «06130100»; "" — не указан */
  code: string;
  name: string;
  departmentId: string | null;
  level: SpecialtyLevel;
  /** Срок обучения в месяцах («3 г. 10 мес.» = 46); null — не указан */
  durationMonths: number | null;
};
export type SpecialtyInput = Omit<Specialty, "id">;

export const POSITIONS = [
  "Профессор",
  "Доцент",
  "Старший преподаватель",
  "Преподаватель",
  "Ассистент",
];

export type Teacher = {
  id: string;
  name: string;
  email: string;
  phone: string;
  /** Название кафедры из справочника; "" — без кафедры */
  department: string;
  position: string;
  subjectIds: string[];
  status: TeacherStatus;
  /** В архиве (ISO): скрыт из списков и выбора преподавателя */
  archivedAt: string | null;
};
export type TeacherInput = Omit<Teacher, "id" | "archivedAt">;
/** Массовое изменение выбранных преподавателей */
export type TeacherBulkPatch = Partial<Pick<Teacher, "department" | "status">>;

export type Lesson = {
  id: string;
  /** 0 = Пн … 5 = Сб */
  day: number;
  /** Индекс пары в slots() */
  slot: number;
  group: string;
  subjectId: string;
  type: LessonType;
  teacherId: string;
  roomId: string;
};
export type LessonInput = Omit<Lesson, "id">;

/** Форма итогового контроля дисциплины в учебном плане (необязательна). */
export const CONTROL_FORMS = [
  "Экзамен",
  "Дифференцированный зачёт",
  "Зачёт",
  "Курсовая работа",
] as const;
export type ControlForm = (typeof CONTROL_FORMS)[number];

/** Дисциплина в учебном плане группы на семестр. */
export type CurriculumItem = {
  id: string;
  group: string;
  /** Семестр обучения 1–12 (курс c — семестры 2c−1 и 2c) */
  semester: number;
  subjectId: string;
  /** Ведущий преподаватель */
  teacherId: string | null;
  hours: number;
  credits: number;
  /** Форма контроля; null — не указана (в ИУП колонка не показывается) */
  control: ControlForm | null;
};
export type CurriculumInput = Omit<CurriculumItem, "id">;

/** 1 кредит ECTS = 30 академических часов. */
export const HOURS_PER_CREDIT = 30;
export const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Оценки студента по дисциплине за текущий семестр. */
/** Ведомость: null — ещё не выставлено (итог появится, когда есть все три). */
export type Grade = {
  studentId: string;
  subjectId: string;
  /** Учебный год — год начала его 1-го семестра (grades.academic_year) */
  year: number;
  /** Семестр учебного года: 1 или 2 (grades.semester); вместе с year — Term */
  semester: number;
  rk1: number | null;
  rk2: number | null;
  exam: number | null;
  /** Когда ведомость менялась (ISO) — для «новых оценок» в мобилке */
  updatedAt?: string;
};

export type AttendanceStatus = "present" | "late" | "absent" | "excused";
/** qr — по QR (и итог QR-сессии), manual — вручную в журнале. */
export type AttendanceMethod = "qr" | "manual";

/** Отметка в журнале: одна запись на студента, занятие и дату. */
export type AttendanceRecord = {
  lessonId: string;
  /** ISO-дата занятия: YYYY-MM-DD */
  date: string;
  studentId: string;
  /** Был на паре (present или late) — производное от status. */
  present: boolean;
  /** Нет у старых демо-записей — тогда из present (attendanceStatus()). */
  status?: AttendanceStatus;
  method?: AttendanceMethod;
  /** Оценка за занятие 0–100 (необязательна). */
  score?: number;
  /** Когда запись сохранена (ISO). */
  markedAt: string;
};

export const NOTIFICATION_TYPES = ["Инфо", "Важное", "Срочное"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type DeliveryStatus = "Отправлено" | "Доставлено";

/** "students" | "teachers" | "everyone" | "group:CS-2401" */
export type Recipient = string;

/** Рассылка из центра оповещений. */
export type Notification = {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  recipient: Recipient;
  /** Когда отправлено (ISO). */
  createdAt: string;
  status: DeliveryStatus;
};
export type NotificationInput = Pick<
  Notification,
  "title" | "message" | "type" | "recipient"
>;

/** Сколько получили и прочитали объявление (announcement_stats()). */
export type AnnouncementStats = Record<
  string,
  { recipients: number; read: number }
>;

// ─── Центр уведомлений (личная лента, таблица inbox) ───────────────────────

export const INBOX_KINDS = [
  "grade",
  "lesson_score",
  "assignment_new",
  "submission_reviewed",
  "test_published",
  "test_review",
  "absent",
  "deadline",
  "submission_new",
  "announcement",
  "support",
  "payment",
  "payment_due",
  "payment_review",
  "exam",
] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

/** Куда ведёт клик по уведомлению (раздел кабинета). */
export type InboxTarget =
  | "grades"
  | "assignments"
  | "test"
  | "test-review"
  | "attendance"
  | "review"
  | "announcement"
  | "support"
  | "payment"
  | "payment-review"
  | "exam";

/** Уведомление в личной ленте. Создаёт только база (триггеры, RPC). */
export type InboxItem = {
  id: string;
  kind: InboxKind;
  title: string;
  body: string;
  target: InboxTarget;
  ref: {
    subjectId?: string;
    assignmentId?: string;
    testId?: string;
    lessonId?: string;
    date?: string;
    /** Тип объявления */
    level?: NotificationType;
    /** Обращение в поддержку (ответ разработчика) */
    ticketId?: string;
    /** Экзамен (напоминание) */
    examId?: string;
    /** Чек (оплата обучения) */
    paymentId?: string;
    /** Платёж графика (напоминание) */
    scheduleId?: string;
  };
  /** Ключ повтора (once / merge), null — без него */
  key: string | null;
  notificationId: string | null;
  /** ISO */
  createdAt: string;
  readAt: string | null;
  /**
   * Только демо (localStorage): чья лента — "student:ST-24002" /
   * "teacher:T-001". В Supabase RLS отдаёт только свою.
   */
  owner?: string;
};

// ─── Модули курса ──────────────────────────────────────────────────────────

/** Контрольная точка модуля: задания — подсказка к РК в ведомости. */
export const MODULE_CHECKPOINTS = ["РК1", "РК2"] as const;
export type ModuleCheckpoint = (typeof MODULE_CHECKPOINTS)[number];

/**
 * Модуль курса преподавателя у одной группы по одной дисциплине; внутри —
 * файлы (Material.moduleId), видео YouTube и задания (Assignment.moduleId).
 */
export type Module = {
  id: string;
  teacherId: string;
  group: string;
  subjectId: string;
  title: string;
  /** "" — без описания */
  description: string;
  /** null — без контрольной точки */
  checkpoint: ModuleCheckpoint | null;
  /** Порядок у преподавателя в группе × дисциплине (1, 2, …) */
  position: number;
  /** Скрыт от студентов */
  hidden: boolean;
  createdAt: string;
};

/** Новый модуль или правка (группа и дисциплина меняются только у нового). */
export type ModuleInput = {
  group: string;
  subjectId: string;
  title: string;
  description: string;
  checkpoint: ModuleCheckpoint | null;
};

/** Видео YouTube в модуле. */
export type ModuleVideo = {
  id: string;
  moduleId: string;
  teacherId: string;
  title: string;
  /** id ролика (11 символов) */
  youtubeId: string;
  createdAt: string;
};

// ─── Задания, материалы, сдачи ─────────────────────────────────────────────

export const MATERIAL_CATEGORIES = [
  "Силлабус",
  "Лекция",
  "Лабораторная",
] as const;
export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number];

/** Учебный материал преподавателя; файл — в Storage (bucket «materials»). */
export type Material = {
  id: string;
  teacherId: string;
  /** null — для всех групп преподавателя */
  group: string | null;
  /** Дисциплина (из задания или основная у преподавателя для группы) */
  subjectId: string | null;
  /** Файл ТЗ к заданию; null — просто материал */
  assignmentId: string | null;
  /** Модуль (у ТЗ — модуль задания); null — «Общее» (для всех групп) */
  moduleId: string | null;
  category: MaterialCategory;
  /** Исходное имя файла */
  name: string;
  storagePath: string;
  size: number;
  createdAt: string;
};

export type Assignment = {
  id: string;
  /** Модуль; группа и дисциплина — его */
  moduleId: string;
  subjectId: string;
  group: string;
  teacherId: string;
  title: string;
  /** Условие; "" — без описания */
  description: string;
  /** ISO */
  deadline: string;
  /** Максимальный балл (1–100); оценка за сдачу — от 0 до него */
  maxScore: number;
};

/** Новое задание или правка (преподаватель — текущий). */
export type AssignmentInput = {
  /** Модуль; нет — первый нескрытый модуль группы × дисциплины (как в базе) */
  moduleId?: string;
  group: string;
  subjectId: string;
  title: string;
  description: string;
  /** ISO */
  deadline: string;
  maxScore: number;
};

export const SUBMISSION_STATUSES = [
  "На проверке",
  "Проверено",
  "На доработке",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

/**
 * Сдача решения студентом: файл (Storage, bucket «submissions») и/или текст.
 * Без файла fileName, storagePath и size — null.
 */
export type Submission = {
  id: string;
  assignmentId: string;
  studentId: string;
  fileName: string | null;
  storagePath: string | null;
  size: number | null;
  /** Текстовый ответ; "" — без текста */
  answer: string;
  status: SubmissionStatus;
  grade: number | null;
  feedback: string;
  /** ISO */
  submittedAt: string;
  /** Когда проверено (ISO); нет — ещё не проверено */
  reviewedAt?: string;
};

export type ReviewInput =
  | { decision: "accept"; grade: number; comment: string }
  | { decision: "return"; comment: string };

// ─── Тесты ─────────────────────────────────────────────────────────────────

/** «Черновик» видит только автор; студенту — с публикации. */
export type TestStatus = "Черновик" | "Активен" | "Завершен";

/**
 * Тип теста: результат РК1 / РК2 / экзамена / сессии — подсказка с
 * «Подставить» в соответствующей колонке ведомости (сессия — в «Экзамен»).
 */
export const TEST_KINDS = [
  "Обычный",
  "РК1",
  "РК2",
  "Экзамен",
  "Сессия",
] as const;
export type TestKind = (typeof TEST_KINDS)[number];

export type Test = {
  id: string;
  title: string;
  subjectId: string;
  group: string;
  teacherId: string;
  timeLimit: number;
  status: TestStatus;
  /** Тип; меняет только автор */
  kind: TestKind;
  /** Когда запущена сессия (ISO); у черновика — когда создан */
  startedAt: string;
};

/** Вопрос без правильных ответов — их студент не видит. */
export type TestQuestion = {
  id: string;
  testId: string;
  position: number;
  text: string;
  options: string[];
};

/** Правильные варианты (индексы с 0). Доступны только автору теста. */
export type TestKey = { questionId: string; correct: number[] };

/**
 * Вопрос в разборе (test_review): студенту — свой ответ, ключ — только после
 * завершения теста (иначе null); автору — ключ без ответа.
 */
export type TestReviewQuestion = {
  id: string;
  position: number;
  text: string;
  options: string[];
  answer: number[] | null;
  correct: number[] | null;
};

export type TestResult = {
  id: string;
  testId: string;
  studentId: string;
  /** id вопроса → выбранные варианты */
  answers: Record<string, number[]>;
  correct: number;
  total: number;
  score: number;
  timedOut: boolean;
  submittedAt: string;
};

export type TestInput = {
  title: string;
  subjectId: string;
  group: string;
  timeLimit: number;
  kind: TestKind;
  questions: { text: string; options: string[]; correct: number[] }[];
};

// ─── Цифровой деканат ──────────────────────────────────────────────────────

export const DOCUMENT_TYPES = ["Справка с места учебы", "Транскрипт"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const REQUEST_LANGUAGES = {
  ru: "Русский",
  kk: "Казахский",
  en: "Английский",
} as const;
export type RequestLanguage = keyof typeof REQUEST_LANGUAGES;

export type DeanRequest = {
  /** «R-1043» */
  id: string;
  studentId: string;
  type: DocumentType;
  purpose: string;
  language: RequestLanguage;
  format: "Электронный" | "Бумажный";
  status: "В обработке" | "Готово" | "Отклонено";
  createdAt: string;
};
export type DeanRequestInput = Pick<
  DeanRequest,
  "type" | "purpose" | "language" | "format"
>;

/** Запись ленты «Последние действия» (в Supabase — из audit_log). */
export type ActivityEntry = {
  id: string;
  text: string;
  /** ISO */
  at: string;
};

export type Database = {
  version: number;
  /** Настройки учреждения (одна запись) */
  institution: Institution;
  students: Student[];
  teachers: Teacher[];
  /** По названию */
  departments: Department[];
  /** По названию */
  specialties: Specialty[];
  groups: Group[];
  rooms: Room[];
  subjects: Subject[];
  curriculum: CurriculumItem[];
  lessons: Lesson[];
  grades: Grade[];
  attendance: AttendanceRecord[];
  /** Новые сверху. */
  notifications: Notification[];
  /** Своя лента уведомлений, новые сверху (последние INBOX_LIMIT). */
  inbox: InboxItem[];
  /** Новые сверху. */
  activity: ActivityEntry[];
  /** По порядку (position), затем по созданию */
  modules: Module[];
  moduleVideos: ModuleVideo[];
  materials: Material[];
  assignments: Assignment[];
  submissions: Submission[];
  tests: Test[];
  testQuestions: TestQuestion[];
  testKeys: TestKey[];
  testResults: TestResult[];
  deanRequests: DeanRequest[];
};

// ─── Обращения в поддержку (support_tickets) ────────────────────────────────

export type SupportTicketStatus = "new" | "in_progress" | "done";

/** Своё обращение («Мои обращения»): видно только автору и разработчику. */
export type SupportTicket = {
  id: string;
  createdAt: string;
  message: string;
  page: string;
  status: SupportTicketStatus;
  /** Ответ разработчика */
  devReply: string | null;
  repliedAt: string | null;
};

/** «Сообщить о проблеме»: текст + что подставляется само. */
export type SupportTicketInput = {
  message: string;
  page: string;
  userAgent: string;
  appVersion: string;
};
