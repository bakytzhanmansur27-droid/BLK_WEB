import {
  BACKGROUND_STORAGE_KEY,
  DEMO_PHOTO_PATH,
  NO_BACKGROUND,
  rawPrefs,
  type BackgroundPhoto,
  type BackgroundPrefs,
} from "@/lib/background-prefs";
import {
  materialPath,
  submissionPath,
  type FileKind,
  type OnProgress,
} from "./files";
import {
  institutionError,
  LOGO_MAX_BYTES,
  LOGO_TYPES,
  PERSONAL_ACCENT_KEY,
  toAccentId,
  type AccentId,
  type InstitutionInput,
} from "./institution";
import {
  attendanceCode,
  attendanceWindow,
  isPresentStatus,
  LATE_AFTER_MIN,
  lessonEndsAt,
  normalizeAttendanceCode,
  QR_CODE_ATTEMPTS_WINDOW_MS,
  QR_CODE_ERRORS,
  QR_CODE_MAX_ATTEMPTS,
  QR_ERRORS,
  QR_OPEN_ERRORS,
  QR_ROTATE_SEC,
  qrWindow,
  signAttendance,
  type AttendanceSession,
  type AttendanceSummary,
  type AttendanceToken,
  type QrMarkResult,
} from "./attendance";
import {
  addDays,
  almatyDate,
  almatyIso,
  almatyMinutes,
  byNewest,
  editableTerms,
  GRADE_GRACE_DAYS,
  isoDate,
  sameTerm,
  termKey,
  slots,
  toMinutes,
  weekdayIndex,
} from "./calendar";
import {
  readSettings,
  type AppSettings,
  type MyProfile,
} from "./profile";
import {
  groupsToCreate,
  studentImportPlan,
  validateGroups,
  validateSpecialties,
  validateTeachers,
  type GroupImportReport,
  type SpecialtyImportReport,
  type ImportKind,
  type ImportReport,
  type InviteResult,
  type NewGroupOptions,
  type RawRow,
  type StudentImport,
  type TeacherImport,
  type ValidatedRow,
} from "./import";
import type {
  ScheduleImportPayload,
  ScheduleImportReport,
} from "./schedule-import";
import {
  curriculumReport,
  planCurriculum,
  type CurriculumImportReport,
} from "./curriculum-import";
import {
  importActivityText,
  lessonConflictDetails,
  scheduleActivityText,
  materialSubject,
  peopleLabel,
  type LessonConflict,
  nextStudentId,
  nextTeacherId,
  teacherSubjectsByGroup,
} from "./selectors";
import {
  compareGroupCodes,
  groupCodeError,
  normalizeGroupCode,
} from "./groups";
import { assignIds } from "./codes";
import {
  compareDepartments,
  departmentNameError,
  normalizeDepartmentName,
} from "./departments";
import {
  compareSpecialties,
  normalizeSpecialtyText,
  specialtyErrors,
} from "./specialties";
import {
  compareModules,
  DEFAULT_MODULE_TITLE,
  defaultModule,
  moduleError,
  SUBMISSION_ANSWER_MAX,
  teacherModules,
  nextModulePosition,
  videoTitleError,
  youtubeId,
} from "./modules";
import { demoInbox } from "./inbox";
import { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "./session";
import type { DataStore } from "./store";
import { requestCode, requestNumber } from "./supabase-map";
import type {
  Assignment,
  AssignmentInput,
  AttendanceRecord,
  AttendanceStatus,
  CurriculumInput,
  CurriculumItem,
  Database,
  DeanRequest,
  DeanRequestInput,
  Department,
  Specialty,
  SpecialtyInput,
  Grade,
  Group,
  GroupInput,
  Lesson,
  LessonInput,
  Material,
  MaterialCategory,
  Module,
  ModuleInput,
  ModuleVideo,
  AnnouncementStats,
  Notification,
  NotificationInput,
  ReviewInput,
  Room,
  RoomInput,
  Student,
  StudentBulkPatch,
  StudentInput,
  Submission,
  Teacher,
  TeacherBulkPatch,
  TeacherInput,
  Test,
  TestInput,
  TestKind,
  TestResult,
  TestReviewQuestion,
  SupportTicket,
  SupportTicketInput,
} from "./types";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

export type MaterialInput = {
  file: File;
  category: MaterialCategory;
  /** null — для всех групп («Общее»; при задании и модуле — их группа) */
  group: string | null;
  /** Прикрепить как файл ТЗ к заданию */
  assignmentId?: string | null;
  /** Файл модуля (группа и дисциплина — модуля) */
  moduleId?: string | null;
  /** Дисциплина «Общего»; нет — основная у преподавателя для группы */
  subjectId?: string | null;
};

/**
 * Сдача решения: файл и/или текст. file: новый файл, null — без файла,
 * "keep" — оставить файл прежней сдачи (пересдача только текста).
 */
export type SolutionInput = { file: File | null | "keep"; answer: string };

/** Видео YouTube в модуль: ссылка (или id ролика) и название. */
export type ModuleVideoInput = { title: string; url: string };

/** Ответы на тест: id вопроса → выбранные варианты (индексы с 0). */
export type TestAnswers = Record<string, number[]>;

/**
 * Порядок теста этого студента (start_test / test_attempt, миграция
 * 20261103120000_test_shuffle): вопросы по порядку показа, у каждого —
 * исходные индексы вариантов в порядке показа. null — исходный порядок.
 * Ответы всегда отправляются в исходных индексах.
 */
export type TestOrder = { q: string; o: number[] }[];

/** Ручная отметка в журнале (method = manual). */
export type AttendanceEntry = {
  studentId: string;
  status: AttendanceStatus;
  score?: number;
};

/** Почему push недоступен без базы. */
export const PUSH_DEMO_ERROR = () => tr("errors.api.push_rabotaet_tolko_s_podklyuchennoy");

/** Почему обращения недоступны без базы. */
export const SUPPORT_DEMO_ERROR = () => tr("errors.api.v_demo_rezhime_obrascheniya_ne");

/** Подписка браузера на Web Push (PushSubscription.toJSON()). */
export type PushSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
};

/**
 * Точка доступа к данным для компонентов.
 * Две реализации с одним интерфейсом: localStorage (ниже) и Supabase
 * (./supabase). Изменяющие методы возвращают Promise и бросают DataError.
 */
/** Демо: своё фото фона (blk:* — стирается при выходе). */
const DEMO_PHOTO_KEY = "blk:background-photo";

export type DataApi = {
  /** Откуда данные: браузер или база Supabase. */
  source: "local" | "supabase";

  // Чтение (синхронный снимок; реактивно — через хуки из ./hooks)
  getSnapshot: () => Database;
  getStudents: () => Student[];
  getStudent: (id: string) => Student | undefined;
  getTeachers: () => Teacher[];
  getTeacher: (id: string) => Teacher | undefined;
  getGroups: () => Database["groups"];
  getRooms: () => Database["rooms"];
  getSubjects: () => Database["subjects"];
  getCurriculum: () => CurriculumItem[];
  getLessons: () => Lesson[];
  getGrades: () => Database["grades"];
  getAttendance: () => AttendanceRecord[];
  getNotifications: () => Notification[];

  // Студенты
  createStudent: (input: StudentInput) => Promise<Student>;
  updateStudent: (id: string, patch: Partial<StudentInput>) => Promise<void>;
  deleteStudents: (ids: string[]) => Promise<Student[]>;
  restoreStudents: (students: Student[]) => Promise<void>;
  /** Перевод в группу / смена статуса выбранных */
  updateStudents: (ids: string[], patch: StudentBulkPatch) => Promise<void>;
  /** В архив: скрыть из списков, оценки и посещаемость остаются */
  archiveStudents: (ids: string[]) => Promise<Student[]>;
  unarchiveStudents: (ids: string[]) => Promise<void>;

  // Преподаватели
  createTeacher: (input: TeacherInput) => Promise<Teacher>;
  updateTeacher: (id: string, patch: Partial<TeacherInput>) => Promise<void>;
  deleteTeacher: (id: string) => Promise<Teacher>;
  restoreTeacher: (teacher: Teacher, index: number) => Promise<void>;
  updateTeachers: (ids: string[], patch: TeacherBulkPatch) => Promise<void>;
  archiveTeachers: (ids: string[]) => Promise<Teacher[]>;
  unarchiveTeachers: (ids: string[]) => Promise<void>;

  /**
   * Импорт из Excel/CSV: проверка, запись, приглашения добавленным.
   * В Supabase всё делает сервер (/api/admin/import, секретный ключ).
   * Студенты: группы, которых нет в системе, создаются вместе со
   * студентами в одной транзакции (`groups` — NewGroupOptions).
   */
  importPeople: (
    kind: ImportKind,
    rows: RawRow[],
    groups?: NewGroupOptions,
  ) => Promise<ImportReport>;
  /**
   * Импорт групп из Excel/CSV (validateGroups): все проверенные группы
   * создаются вместе или ни одной (/api/admin/import-groups).
   */
  importGroups: (rows: RawRow[]) => Promise<GroupImportReport>;
  /**
   * Импорт, копирование и очистка расписания (план — planSchedule /
   * clearGroupPayload): новые дисциплины и аудитории, удаление, изменение
   * и добавление пар — одной транзакцией (RPC import_schedule).
   */
  importSchedule: (
    payload: ScheduleImportPayload,
  ) => Promise<ScheduleImportReport>;
  /** Создать аккаунт и отправить приглашение (или повторно), привязать запись. */
  invitePeople: (kind: ImportKind, ids: string[]) => Promise<InviteResult[]>;

  /** Записать в журнал выгрузку списка (сам файл собирается в браузере) */
  /** analytics — выгрузка «Аналитики»: ids — студенты из групп риска */
  logExport: (
    list: "students" | "teachers" | "analytics" | "certificates" | "payments",
    ids: string[],
  ) => Promise<void>;

  // Группы (код группы — ключ; patch.id — переименование: ссылки
  // студентов, пар, заданий, тестов… переходят на новый код)
  createGroup: (input: GroupInput) => Promise<Group>;
  updateGroup: (id: string, patch: Partial<GroupInput>) => Promise<void>;
  deleteGroup: (id: string) => Promise<Group>;
  restoreGroup: (group: Group) => Promise<void>;

  // Кафедры (у преподавателей — название: переименование меняет и их)
  createDepartment: (name: string) => Promise<Department>;
  updateDepartment: (id: string, name: string) => Promise<void>;
  deleteDepartment: (id: string) => Promise<Department>;
  restoreDepartment: (department: Department) => Promise<void>;

  // Специальности (образовательные программы)
  createSpecialty: (input: SpecialtyInput) => Promise<Specialty>;
  updateSpecialty: (id: string, input: SpecialtyInput) => Promise<void>;
  deleteSpecialty: (id: string) => Promise<Specialty>;
  restoreSpecialty: (specialty: Specialty) => Promise<void>;
  /**
   * Импорт из Excel/CSV (validateSpecialties): все проверенные строки
   * записываются вместе или ни одна (один insert).
   */
  importSpecialties: (rows: RawRow[]) => Promise<SpecialtyImportReport>;

  // Аудитории
  createRoom: (input: RoomInput) => Promise<Room>;
  updateRoom: (id: string, patch: Partial<RoomInput>) => Promise<void>;
  deleteRoom: (id: string) => Promise<Room>;
  restoreRoom: (room: Room) => Promise<void>;

  // Учебный план
  createCurriculumItem: (input: CurriculumInput) => Promise<CurriculumItem>;
  updateCurriculumItem: (
    id: string,
    patch: Partial<CurriculumInput>,
  ) => Promise<void>;
  deleteCurriculumItem: (id: string) => Promise<CurriculumItem>;
  restoreCurriculumItem: (item: CurriculumItem) => Promise<void>;
  /**
   * Несколько строк плана одним insert — все или ни одной
   * («Скопировать план из группы», curriculumCopyPlan).
   */
  createCurriculumItems: (
    inputs: CurriculumInput[],
  ) => Promise<CurriculumItem[]>;
  /** Убрать строки плана (отмена копирования) */
  deleteCurriculumItems: (ids: string[]) => Promise<void>;
  /**
   * Импорт из Excel/CSV (planCurriculum): новые дисциплины, затем строки
   * плана — новые добавляются, существующие (группа × семестр × дисциплина)
   * обновляются. Строка с ошибкой (в файле или в базе) пропускается,
   * остальные записываются — она попадает в skipped отчёта.
   */
  importCurriculum: (rows: RawRow[]) => Promise<CurriculumImportReport>;

  // Расписание. Конфликты (преподаватель, аудитория, группа, вместимость)
  // бросают LessonConflictError, пока не передано confirmConflicts.
  createLesson: (
    input: LessonInput,
    options?: LessonSaveOptions,
  ) => Promise<Lesson>;
  updateLesson: (
    id: string,
    input: LessonInput,
    options?: LessonSaveOptions,
  ) => Promise<void>;
  deleteLesson: (id: string) => Promise<Lesson>;
  /** «Отменить» удаление: пара возвращается как была, даже с конфликтом. */
  restoreLesson: (lesson: Lesson) => Promise<void>;

  // Профиль студента в мобильном приложении (lib/data/profile.ts)
  getMyProfile: () => Promise<MyProfile>;
  /** Настройки; undefined — не менять. */
  updateMyProfile: (patch: {
    settings?: AppSettings;
  }) => Promise<MyProfile>;
  /** Фото уже обрезано и сжато (JPEG AVATAR_SIZE²). */
  uploadAvatar: (image: Blob) => Promise<void>;
  removeAvatar: () => Promise<void>;
  /**
   * Фото преподавателя (миграция 20261109120000_teacher_avatar): только своё,
   * та же обрезка и ограничения, что у студента. Возвращает новый путь.
   */
  uploadTeacherAvatar: (image: Blob) => Promise<string>;
  removeTeacherAvatar: () => Promise<void>;
  /** Путь к своему фото; нет фото (или колонки в базе ещё нет) — null. */
  getMyTeacherAvatar: () => Promise<string | null>;
  /** Ссылка на фото по avatarPath (временная, с кешем). */
  getAvatarUrl: (path: string) => Promise<string>;
  /**
   * Личный акцент (миграция 20261118120000_personal_accent): нет выбора или
   * колонки в базе ещё нет — null, показывается акцент учреждения.
   */
  getMyAccent: () => Promise<AccentId | null>;
  /** null — снова акцент учреждения. Кеш на устройстве — setPersonalAccent(). */
  setMyAccent: (accent: AccentId | null) => Promise<void>;
  /**
   * Фон кабинета (миграции 20261203120000_ui_prefs,
   * 20261208120000_student_background_photo): нет строки или таблицы ещё
   * нет — «Без фона». Как сохранено — normalizePrefs() у вызывающего. Кеш на
   * устройстве — setPersonalBackground().
   */
  getMyBackground: () => Promise<BackgroundPrefs>;
  /** Сохранить выбор и ползунки; backgroundId null — «Без фона». */
  setMyBackground: (prefs: BackgroundPrefs) => Promise<void>;
  /**
   * Загрузить своё фото (уже сжатое, lib/image-compress.ts) в
   * student-backgrounds/{uid}/bg.{ext} и выбрать его. Прежний файл с другим
   * расширением удаляется. Возвращает путь и версию.
   */
  uploadBackgroundPhoto: (
    blob: Blob,
    ext: "webp" | "jpg",
  ) => Promise<BackgroundPhoto>;
  /** Удалить своё фото — и «Без фона». */
  deleteBackgroundPhoto: () => Promise<void>;
  /** Временная ссылка на фото (в демо — data: URL). */
  getBackgroundPhotoUrl: (path: string) => Promise<string>;
  changePassword: (current: string, next: string) => Promise<void>;

  // Настройки учреждения (lib/data/institution.ts) — только админ.
  // Изменение формулы итога пересчитывает grades.final в базе (в audit_log — сколько).
  updateInstitution: (input: InstitutionInput) => Promise<void>;
  /** Логотип: файл → Storage (branding), null — убрать. */
  setInstitutionLogo: (file: File | null) => Promise<void>;

  // Ведомость: РК1/РК2/экзамен по дисциплине (null — не выставлено).
  // Только переданные студенты; преподаватель — лишь своих дисциплин.
  saveGrades: (subjectId: string, entries: Grade[]) => Promise<void>;

  // Журнал. Сохраняет только переданные строки (вручную), остальные не трогает.
  saveAttendance: (
    lessonId: string,
    date: string,
    entries: AttendanceEntry[],
  ) => Promise<void>;

  // Посещаемость по QR (lib/data/attendance.ts)
  /** Преподаватель: открыть отметку на своей паре сегодня (или продолжить открытую). */
  openAttendanceSession: (lessonId: string) => Promise<AttendanceSession>;
  /** Текущий токен для QR — меняется каждые QR_ROTATE_SEC секунд. */
  getAttendanceToken: (sessionId: string) => Promise<AttendanceToken>;
  /** Завершить: не отметившиеся получают «Отсутствовал». */
  closeAttendanceSession: (sessionId: string) => Promise<AttendanceSummary>;
  /** Студент: отметиться по токену из QR. Ошибки — QR_ERRORS. */
  /** claim — пропуск, выданный до входа (кука ATTEND_CLAIM_COOKIE). */
  markAttendanceByQr: (
    token: string,
    claim?: string | null,
  ) => Promise<QrMarkResult>;
  /** Студент: отметиться запасным кодом с экрана преподавателя. Ошибки — QR_CODE_ERRORS. */
  markAttendanceByCode: (code: string) => Promise<QrMarkResult>;

  // Оповещения. Админ — кому угодно, преподаватель — только своим группам (RLS).
  sendNotification: (input: NotificationInput) => Promise<Notification>;
  /** Сколько получили и прочитали: админ — все объявления, преподаватель — свои. */
  getAnnouncementStats: () => Promise<AnnouncementStats>;

  // Центр уведомлений (lib/data/inbox.ts). Уведомления создаёт база.
  /** Отметить свои прочитанными; null — все. */
  markInboxRead: (ids: string[] | null) => Promise<void>;
  /**
   * Перечитать свою ленту — подстраховка к Realtime (возврат в приложение,
   * раз в минуту). В localStorage — ничего не делает.
   */
  refreshInbox: () => Promise<void>;
  /** Напоминания о дедлайнах (notify_deadlines; обычно — pg_cron раз в час). */
  checkDeadlines: () => Promise<void>;

  // Web Push (lib/push). Только с Supabase; в демо — DataError.
  /** Подписать этот браузер на push вошедшего (повторно — обновить). */
  savePushSubscription: (input: PushSubscriptionInput) => Promise<void>;
  /** Удалить подписку этого браузера (свою). */
  deletePushSubscription: (endpoint: string) => Promise<void>;

  // Поддержка (support_tickets, миграция 20261022120000_dev_panel). Только с Supabase.
  /** «Сообщить о проблеме»: не чаще 5 в час. */
  createSupportTicket: (input: SupportTicketInput) => Promise<void>;
  /** Свои обращения с ответами разработчика, новые сверху. */
  getMySupportTickets: () => Promise<SupportTicket[]>;

  // Материалы и задания (файлы — в Storage)
  uploadMaterial: (
    input: MaterialInput,
    onProgress?: OnProgress,
  ) => Promise<Material>;
  deleteMaterial: (id: string) => Promise<Material>;
  restoreMaterial: (material: Material) => Promise<void>;
  /**
   * Прикрепить уже загруженный материал к заданию: новая запись на тот же
   * файл, исходный материал остаётся где был (например, для всех групп).
   */
  attachMaterial: (materialId: string, assignmentId: string) => Promise<void>;
  /**
   * Открепить файл от задания: копия-ссылка удаляется (файл остаётся у
   * исходного материала), единственная запись становится обычным материалом.
   */
  detachMaterial: (materialId: string) => Promise<void>;
  // Модули курса текущего преподавателя: только свои группы × дисциплины
  createModule: (input: ModuleInput) => Promise<Module>;
  /** Название, описание, контрольная точка (группа и дисциплина — как были). */
  updateModule: (id: string, input: ModuleInput) => Promise<void>;
  setModuleHidden: (id: string, hidden: boolean) => Promise<void>;
  /** На одну позицию вверх (-1) или вниз (1). */
  moveModule: (id: string, delta: -1 | 1) => Promise<void>;
  /**
   * Копия в другую свою группу той же дисциплины: файлы (те же объекты),
   * видео, задания с ТЗ; копия скрыта, прошедшие сроки — через неделю.
   */
  copyModule: (id: string, group: string) => Promise<Module>;
  /** Вместе с файлами, видео, заданиями и сдачами (без «Отменить»). */
  deleteModule: (id: string) => Promise<void>;
  addModuleVideo: (
    moduleId: string,
    input: ModuleVideoInput,
  ) => Promise<ModuleVideo>;
  deleteModuleVideo: (id: string) => Promise<void>;
  /** Задания текущего преподавателя: только свои группы × дисциплины. */
  createAssignment: (input: AssignmentInput) => Promise<Assignment>;
  updateAssignment: (id: string, input: AssignmentInput) => Promise<void>;
  /** Вместе со сдачами и их файлами; материалы остаются без задания. */
  deleteAssignment: (id: string) => Promise<void>;
  /** Сдать или пересдать решение текущего студента (файл и/или текст). */
  submitSolution: (
    assignmentId: string,
    input: SolutionInput,
    onProgress?: OnProgress,
  ) => Promise<Submission>;
  reviewSubmission: (id: string, review: ReviewInput) => Promise<void>;
  /** Временная ссылка на скачивание файла с исходным именем. */
  getFileUrl: (
    kind: FileKind,
    storagePath: string,
    fileName: string,
  ) => Promise<string>;

  // Тесты
  publishTest: (input: TestInput) => Promise<Test>;
  /**
   * Свой черновик: id = null — новый, иначе переписывается целиком (вопросы
   * и ключи). Опубликованный тест так не изменить. В Supabase — save_test_draft().
   */
  saveTestDraft: (id: string | null, input: TestInput) => Promise<Test>;
  /**
   * Тип своего теста (и опубликованного): РК1 / РК2 / экзамен / сессия —
   * подсказка в ведомости. В базе менять тип может только автор.
   */
  setTestKind: (id: string, kind: TestKind) => Promise<void>;
  /** Черновик → активный тест (время запуска — сейчас). */
  publishTestDraft: (id: string) => Promise<void>;
  deleteTestDraft: (id: string) => Promise<void>;
  finishTest: (id: string) => Promise<void>;
  /**
   * Студент начинает тест: сервер запоминает время начала (повторно — то же)
   * и возвращает, сколько секунд осталось. Лимит проверяет submit_test().
   */
  startTest: (
    testId: string,
  ) => Promise<{ remainingSec: number; order: TestOrder | null }>;
  /**
   * Начатый, но не сданный тест: сколько секунд осталось по часам сервера
   * (null — не начинал). Попытку не создаёт — для продолжения после перезагрузки.
   */
  getTestAttempt: (
    testId: string,
  ) => Promise<{ remainingSec: number; order: TestOrder | null } | null>;
  /** Балл считает сервер по ключам (в Supabase — submit_test()). */
  submitTest: (
    testId: string,
    answers: TestAnswers,
    timedOut: boolean,
  ) => Promise<TestResult>;
  /**
   * Разбор сданного теста: вопросы, ответ студента, правильные варианты —
   * только после завершения теста (до этого `correct` = null). Вопросы
   * завершённого теста студент получает только так (RLS test_questions — активные).
   */
  getTestReview: (testId: string) => Promise<TestReviewQuestion[]>;

  // Деканат
  createDeanRequest: (input: DeanRequestInput) => Promise<DeanRequest>;

  /**
   * Перечитать данные (после входа). role — роль из ответа входа: снимок
   * этой роли просится сразу, параллельно с профилем. В localStorage —
   * ничего не делает.
   */
  reload: (options?: {
    role?: "admin" | "teacher" | "student" | "developer" | null;
  }) => Promise<void>;

  /** Только для localStorage; в Supabase бросает DataError. */
  resetDemoData: () => Promise<void>;
};

/** Правильно ли отвечено: множества вариантов совпадают. */
export function isCorrectAnswer(answer: number[] = [], key: number[] = []) {
  const a = [...new Set(answer)].sort();
  const k = [...new Set(key)].sort();
  return a.length === k.length && a.every((v, i) => v === k[i]);
}

/** Демо-режим: сколько «деканат» готовит документ. */
const DEMO_REQUEST_MS = 8000;

/** Демо-режим: имитация загрузки файла с прогрессом. */
function simulateUpload(onProgress?: OnProgress) {
  return new Promise<void>((resolve) => {
    let progress = 0;
    const timer = setInterval(() => {
      progress = Math.min(100, progress + 8 + Math.random() * 16);
      onProgress?.(progress);
      if (progress >= 100) {
        clearInterval(timer);
        resolve();
      }
    }, 150);
  });
}

export class DataError extends Error {}

export type LessonSaveOptions = {
  /** «Всё равно сохранить»: сохранить, несмотря на конфликты */
  confirmConflicts?: boolean;
};

/** Пару не сохранили из-за конфликтов — их список для предупреждения. */
export class LessonConflictError extends DataError {
  constructor(readonly conflicts: LessonConflict[]) {
    super(tr("errors.api.konflikt_raspisaniya", { join: conflicts.map((c) => c.text).join("; ") }));
  }
}

/** Проверка перед сохранением пары (в базе её повторяет триггер). */
export function checkLesson(
  db: Database,
  input: LessonInput,
  options: LessonSaveOptions = {},
  ignoreId?: string,
) {
  if (
    !Number.isInteger(input.slot) ||
    input.slot < 0 ||
    input.slot >= slots().length
  )
    throw new DataError(
      tr("errors.api.takoy_pary_net_v_raspisanii", { count: slots().length }),
    );
  if (options.confirmConflicts) return;
  const conflicts = lessonConflictDetails(db, input, ignoreId);
  if (conflicts.length) throw new LessonConflictError(conflicts);
}

/** Отметки посещаемости привязаны к дню недели пары. */
export function checkLessonDayChange(
  db: Database,
  lesson: Lesson,
  input: LessonInput,
) {
  if (
    input.day !== lesson.day &&
    db.attendance.some((r) => r.lessonId === lesson.id)
  )
    throw new DataError(
      tr("errors.api.u_pary_est_otmetki_poseschaemosti"),
    );
}

/** Сколько пар занято в расписании (номер последней занятой пары). */
export function usedSlotCount(db: Database) {
  return db.lessons.reduce((n, l) => Math.max(n, l.slot + 1), 0);
}

/** Проверка настроек учреждения — общая для обеих реализаций. */
export function checkInstitution(db: Database, input: InstitutionInput) {
  const error = institutionError(input, usedSlotCount(db));
  if (error) throw new DataError(error);
}

/** Логотип: формат и размер — как ограничения бакета branding. */
export function checkLogo(file: File) {
  if (!LOGO_TYPES.includes(file.type))
    throw new DataError(tr("errors.api.logotip_png_jpeg_ili_webp"));
  if (file.size > LOGO_MAX_BYTES)
    throw new DataError(tr("errors.api.logotip_ne_bolshe_1_mb"));
}

export function assertUniqueEmail(
  list: { id: string; email: string }[],
  email: string,
  exceptId?: string,
) {
  if (
    list.some(
      (x) => x.id !== exceptId && x.email.toLowerCase() === email.toLowerCase(),
    )
  )
    throw new DataError(tr("errors.api.takoy_email_uzhe_ispolzuetsya"));
}

/** Демо: фото преподавателя (data: URL). */
const TEACHER_AVATAR_KEY = "blk:teacher-avatar";

// ─── Проверки справочников (общие для localStorage и Supabase) ─────────────

/**
 * Группа: код (groupCodeError), куратор и староста существуют.
 * `currentId` — код группы до правки (переименование), у новой — нет.
 * group.id уже нормализован (normalizeGroupCode).
 */
export function checkGroup(
  db: Database,
  group: GroupInput,
  currentId?: string,
) {
  const codeError = groupCodeError(db.groups, group.id, currentId);
  if (codeError) throw new DataError(codeError);
  if (group.curatorId && !db.teachers.some((t) => t.id === group.curatorId))
    throw new DataError(tr("errors.api.kurator_ne_nayden_sredi_prepodavateley"));
  if (
    group.specialtyId &&
    !db.specialties.some((s) => s.id === group.specialtyId)
  )
    throw new DataError(tr("errors.api.specialnost_ne_naydena_obnovite_stranicu"));
  const roster = currentId ?? group.id;
  if (
    group.headmanId &&
    !db.students.some((s) => s.id === group.headmanId && s.group === roster)
  )
    throw new DataError(tr("errors.api.starosta_dolzhen_byt_studentom_gruppy", { id: group.id }));
}

/** Группы в снимке — в естественном порядке кодов (списки выбора, фильтры). */
export function sortGroups<T extends { id: string }>(groups: T[]): T[] {
  return [...groups].sort((a, b) => compareGroupCodes(a.id, b.id));
}

/** Переименование группы в снимке — как каскад ссылок в базе. */
export function renameGroupRefs(
  d: Database,
  from: string,
  to: string,
): Database {
  if (from === to) return d;
  const move = <T extends { group: string | null }>(list: T[]) =>
    list.map((x) => (x.group === from ? { ...x, group: to } : x));
  return {
    ...d,
    students: move(d.students),
    curriculum: move(d.curriculum),
    lessons: move(d.lessons),
    modules: move(d.modules),
    materials: move(d.materials),
    assignments: move(d.assignments),
    tests: move(d.tests),
    notifications: d.notifications.map((n) =>
      n.recipient === `group:${from}` ? { ...n, recipient: `group:${to}` } : n,
    ),
  };
}

/** Удалять можно только пустую группу: иначе каскадом уйдут пары и оценки. */
export function checkGroupDelete(db: Database, id: string) {
  const students = db.students.filter((s) => s.group === id).length;
  if (students)
    throw new DataError(
      tr("errors.api.v_gruppe_studentov_snachala_perevedite", { students }),
    );
  const lessons = db.lessons.filter((l) => l.group === id).length;
  if (lessons)
    throw new DataError(
      tr("errors.api.u_gruppy_par_v_raspisanii", { lessons }),
    );
}

export function checkRoom(db: Database, room: RoomInput, exceptId?: string) {
  const name = room.name.trim().toLowerCase();
  if (db.rooms.some((r) => r.id !== exceptId && r.name.toLowerCase() === name))
    throw new DataError(tr("errors.api.auditoriya_uzhe_est", { name: room.name }));
}

export function checkRoomDelete(db: Database, id: string) {
  const lessons = db.lessons.filter((l) => l.roomId === id).length;
  if (lessons)
    throw new DataError(
      tr("errors.api.v_auditorii_par_po_raspisaniyu", { lessons }),
    );
}

/** Кафедра: название (departmentNameError — как check и индекс в базе). */
export function checkDepartment(db: Database, name: string, exceptId?: string) {
  const error = departmentNameError(db.departments, name, exceptId);
  if (error) throw new DataError(error);
}

/**
 * Удалить можно только кафедру без преподавателей (и архивных: ссылка
 * остаётся) и без специальностей.
 */
export function checkDepartmentDelete(db: Database, id: string) {
  const name = db.departments.find((d) => d.id === id)?.name;
  const teachers = db.teachers.filter((t) => t.department === name).length;
  if (name && teachers)
    throw new DataError(
      tr("errors.api.na_kafedre_snachala_perevedite_ih", { name, peopleLabel: peopleLabel("teachers", teachers) }),
    );
  const specialties = db.specialties.filter(
    (s) => s.departmentId === id,
  ).length;
  if (specialties)
    throw new DataError(
      tr("errors.api.k_kafedre_privyazany_specialnosti_snacha", { name, specialties }),
    );
}

/** Поля специальности без лишних пробелов — как их хранит база. */
export function normalizeSpecialty(input: SpecialtyInput): SpecialtyInput {
  return {
    ...input,
    code: normalizeSpecialtyText(input.code),
    name: normalizeSpecialtyText(input.name),
  };
}

/** Удалить можно только специальность без групп (ссылка в базе — restrict). */
export function checkSpecialtyDelete(db: Database, id: string) {
  const groups = db.groups.filter((g) => g.specialtyId === id).length;
  if (groups)
    throw new DataError(
      tr("errors.api.k_specialnosti_privyazano_snachala_smeni", { peopleLabel: peopleLabel("groups", groups) }),
    );
}

/** Специальность: specialtyErrors() — как check и индексы в базе. */
export function checkSpecialty(
  db: Database,
  input: SpecialtyInput,
  exceptId?: string,
) {
  const errors = specialtyErrors(
    db.specialties,
    db.departments,
    input,
    exceptId,
  );
  const first =
    errors.name ?? errors.code ?? errors.duration ?? errors.department;
  if (first) throw new DataError(first);
}

/** Кафедра преподавателя — из справочника или пусто (без кафедры). */
export function checkTeacherDepartment(db: Database, department?: string) {
  if (department && !db.departments.some((d) => d.name === department))
    throw new DataError(tr("errors.api.kafedry_net_v_spravochnike", { department }));
}

/** id новой аудитории — её номер (как у существующих), без повторов. */
export function nextRoomId(db: Database, name: string) {
  const base = name.trim();
  let id = base;
  for (let n = 2; db.rooms.some((r) => r.id === id); n++) id = `${base}-${n}`;
  return id;
}

export const ASSIGNMENT_TITLE_MAX = 200;
export const ASSIGNMENT_DESCRIPTION_MAX = 5000;

/**
 * Задание преподавателя (как RLS и триггеры в базе): своя группа ×
 * дисциплина; новое — со сроком в будущем; у задания со сдачами группу и
 * дисциплину не сменить, максимальный балл — не ниже выставленных оценок.
 */
export function checkAssignment(
  db: Database,
  teacherId: string,
  input: AssignmentInput,
  existing?: Assignment,
  now = Date.now(),
) {
  const title = input.title.trim();
  if (!title) throw new DataError(tr("errors.api.vvedite_nazvanie_zadaniya"));
  if (title.length > ASSIGNMENT_TITLE_MAX)
    throw new DataError(
      tr("errors.api.nazvanie_ne_dlinnee_simvolov", { ASSIGNMENT_TITLE_MAX }),
    );
  if (input.description.length > ASSIGNMENT_DESCRIPTION_MAX)
    throw new DataError(
      tr("errors.api.opisanie_ne_dlinnee_simvolov", { ASSIGNMENT_DESCRIPTION_MAX }),
    );
  const teaches = teacherSubjectsByGroup(db, teacherId).find(
    (g) => g.group === input.group,
  );
  if (!teaches) throw new DataError(tr("errors.api.vy_ne_vedete_zanyatiya_u"));
  if (!teaches.subjectIds.includes(input.subjectId))
    throw new DataError(tr("errors.api.vy_ne_vedete_etu_disciplinu"));
  const deadline = Date.parse(input.deadline);
  if (Number.isNaN(deadline)) throw new DataError(tr("errors.api.ukazhite_dedlayn"));
  if (!existing && deadline <= now)
    throw new DataError(tr("errors.api.dedlayn_dolzhen_byt_v_buduschem"));
  if (
    !Number.isInteger(input.maxScore) ||
    input.maxScore < 1 ||
    input.maxScore > 100
  )
    throw new DataError(tr("errors.api.maksimalnyy_ball_celoe_chislo_ot"));
  if (existing) {
    if (existing.teacherId !== teacherId)
      throw new DataError(tr("errors.api.mozhno_menyat_tolko_svoi_zadaniya"));
    const subs = db.submissions.filter((s) => s.assignmentId === existing.id);
    if (
      subs.length &&
      (existing.group !== input.group || existing.subjectId !== input.subjectId)
    )
      throw new DataError(
        tr("errors.api.po_zadaniyu_uzhe_est_sdannye"),
      );
    const top = Math.max(-1, ...subs.map((s) => s.grade ?? -1));
    if (top > input.maxScore)
      throw new DataError(
        tr("errors.api.uzhe_vystavlena_ocenka_maksimalnyy_ball", { top }),
      );
  }
}

/** На тот же файл в Storage ссылается другая запись материалов. */
/**
 * Модуль: название и описание (как check modules_* в базе); новый — только
 * в своей группе × дисциплине (как teaches_subject в RLS).
 */
export function checkModule(
  db: Database,
  teacherId: string,
  input: ModuleInput,
  existing?: Module,
) {
  const error = moduleError(input);
  if (error) throw new DataError(error);
  if (existing) {
    if (existing.teacherId !== teacherId)
      throw new DataError(tr("errors.api.modul_ne_nayden"));
    return;
  }
  const teaches = teacherSubjectsByGroup(db, teacherId).some(
    (t) => t.group === input.group && t.subjectIds.includes(input.subjectId),
  );
  if (!teaches)
    throw new DataError(tr("errors.api.vy_ne_vedete_etu_disciplinu"));
}

/** Видео: название и ссылка YouTube; id ролика или ошибка. */
export function checkModuleVideo(input: ModuleVideoInput): string {
  const titleError = videoTitleError(input.title);
  if (titleError) throw new DataError(titleError);
  const id = youtubeId(input.url);
  if (!id)
    throw new DataError(
      tr("errors.api.nuzhna_ssylka_na_video_youtube"),
    );
  return id;
}

/**
 * Модуль для задания или файла группы без модуля — как default_module() в
 * базе: первый нескрытый модуль преподавателя, иначе новый «Материалы курса»
 * (created — его нужно добавить в снимок).
 */
export function placeInModule(
  db: Database,
  teacherId: string,
  group: string,
  subjectId: string,
): { moduleId: string; created: Module | null } {
  const found = defaultModule(db, teacherId, group, subjectId);
  if (found) return { moduleId: found.id, created: null };
  const created: Module = {
    id: crypto.randomUUID(),
    teacherId,
    group,
    subjectId,
    title: DEFAULT_MODULE_TITLE(),
    description: "",
    checkpoint: null,
    position: nextModulePosition(db, teacherId, group, subjectId),
    hidden: false,
    createdAt: new Date().toISOString(),
  };
  return { moduleId: created.id, created };
}

/**
 * Модуль задания (как assignments_sync_module() в базе): указан — группа и
 * дисциплина из него; нет или сменились группа / дисциплина — по умолчанию.
 */
export function assignmentModule(
  db: Database,
  teacherId: string,
  input: AssignmentInput,
  existing?: Assignment,
): {
  moduleId: string;
  group: string;
  subjectId: string;
  created: Module | null;
} {
  const target = input.moduleId
    ? db.modules.find((m) => m.id === input.moduleId)
    : undefined;
  if (input.moduleId) {
    if (target?.teacherId !== teacherId)
      throw new DataError(tr("errors.api.zadanie_mozhno_dobavit_tolko_v"));
    return {
      moduleId: target.id,
      group: target.group,
      subjectId: target.subjectId,
      created: null,
    };
  }
  if (
    existing &&
    existing.group === input.group &&
    existing.subjectId === input.subjectId
  )
    return {
      moduleId: existing.moduleId,
      group: existing.group,
      subjectId: existing.subjectId,
      created: null,
    };
  return {
    ...placeInModule(db, teacherId, input.group, input.subjectId),
    group: input.group,
    subjectId: input.subjectId,
  };
}

export function sharesFile(db: Database, material: Material) {
  return db.materials.some(
    (m) => m.id !== material.id && m.storagePath === material.storagePath,
  );
}

/**
 * Сдача: задание видно студенту (модуль не скрыт — как module_visible в
 * базе), оценённую не пересдать, нужен файл или текст (≤
 * SUBMISSION_ANSWER_MAX — check submissions_answer_length).
 */
export function checkSolution(
  db: Database,
  studentId: string,
  assignmentId: string,
  input: SolutionInput,
) {
  const group = db.students.find((s) => s.id === studentId)?.group;
  const assignment = db.assignments.find((a) => a.id === assignmentId);
  const owner = db.modules.find((m) => m.id === assignment?.moduleId);
  if (!assignment || assignment.group !== group || owner?.hidden)
    throw new DataError(tr("errors.api.zadanie_nedostupno"));
  const existing = db.submissions.find(
    (s) => s.assignmentId === assignmentId && s.studentId === studentId,
  );
  if (existing?.status === "Проверено")
    throw new DataError(tr("errors.api.rabota_uzhe_ocenena_peresdacha_zakryta"));
  if ([...input.answer].length > SUBMISSION_ANSWER_MAX)
    throw new DataError(tr("errors.api.otvet_ne_dlinnee_simvolov", { SUBMISSION_ANSWER_MAX }));
  const hasFile =
    input.file instanceof File ||
    (input.file === "keep" && !!existing?.storagePath);
  if (!hasFile && !input.answer.trim())
    throw new DataError(tr("errors.api.prikrepite_fayl_ili_napishite_otvet"));
  return existing;
}

/** Оценка за сдачу — целое от 0 до максимального балла задания. */
export function checkReview(
  db: Database,
  submissionId: string,
  review: ReviewInput,
) {
  if (review.decision !== "accept") return;
  const sub = db.submissions.find((s) => s.id === submissionId);
  const max =
    db.assignments.find((a) => a.id === sub?.assignmentId)?.maxScore ?? 100;
  if (!Number.isInteger(review.grade) || review.grade < 0 || review.grade > max)
    throw new DataError(tr("errors.api.ocenka_celoe_chislo_ot_0", { max }));
}

/** = текст триггера grades_term (миграция 20261106120000_grade_terms). */
export const GRADE_TERM_CLOSED = () => tr("errors.api.vedomost_etogo_semestra_zakryta_ocenki", { GRADE_GRACE_DAYS });

/**
 * Ведомость: целые 0–100 или пусто; студенты — этой дисциплины; семестр
 * указан (год и 1 / 2). Открыт ли он преподавателю — editableTerms()
 * (демо) и триггер grades_term (база; админу — любой).
 */
export function checkGrades(db: Database, subjectId: string, entries: Grade[]) {
  for (const g of entries) {
    if (g.subjectId !== subjectId)
      throw new DataError(tr("errors.api.ocenki_raznyh_disciplin_sohranyayutsya_o"));
    if (!Number.isInteger(g.year) || (g.semester !== 1 && g.semester !== 2))
      throw new DataError(tr("errors.api.ne_ukazan_semestr_vedomosti"));
    for (const v of [g.rk1, g.rk2, g.exam])
      if (v !== null && !(Number.isInteger(v) && v >= 0 && v <= 100))
        throw new DataError(tr("errors.api.ocenka_celoe_chislo_ot_0_2"));
    const student = db.students.find((s) => s.id === g.studentId);
    if (!student) throw new DataError(tr("errors.api.student_ne_nayden"));
  }
}

export function checkCurriculum(
  db: Database,
  item: CurriculumInput,
  exceptId?: string,
) {
  if (
    db.curriculum.some(
      (c) =>
        c.id !== exceptId &&
        c.group === item.group &&
        c.subjectId === item.subjectId &&
        c.semester === item.semester,
    )
  )
    throw new DataError(
      tr("errors.api.disciplina_uzhe_est_v_plane", { group: item.group, semester: item.semester }),
    );
}

/** Пачка строк плана: каждая — checkCurriculum, и без повторов внутри пачки. */
export function checkCurriculumBatch(db: Database, inputs: CurriculumInput[]) {
  const seen = new Set<string>();
  for (const item of inputs) {
    checkCurriculum(db, item);
    const key = `${item.group}|${item.subjectId}|${item.semester}`;
    if (seen.has(key))
      throw new DataError(
        tr("errors.api.disciplina_povtoryaetsya_v_plane_na", { group: item.group, semester: item.semester }),
      );
    seen.add(key);
    if (!db.groups.some((g) => g.id === item.group))
      throw new DataError(tr("errors.api.gruppa_ne_naydena", { group: item.group }));
  }
}

/** Преподавателя с парами в расписании нельзя убрать в архив (как удалить). */
export function checkTeacherArchive(db: Database, ids: string[]) {
  for (const id of ids) {
    const lessons = db.lessons.filter((l) => l.teacherId === id).length;
    if (lessons) {
      const name = db.teachers.find((t) => t.id === id)?.name ?? id;
      throw new DataError(
        tr("errors.api.u_prepodavatelya_par_v_raspisanii", { name, lessons }),
      );
    }
  }
}

/**
 * Сессии QR-отметки в демо-режиме — отдельно от снимка базы, в localStorage
 * (чтобы вкладка студента в этом же браузере могла проверить токен).
 */
type LocalQrSession = AttendanceSession & {
  secret: string;
  closedAt?: string;
  /** Закрыта автоматически по окончании пары */
  autoClosed?: boolean;
};
const QR_SESSIONS_KEY = "blk:qr-sessions";
/** Неверные коды по студентам (как attendance_code_attempts) — до перезагрузки. */
const codeAttempts = new Map<string, number[]>();

function readQrSessions(): LocalQrSession[] {
  try {
    return JSON.parse(localStorage.getItem(QR_SESSIONS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function writeQrSessions(sessions: LocalQrSession[]) {
  try {
    localStorage.setItem(QR_SESSIONS_KEY, JSON.stringify(sessions.slice(-50)));
  } catch {
    // Хранилище недоступно — сессия живёт до перезагрузки вкладки
  }
}

/** Начало тестов в демо-режиме (как test_attempts): `${testId}:${studentId}` → ms. */
const TEST_ATTEMPTS_KEY = "blk:test-attempts";

function readTestAttempts(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(TEST_ATTEMPTS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function testRemainingSec(startedAt: number, minutes: number) {
  return Math.max(
    0,
    Math.floor((startedAt + minutes * 60_000 - Date.now()) / 1000),
  );
}

/** Настройки в демо-режиме (в Supabase — profiles). */
const PROFILE_KEY = "blk:my-profile";

function readLocalProfile(d: Database): MyProfile {
  let saved: { settings?: unknown } = {};
  try {
    saved = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "{}");
  } catch {
    // Хранилище недоступно — значения по умолчанию
  }
  return {
    email: d.students.find((s) => s.id === CURRENT_STUDENT_ID)?.email ?? "",
    settings: readSettings(saved.settings),
  };
}

export function createDataApi(store: DataStore): DataApi {
  const db = store.getSnapshot;
  // Каждая запись — как триггеры базы: уведомления демо-пользователям
  const update = (fn: (d: Database) => Database) =>
    store.update((before) => {
      const after = fn(before);
      return {
        ...after,
        inbox: demoInbox(before, after, {
          settings: readLocalProfile(after).settings,
          now: new Date(),
          studentId: CURRENT_STUDENT_ID,
          teacherId: CURRENT_TEACHER_ID,
        }),
      };
    });
  // Файлы, загруженные в этой вкладке (демо-данные хранят только метаданные)
  const localFiles = new Map<string, string>();
  /** Лента «Последние действия»: в базе её пишет audit_log, здесь — сами */
  const logActivity = (d: Database, text: string): Database => ({
    ...d,
    activity: [
      { id: `A-${crypto.randomUUID().slice(0, 8)}`, text, at: now() },
      ...d.activity,
    ],
  });
  // Учебный план удалённых групп — для «Отменить»
  const trash = new Map<string, CurriculumItem[]>();
  const now = () => new Date().toISOString();

  /** Тест с вопросами и ключами; прежние вопросы теста заменяются. */
  function writeTest(
    id: string,
    input: TestInput,
    status: Test["status"],
    startedAt = now(),
  ): Test {
    const test: Test = {
      id,
      title: input.title.trim(),
      subjectId: input.subjectId,
      group: input.group,
      teacherId: CURRENT_TEACHER_ID,
      timeLimit: input.timeLimit,
      status,
      kind: input.kind,
      startedAt,
    };
    const questions = input.questions.map((q, i) => ({
      id: crypto.randomUUID(),
      testId: id,
      position: i + 1,
      text: q.text,
      options: q.options,
    }));
    update((d) => {
      const old = new Set(
        d.testQuestions.filter((q) => q.testId === id).map((q) => q.id),
      );
      return {
        ...d,
        tests: [test, ...d.tests.filter((t) => t.id !== id)],
        testQuestions: [
          ...d.testQuestions.filter((q) => q.testId !== id),
          ...questions,
        ],
        testKeys: [
          ...d.testKeys.filter((k) => !old.has(k.questionId)),
          ...questions.map((q, i) => ({
            questionId: q.id,
            correct: [...new Set(input.questions[i].correct)].sort(),
          })),
        ],
      };
    });
    return test;
  }

  /** Итог отметки по паре за день сессии. */
  const qrCounts = (lessonId: string, date: string) => {
    const counts = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const r of db().attendance)
      if (r.lessonId === lessonId && r.date === date)
        counts[r.status ?? (r.present ? "present" : "absent")]++;
    return counts;
  };

  /**
   * Закрыть сессию: не отметившимся — «Отсутствовал» (как
   * finish_attendance_session в базе). auto — по окончании пары.
   */
  function finishQrSession(
    session: LocalQrSession,
    auto: boolean,
  ): AttendanceSummary {
    const lesson = db().lessons.find((l) => l.id === session.lessonId);
    const closedAt =
      auto && lesson
        ? lessonEndsAt(session.date, lesson.slot).toISOString()
        : now();
    writeQrSessions(
      readQrSessions().map((s) =>
        s.id === session.id ? { ...s, closedAt, autoClosed: auto } : s,
      ),
    );
    if (!lesson)
      return {
        ...qrCounts(session.lessonId, session.date),
        autoAbsent: 0,
        autoClosed: auto,
      };
    const markedAt = now();
    let autoAbsent = 0;
    update((d) => {
      const marked = new Set(
        d.attendance
          .filter((r) => r.lessonId === lesson.id && r.date === session.date)
          .map((r) => r.studentId),
      );
      const absent = d.students
        .filter(
          (s) =>
            s.group === lesson.group &&
            s.status === "Активен" &&
            !s.archivedAt &&
            !marked.has(s.id),
        )
        .map((s): AttendanceRecord => ({
          lessonId: lesson.id,
          date: session.date,
          studentId: s.id,
          present: false,
          status: "absent",
          method: "qr",
          markedAt,
        }));
      autoAbsent = absent.length;
      return logActivity(
        { ...d, attendance: [...d.attendance, ...absent] },
        tr("errors.api.otmetka_po_qr_zavershena", { value: valueLabel(auto ? tr("errors.api.avtomaticheski") : ""), group: lesson.group }),
      );
    });
    return {
      ...qrCounts(lesson.id, session.date),
      autoAbsent,
      autoClosed: auto,
    };
  }

  /** Закрыть сессии, чья пара уже закончилась (close_expired_attendance_sessions). */
  function closeExpiredQrSessions() {
    const at = Date.now();
    for (const s of readQrSessions()) {
      if (s.closedAt) continue;
      const lesson = db().lessons.find((l) => l.id === s.lessonId);
      if (lesson && at >= lessonEndsAt(s.date, lesson.slot).getTime())
        finishQrSession(s, true);
    }
  }

  /** Отметить студента в открытой сессии (как attendance_mark_student). */
  function markQrStudent(
    student: Student,
    session: LocalQrSession,
  ): QrMarkResult {
    const today = new Date();
    const lesson = db().lessons.find((l) => l.id === session.lessonId);
    if (!lesson) throw new DataError(QR_ERRORS.closed);
    if (student.group !== lesson.group)
      throw new DataError(QR_ERRORS.wrongGroup);
    if (student.archivedAt || student.status !== "Активен")
      throw new DataError(QR_ERRORS.inactive);
    const start = slots()[lesson.slot].start;
    const subject =
      db().subjects.find((s) => s.id === lesson.subjectId)?.name ??
      lesson.subjectId;
    const existing = db().attendance.find(
      (r) =>
        r.lessonId === lesson.id &&
        r.date === session.date &&
        r.studentId === student.id,
    );
    if (existing) {
      const was = existing.status ?? (existing.present ? "present" : "absent");
      if (!isPresentStatus(was)) throw new DataError(QR_ERRORS.teacherMarked);
      return {
        subject,
        group: lesson.group,
        slot: lesson.slot,
        start,
        status: was,
        markedAt: existing.markedAt,
        already: true,
      };
    }

    const nowMin = almatyMinutes(today);
    const status: AttendanceStatus =
      nowMin > toMinutes(start) + LATE_AFTER_MIN ? "late" : "present";
    const markedAt = now();
    update((d) => ({
      ...d,
      attendance: [
        ...d.attendance,
        {
          lessonId: lesson.id,
          date: session.date,
          studentId: student.id,
          present: true,
          status,
          method: "qr",
          markedAt,
        },
      ],
    }));
    return {
      subject,
      group: lesson.group,
      slot: lesson.slot,
      start,
      status,
      markedAt,
      already: false,
    };
  }

  /** Своя открытая сессия (как own_open_session). */
  function ownOpenQrSession(id: string) {
    closeExpiredQrSessions();
    const session = readQrSessions().find((s) => s.id === id);
    if (!session) throw new DataError(tr("errors.api.sessiya_otmetki_ne_naydena"));
    if (session.autoClosed)
      throw new DataError(tr("errors.api.para_zakonchilas_otmetka_zavershena_avto"));
    if (session.closedAt)
      throw new DataError(tr("errors.api.otmetka_na_etu_paru_uzhe"));
    return session;
  }

  return {
    source: "local",
    getSnapshot: db,
    getStudents: () => db().students,
    getStudent: (id) => db().students.find((s) => s.id === id),
    getTeachers: () => db().teachers,
    getTeacher: (id) => db().teachers.find((t) => t.id === id),
    getGroups: () => db().groups,
    getRooms: () => db().rooms,
    getSubjects: () => db().subjects,
    getCurriculum: () => db().curriculum,
    getLessons: () => db().lessons,
    getGrades: () => db().grades,
    getAttendance: () => db().attendance,
    getNotifications: () => db().notifications,

    async createStudent(input) {
      assertUniqueEmail(db().students, input.email);
      const student: Student = {
        ...input,
        id: nextStudentId(db()),
        archivedAt: null,
      };
      update((d) => ({ ...d, students: [student, ...d.students] }));
      return student;
    },
    async updateStudent(id, patch) {
      if (patch.email) assertUniqueEmail(db().students, patch.email, id);
      update((d) => ({
        ...d,
        students: d.students.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        // Перевели в другую группу — больше не староста прежней (как в базе)
        groups: d.groups.map((g) =>
          g.headmanId === id && patch.group && patch.group !== g.id
            ? { ...g, headmanId: null }
            : g,
        ),
      }));
    },
    async deleteStudents(ids) {
      const set = new Set(ids);
      const removed = db().students.filter((s) => set.has(s.id));
      update((d) => ({
        ...d,
        students: d.students.filter((s) => !set.has(s.id)),
      }));
      return removed;
    },
    async restoreStudents(students) {
      update((d) => {
        const existing = new Set(d.students.map((s) => s.id));
        return {
          ...d,
          students: [
            ...students.filter((s) => !existing.has(s.id)),
            ...d.students,
          ],
        };
      });
    },

    async updateStudents(ids, patch) {
      const set = new Set(ids);
      const group = patch.group
        ? db().groups.find((g) => g.id === patch.group)
        : undefined;
      if (patch.group && !group) throw new DataError(tr("errors.api.gruppa_ne_naydena_2"));
      update((d) => {
        const next: Database = {
          ...d,
          students: d.students.map((s) =>
            set.has(s.id)
              ? { ...s, ...patch, ...(group ? { course: group.course } : {}) }
              : s,
          ),
          // Перевели в другую группу — больше не староста прежней (как в базе)
          groups: d.groups.map((g) =>
            g.headmanId &&
            set.has(g.headmanId) &&
            patch.group &&
            patch.group !== g.id
              ? { ...g, headmanId: null }
              : g,
          ),
        };
        const who = peopleLabel("students", ids.length);
        return logActivity(
          next,
          patch.group
            ? tr("errors.api.perevedeno_v", { group: patch.group, who })
            : tr("errors.api.status", { status: valueLabel(patch.status), who }),
        );
      });
    },
    async archiveStudents(ids) {
      const set = new Set(ids);
      const archived = db().students.filter((s) => set.has(s.id));
      const at = now();
      update((d) =>
        logActivity(
          {
            ...d,
            students: d.students.map((s) =>
              set.has(s.id) ? { ...s, archivedAt: at } : s,
            ),
          },
          tr("errors.api.v_arhiv", { peopleLabel: peopleLabel("students", ids.length) }),
        ),
      );
      return archived;
    },
    async unarchiveStudents(ids) {
      const set = new Set(ids);
      update((d) =>
        logActivity(
          {
            ...d,
            students: d.students.map((s) =>
              set.has(s.id) ? { ...s, archivedAt: null } : s,
            ),
          },
          tr("errors.api.iz_arhiva", { peopleLabel: peopleLabel("students", ids.length) }),
        ),
      );
    },

    async createTeacher(input) {
      assertUniqueEmail(db().teachers, input.email);
      checkTeacherDepartment(db(), input.department);
      const teacher: Teacher = {
        ...input,
        id: nextTeacherId(db().teachers),
        archivedAt: null,
      };
      update((d) => ({ ...d, teachers: [teacher, ...d.teachers] }));
      return teacher;
    },
    async updateTeacher(id, patch) {
      if (patch.email) assertUniqueEmail(db().teachers, patch.email, id);
      checkTeacherDepartment(db(), patch.department);
      update((d) => ({
        ...d,
        teachers: d.teachers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }));
    },
    async deleteTeacher(id) {
      const teacher = db().teachers.find((t) => t.id === id);
      if (!teacher) throw new DataError(tr("errors.api.prepodavatel_ne_nayden"));
      const lessons = db().lessons.filter((l) => l.teacherId === id).length;
      if (lessons > 0)
        throw new DataError(
          tr("errors.api.u_prepodavatelya_zanyatiy_v_raspisanii", { lessons }),
        );
      update((d) => ({
        ...d,
        teachers: d.teachers.filter((t) => t.id !== id),
      }));
      return teacher;
    },
    async restoreTeacher(teacher, index) {
      update((d) => {
        if (d.teachers.some((t) => t.id === teacher.id)) return d;
        const teachers = [...d.teachers];
        teachers.splice(Math.min(index, teachers.length), 0, teacher);
        return { ...d, teachers };
      });
    },

    async createGroup(input) {
      const group: Group = { ...input, id: normalizeGroupCode(input.id) };
      checkGroup(db(), group);
      update((d) => ({ ...d, groups: sortGroups([...d.groups, group]) }));
      return group;
    },
    async updateGroup(id, patch) {
      const current = db().groups.find((g) => g.id === id);
      if (!current) throw new DataError(tr("errors.api.gruppa_ne_naydena_2"));
      const next = {
        ...current,
        ...patch,
        id: normalizeGroupCode(patch.id ?? id),
      };
      checkGroup(db(), next, id);
      update((d) => {
        const renamed = renameGroupRefs(d, id, next.id);
        return {
          ...renamed,
          groups: sortGroups(d.groups.map((g) => (g.id === id ? next : g))),
          // Курс студента — курс его группы (в базе он берётся из groups)
          students: renamed.students.map((s) =>
            s.group === next.id ? { ...s, course: next.course } : s,
          ),
        };
      });
    },
    async deleteGroup(id) {
      const group = db().groups.find((g) => g.id === id);
      if (!group) throw new DataError(tr("errors.api.gruppa_ne_naydena_2"));
      checkGroupDelete(db(), id);
      // Учебный план удаляется вместе с группой (как каскад в базе)
      trash.set(
        `group:${id}`,
        db().curriculum.filter((c) => c.group === id),
      );
      update((d) => ({
        ...d,
        groups: d.groups.filter((g) => g.id !== id),
        curriculum: d.curriculum.filter((c) => c.group !== id),
      }));
      return group;
    },
    async restoreGroup(group) {
      const curriculum = trash.get(`group:${group.id}`) ?? [];
      trash.delete(`group:${group.id}`);
      update((d) =>
        d.groups.some((g) => g.id === group.id)
          ? d
          : {
              ...d,
              groups: sortGroups([...d.groups, group]),
              curriculum: [...d.curriculum, ...curriculum],
            },
      );
    },

    async createDepartment(name) {
      const department: Department = {
        id: crypto.randomUUID(),
        name: normalizeDepartmentName(name),
      };
      checkDepartment(db(), department.name);
      update((d) => ({
        ...d,
        departments: [...d.departments, department].sort(compareDepartments),
      }));
      return department;
    },
    async updateDepartment(id, name) {
      const current = db().departments.find((d) => d.id === id);
      if (!current) throw new DataError(tr("errors.api.kafedra_ne_naydena"));
      const next = normalizeDepartmentName(name);
      checkDepartment(db(), next, id);
      // Преподаватели — как каскад ссылки по названию в базе
      update((d) => ({
        ...d,
        departments: d.departments
          .map((x) => (x.id === id ? { ...x, name: next } : x))
          .sort(compareDepartments),
        teachers: d.teachers.map((t) =>
          t.department === current.name ? { ...t, department: next } : t,
        ),
      }));
    },
    async deleteDepartment(id) {
      const department = db().departments.find((d) => d.id === id);
      if (!department) throw new DataError(tr("errors.api.kafedra_ne_naydena"));
      checkDepartmentDelete(db(), id);
      update((d) => ({
        ...d,
        departments: d.departments.filter((x) => x.id !== id),
      }));
      return department;
    },
    async restoreDepartment(department) {
      update((d) =>
        d.departments.some((x) => x.id === department.id)
          ? d
          : {
              ...d,
              departments: [...d.departments, department].sort(
                compareDepartments,
              ),
            },
      );
    },

    async createSpecialty(input) {
      const specialty: Specialty = {
        ...normalizeSpecialty(input),
        id: crypto.randomUUID(),
      };
      checkSpecialty(db(), specialty);
      update((d) => ({
        ...d,
        specialties: [...d.specialties, specialty].sort(compareSpecialties),
      }));
      return specialty;
    },
    async updateSpecialty(id, input) {
      if (!db().specialties.some((s) => s.id === id))
        throw new DataError(tr("errors.api.specialnost_ne_naydena"));
      const next = normalizeSpecialty(input);
      checkSpecialty(db(), next, id);
      update((d) => ({
        ...d,
        specialties: d.specialties
          .map((s) => (s.id === id ? { ...next, id } : s))
          .sort(compareSpecialties),
      }));
    },
    async deleteSpecialty(id) {
      const specialty = db().specialties.find((s) => s.id === id);
      if (!specialty) throw new DataError(tr("errors.api.specialnost_ne_naydena"));
      checkSpecialtyDelete(db(), id);
      update((d) => ({
        ...d,
        specialties: d.specialties.filter((s) => s.id !== id),
      }));
      return specialty;
    },
    async restoreSpecialty(specialty) {
      update((d) =>
        d.specialties.some((s) => s.id === specialty.id)
          ? d
          : {
              ...d,
              specialties: [...d.specialties, specialty].sort(
                compareSpecialties,
              ),
            },
      );
    },
    async importSpecialties(rows) {
      const checked = validateSpecialties(db(), rows);
      const added = checked.flatMap((r) =>
        r.input
          ? [{ row: r.row, specialty: { ...r.input, id: crypto.randomUUID() } }]
          : [],
      );
      update((d) =>
        logActivity(
          {
            ...d,
            specialties: [
              ...d.specialties,
              ...added.map((a) => a.specialty),
            ].sort(compareSpecialties),
          },
          tr("errors.api.import_specialnostey_dobavleno", { count: added.length, value: checked.length > added.length
              ? tr("errors.api.propuscheno", { value: checked.length - added.length })
              : "" }),
        ),
      );
      return {
        added: added.map((a) => ({ row: a.row, name: a.specialty.name })),
        skipped: checked
          .filter((r) => !r.input)
          .map((r) => ({
            row: r.row,
            name: r.values["Специальность"] ?? "",
            reasons: r.errors,
          })),
      };
    },

    async createRoom(input) {
      checkRoom(db(), input);
      const room: Room = { ...input, id: nextRoomId(db(), input.name) };
      update((d) => ({ ...d, rooms: [...d.rooms, room] }));
      return room;
    },
    async updateRoom(id, patch) {
      const current = db().rooms.find((r) => r.id === id);
      if (!current) throw new DataError(tr("errors.api.auditoriya_ne_naydena"));
      checkRoom(db(), { ...current, ...patch }, id);
      update((d) => ({
        ...d,
        rooms: d.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
    },
    async deleteRoom(id) {
      const room = db().rooms.find((r) => r.id === id);
      if (!room) throw new DataError(tr("errors.api.auditoriya_ne_naydena"));
      checkRoomDelete(db(), id);
      update((d) => ({ ...d, rooms: d.rooms.filter((r) => r.id !== id) }));
      return room;
    },
    async restoreRoom(room) {
      update((d) =>
        d.rooms.some((r) => r.id === room.id)
          ? d
          : { ...d, rooms: [...d.rooms, room] },
      );
    },

    async createCurriculumItem(input) {
      checkCurriculum(db(), input);
      const item: CurriculumItem = { ...input, id: crypto.randomUUID() };
      update((d) => ({ ...d, curriculum: [...d.curriculum, item] }));
      return item;
    },
    async updateCurriculumItem(id, patch) {
      const current = db().curriculum.find((c) => c.id === id);
      if (!current) throw new DataError(tr("errors.api.zapis_uchebnogo_plana_ne_naydena"));
      checkCurriculum(db(), { ...current, ...patch }, id);
      update((d) => ({
        ...d,
        curriculum: d.curriculum.map((c) =>
          c.id === id ? { ...c, ...patch } : c,
        ),
      }));
    },
    async deleteCurriculumItem(id) {
      const item = db().curriculum.find((c) => c.id === id);
      if (!item) throw new DataError(tr("errors.api.zapis_uchebnogo_plana_ne_naydena"));
      update((d) => ({
        ...d,
        curriculum: d.curriculum.filter((c) => c.id !== id),
      }));
      return item;
    },
    async restoreCurriculumItem(item) {
      update((d) =>
        d.curriculum.some((c) => c.id === item.id)
          ? d
          : { ...d, curriculum: [...d.curriculum, item] },
      );
    },
    async createCurriculumItems(inputs) {
      checkCurriculumBatch(db(), inputs);
      const items = inputs.map((input) => ({
        ...input,
        id: crypto.randomUUID(),
      }));
      update((d) => ({ ...d, curriculum: [...d.curriculum, ...items] }));
      return items;
    },
    async deleteCurriculumItems(ids) {
      const set = new Set(ids);
      update((d) => ({
        ...d,
        curriculum: d.curriculum.filter((c) => !set.has(c.id)),
      }));
    },
    async importCurriculum(rows) {
      const plan = planCurriculum(db(), rows);
      const report = curriculumReport(plan);
      const updates = new Map(plan.update.map((u) => [u.id, u.input]));
      const added = plan.insert.map((input) => ({
        ...input,
        id: crypto.randomUUID(),
      }));
      update((d) =>
        logActivity(
          {
            ...d,
            subjects: [
              ...d.subjects,
              ...plan.newSubjects.map(({ id, name, credits }) => ({
                id,
                name,
                credits,
              })),
            ],
            curriculum: [
              ...d.curriculum.map((c) =>
                updates.has(c.id) ? { ...c, ...updates.get(c.id)! } : c,
              ),
              ...added,
            ],
          },
          tr("errors.api.import_uchebnogo_plana_dobavleno_obnovle", { inserted: report.inserted, updated: report.updated, value: report.subjects.length
              ? tr("errors.api.novyh_disciplin", { count: report.subjects.length })
              : "", value2: report.skipped.length ? tr("errors.api.propuscheno_2", { count: report.skipped.length }) : "" }),
        ),
      );
      return report;
    },

    async updateTeachers(ids, patch) {
      checkTeacherDepartment(db(), patch.department);
      const set = new Set(ids);
      update((d) =>
        logActivity(
          {
            ...d,
            teachers: d.teachers.map((t) =>
              set.has(t.id) ? { ...t, ...patch } : t,
            ),
          },
          patch.department !== undefined
            ? `${patch.department ? tr("errors.api.kafedra", { department: patch.department }) : tr("errors.api.bez_kafedry")}: ${peopleLabel("teachers", ids.length)}`
            : tr("errors.api.status_2", { status: valueLabel(patch.status), peopleLabel: peopleLabel("teachers", ids.length) }),
        ),
      );
    },
    async archiveTeachers(ids) {
      checkTeacherArchive(db(), ids);
      const set = new Set(ids);
      const archived = db().teachers.filter((t) => set.has(t.id));
      const at = now();
      update((d) =>
        logActivity(
          {
            ...d,
            teachers: d.teachers.map((t) =>
              set.has(t.id) ? { ...t, archivedAt: at } : t,
            ),
          },
          tr("errors.api.v_arhiv", { peopleLabel: peopleLabel("teachers", ids.length) }),
        ),
      );
      return archived;
    },
    async unarchiveTeachers(ids) {
      const set = new Set(ids);
      update((d) =>
        logActivity(
          {
            ...d,
            teachers: d.teachers.map((t) =>
              set.has(t.id) ? { ...t, archivedAt: null } : t,
            ),
          },
          tr("errors.api.iz_arhiva", { peopleLabel: peopleLabel("teachers", ids.length) }),
        ),
      );
    },
    async importPeople(kind, rows, groupOptions) {
      const plan =
        kind === "students"
          ? studentImportPlan(db(), rows, groupOptions)
          : null;
      const checked: ValidatedRow<StudentImport | TeacherImport>[] =
        plan?.rows ?? validateTeachers(db(), rows);
      const newGroups: Group[] = (plan ? groupsToCreate(plan) : []).map(
        (g) => ({
          id: g.id,
          course: g.course!,
          specialtyId: null,
          studyForm: null,
          curatorId: null,
          headmanId: null,
        }),
      );
      const valid = checked.filter((r) => r.input);
      const fresh = assignIds(
        kind,
        [
          ...(kind === "students" ? db().students : db().teachers).map(
            (x) => x.id,
          ),
          ...valid.flatMap((r) => (r.input!.id ? [r.input!.id] : [])),
        ],
        valid.filter((r) => !r.input!.id).length,
      );
      const added = valid.map((r) => ({
        row: r.row,
        id: r.input!.id ?? fresh.shift()!,
        input: r.input!,
      }));
      // Новые группы — только те, где останется хоть один студент
      const used = new Set(
        added.map(({ input }) => (input as StudentImport).group),
      );
      const created = newGroups.filter((g) => used.has(g.id));
      update((d) => {
        const groups = created.length
          ? sortGroups([...d.groups, ...created])
          : d.groups;
        const next: Database =
          kind === "students"
            ? {
                ...d,
                groups,
                students: [
                  ...added.map(({ id, input }) => {
                    const s = input as StudentImport;
                    return {
                      id,
                      name: s.name,
                      email: s.email,
                      iin: s.iin,
                      funding: s.funding,
                      group: s.group,
                      course: groups.find((g) => g.id === s.group)?.course ?? 1,
                      status: s.status,
                      archivedAt: null,
                    } satisfies Student;
                  }),
                  ...d.students,
                ],
              }
            : {
                ...d,
                teachers: [
                  ...added.map(({ id, input }) => {
                    const t = input as TeacherImport;
                    return {
                      id,
                      name: t.name,
                      email: t.email,
                      phone: t.phone,
                      department: t.department,
                      position: t.position,
                      subjectIds: t.subjectIds,
                      status: t.status,
                      archivedAt: null,
                    } satisfies Teacher;
                  }),
                  ...d.teachers,
                ],
              };
        return logActivity(
          next,
          importActivityText(
            kind,
            added.length,
            checked.length - added.length,
            created.length,
          ),
        );
      });
      return {
        kind,
        ...(plan ? { groups: created.map((g) => g.id) } : {}),
        added: added.map(({ row, id, input }) => ({
          row,
          id,
          name: input.name,
          invite: { id, email: input.email, status: "demo" as const },
        })),
        skipped: checked
          .filter((r) => !r.input)
          .map((r) => ({
            row: r.row,
            name: r.values["ФИО"] ?? "",
            email: r.values["Email"] ?? "",
            reasons: r.errors,
          })),
      };
    },
    async importSchedule(payload) {
      const removed = new Set(payload.delete);
      const current = db();
      if (
        payload.delete.some((id) => !current.lessons.some((l) => l.id === id))
      )
        throw new DataError(
          tr("errors.api.raspisanie_izmenilos_obnovite_stranicu_i"),
        );
      const changes = new Map(payload.update.map((u) => [u.id, u]));
      const added: Lesson[] = payload.insert.map(({ ack, ...input }) => {
        void ack;
        return { ...input, id: `L-${crypto.randomUUID().slice(0, 8)}` };
      });
      const written = [
        ...added,
        ...current.lessons.flatMap((l) => {
          const u = changes.get(l.id);
          return u ? [{ ...l, ...u }] : [];
        }),
      ];
      update((d) => {
        const lessons = [
          ...d.lessons
            .filter((l) => !removed.has(l.id))
            .map((l) => {
              const u = changes.get(l.id);
              if (!u) return l;
              return {
                ...l,
                subjectId: u.subjectId,
                teacherId: u.teacherId,
                roomId: u.roomId,
                type: u.type,
              };
            }),
          ...added,
        ];
        // Компетенции преподавателя — как teacher_subjects в базе
        const teachers = d.teachers.map((t) => {
          const subjectIds = [
            ...new Set([
              ...t.subjectIds,
              ...written
                .filter((l) => l.teacherId === t.id)
                .map((l) => l.subjectId),
            ]),
          ];
          return subjectIds.length === t.subjectIds.length
            ? t
            : { ...t, subjectIds };
        });
        return logActivity(
          {
            ...d,
            subjects: [...d.subjects, ...payload.subjects],
            rooms: [...d.rooms, ...payload.rooms],
            teachers,
            lessons,
            // Отметки удалённых пар — каскадом, как в базе
            attendance: d.attendance.filter((a) => !removed.has(a.lessonId)),
          },
          scheduleActivityText(
            payload.source,
            payload.groups,
            added.length,
            changes.size,
            removed.size,
          ),
        );
      });
      return {
        inserted: added.length,
        updated: changes.size,
        deleted: removed.size,
        subjects: payload.subjects.length,
        rooms: payload.rooms.length,
      };
    },
    async importGroups(rows) {
      const checked = validateGroups(db(), rows);
      const added = checked.flatMap((r) =>
        r.input ? [{ row: r.row, group: r.input }] : [],
      );
      update((d) =>
        logActivity(
          {
            ...d,
            groups: sortGroups([
              ...d.groups,
              ...added.map(({ group }) => ({ ...group, headmanId: null })),
            ]),
          },
          importActivityText(
            "groups",
            added.length,
            checked.length - added.length,
          ),
        ),
      );
      return {
        added: added.map(({ row, group }) => ({ row, id: group.id })),
        skipped: checked
          .filter((r) => !r.input)
          .map((r) => ({
            row: r.row,
            id: r.values["Группа"] ?? "",
            reasons: r.errors,
          })),
      };
    },
    async invitePeople(kind, ids) {
      const list = kind === "students" ? db().students : db().teachers;
      return ids.map((id) => ({
        id,
        email: list.find((x) => x.id === id)?.email ?? "",
        status: "demo" as const,
      }));
    },

    async logExport(list, ids) {
      update((d) =>
        logActivity(
          d,
          list === "analytics"
            ? tr("errors.api.vygruzka_analitiki_v_excel_v", { peopleLabel: peopleLabel("students", ids.length) })
            : list === "certificates"
              ? tr("errors.api.vygruzka_spravok_v_excel", { count: ids.length })
              : list === "payments"
                ? tr("errors.api.vygruzka_dolzhnikov_v_excel", { peopleLabel: peopleLabel("students", ids.length) })
                : tr("errors.api.vygruzka_v_excel", { peopleLabel: peopleLabel(list, ids.length) }),
        ),
      );
    },

    async createLesson(input, options) {
      checkLesson(db(), input, options);
      const lesson: Lesson = {
        ...input,
        id: `L-${crypto.randomUUID().slice(0, 8)}`,
      };
      update((d) => ({ ...d, lessons: [...d.lessons, lesson] }));
      return lesson;
    },
    async updateLesson(id, input, options) {
      const lesson = db().lessons.find((l) => l.id === id);
      if (!lesson) throw new DataError(tr("errors.api.zanyatie_ne_naydeno"));
      checkLessonDayChange(db(), lesson, input);
      checkLesson(db(), input, options, id);
      update((d) => ({
        ...d,
        lessons: d.lessons.map((l) => (l.id === id ? { ...input, id } : l)),
      }));
    },
    async deleteLesson(id) {
      const lesson = db().lessons.find((l) => l.id === id);
      if (!lesson) throw new DataError(tr("errors.api.zanyatie_ne_naydeno"));
      update((d) => ({ ...d, lessons: d.lessons.filter((l) => l.id !== id) }));
      return lesson;
    },
    async restoreLesson(lesson) {
      update((d) =>
        d.lessons.some((l) => l.id === lesson.id)
          ? d
          : { ...d, lessons: [...d.lessons, lesson] },
      );
    },

    async getMyProfile() {
      return readLocalProfile(db());
    },

    async updateMyProfile(patch) {
      const current = readLocalProfile(db());
      const next: MyProfile = {
        ...current,
        settings: patch.settings ?? current.settings,
      };
      try {
        localStorage.setItem(
          PROFILE_KEY,
          JSON.stringify({ settings: next.settings }),
        );
      } catch {
        throw new DataError(
          tr("errors.api.ne_udalos_sohranit_hranilische_brauzera"),
        );
      }
      return next;
    },

    async uploadAvatar(image) {
      // Демо: фото хранится прямо в записи студента (data: URL ~20 КБ)
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new DataError(tr("errors.api.ne_udalos_prochitat_foto")));
        reader.readAsDataURL(image);
      });
      update((d) => ({
        ...d,
        students: d.students.map((s) =>
          s.id === CURRENT_STUDENT_ID ? { ...s, avatarPath: dataUrl } : s,
        ),
      }));
    },

    async removeAvatar() {
      update((d) => ({
        ...d,
        students: d.students.map((s) =>
          s.id === CURRENT_STUDENT_ID ? { ...s, avatarPath: null } : s,
        ),
      }));
    },

    async getAvatarUrl(path) {
      return path;
    },

    // Демо: фото преподавателя — data: URL в localStorage (blk:teacher-avatar)
    async uploadTeacherAvatar(image) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new DataError(tr("errors.api.ne_udalos_prochitat_foto")));
        reader.readAsDataURL(image);
      });
      try {
        localStorage.setItem(TEACHER_AVATAR_KEY, dataUrl);
      } catch {
        throw new DataError(
          tr("errors.api.ne_udalos_sohranit_hranilische_brauzera"),
        );
      }
      return dataUrl;
    },

    async removeTeacherAvatar() {
      try {
        localStorage.removeItem(TEACHER_AVATAR_KEY);
      } catch {
        // нечего удалять
      }
    },

    async getMyTeacherAvatar() {
      try {
        return localStorage.getItem(TEACHER_AVATAR_KEY);
      } catch {
        return null;
      }
    },

    // В демо личный акцент живёт только в кеше на устройстве
    async getMyAccent() {
      try {
        return toAccentId(localStorage.getItem(PERSONAL_ACCENT_KEY));
      } catch {
        return null;
      }
    },

    async setMyAccent() {},

    // В демо фон живёт только в кеше на устройстве
    async getMyBackground() {
      try {
        const raw = localStorage.getItem(BACKGROUND_STORAGE_KEY);
        return raw ? rawPrefs(JSON.parse(raw)) : NO_BACKGROUND;
      } catch {
        return NO_BACKGROUND;
      }
    },

    async setMyBackground() {},

    // Демо: своё фото — data: URL на устройстве (~400 КБ после сжатия)
    async uploadBackgroundPhoto(blob) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new DataError(tr("errors.api.ne_udalos_prochitat_foto")));
        reader.readAsDataURL(blob);
      });
      try {
        localStorage.setItem(DEMO_PHOTO_KEY, dataUrl);
      } catch {
        throw new DataError(tr("common.backgrounds.ne_sohranilos"));
      }
      return {
        path: DEMO_PHOTO_PATH,
        version: Date.now(),
      } satisfies BackgroundPhoto;
    },

    async deleteBackgroundPhoto() {
      try {
        localStorage.removeItem(DEMO_PHOTO_KEY);
      } catch {
        // Недоступно — удалять нечего
      }
    },

    async getBackgroundPhotoUrl() {
      const url = localStorage.getItem(DEMO_PHOTO_KEY);
      if (!url) throw new DataError(tr("common.backgrounds.ne_sohranilos"));
      return url;
    },

    async updateInstitution(input) {
      checkInstitution(db(), input);
      update((d) =>
        logActivity(
          {
            ...d,
            institution: { ...d.institution, ...input, updatedAt: now() },
          },
          tr("errors.api.nastroyki_uchrezhdeniya_izmeneny"),
        ),
      );
    },

    async setInstitutionLogo(file) {
      if (file) checkLogo(file);
      // Демо: логотип хранится в настройках как data: URL
      const logoPath = file
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () =>
              reject(new DataError(tr("errors.api.ne_udalos_prochitat_fayl")));
            reader.readAsDataURL(file);
          })
        : null;
      update((d) =>
        logActivity(
          {
            ...d,
            institution: { ...d.institution, logoPath, updatedAt: now() },
          },
          logoPath
            ? tr("errors.api.logotip_uchrezhdeniya_obnovlen")
            : tr("errors.api.logotip_uchrezhdeniya_udalen"),
        ),
      );
    },

    async changePassword() {
      throw new DataError(
        tr("errors.api.v_demo_rezhime_parolya_net"),
      );
    },

    async saveGrades(subjectId, entries) {
      checkGrades(db(), subjectId, entries);
      const teaches =
        db().lessons.some(
          (l) =>
            l.teacherId === CURRENT_TEACHER_ID && l.subjectId === subjectId,
        ) ||
        db().curriculum.some(
          (c) =>
            c.teacherId === CURRENT_TEACHER_ID && c.subjectId === subjectId,
        );
      if (!teaches)
        throw new DataError(tr("errors.api.ocenki_stavit_prepodavatel_etoy_discipli"));
      // Демо-пользователь — преподаватель: как триггер grades_term
      const open = editableTerms(new Date(now()));
      if (entries.some((g) => !open.some((t) => sameTerm(t, g))))
        throw new DataError(GRADE_TERM_CLOSED());
      const key = (g: Grade) => `${g.studentId}:${g.subjectId}:${termKey(g)}`;
      const changed = new Set(entries.map(key));
      update((d) => ({
        ...d,
        grades: [
          ...d.grades.filter((g) => !changed.has(key(g))),
          ...entries.map((g) => ({ ...g, updatedAt: now() })),
        ],
      }));
    },

    async saveAttendance(lessonId, date, entries) {
      const markedAt = now();
      const changed = new Set(entries.map((e) => e.studentId));
      update((d) => ({
        ...d,
        attendance: [
          ...d.attendance.filter(
            (r) =>
              !(
                r.lessonId === lessonId &&
                r.date === date &&
                changed.has(r.studentId)
              ),
          ),
          ...entries.map(({ studentId, status, score }): AttendanceRecord => ({
            lessonId,
            date,
            studentId,
            status,
            present: isPresentStatus(status),
            method: "manual",
            ...(score === undefined ? {} : { score }),
            markedAt,
          })),
        ],
      }));
    },

    async openAttendanceSession(lessonId) {
      closeExpiredQrSessions();
      const lesson = db().lessons.find((l) => l.id === lessonId);
      if (!lesson) throw new DataError(tr("errors.api.para_ne_naydena"));
      if (lesson.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(
          tr("errors.api.otmechat_poseschaemost_mozhet_tolko_prep"),
        );
      const today = new Date();
      if (lesson.day !== weekdayIndex(today))
        throw new DataError(
          tr("errors.api.eta_para_ne_segodnya_otmetka"),
        );
      const window = qrWindow(lesson.slot, today);
      if (window !== "open") throw new DataError(QR_OPEN_ERRORS[window]);
      const date = isoDate(today);
      const sessions = readQrSessions();
      const open = sessions.find(
        (s) => s.lessonId === lessonId && s.date === date && !s.closedAt,
      );
      if (open)
        return {
          ...open,
          endsAt: lessonEndsAt(date, lesson.slot).toISOString(),
        };
      const session: LocalQrSession = {
        id: crypto.randomUUID(),
        lessonId,
        date,
        startedAt: now(),
        endsAt: lessonEndsAt(date, lesson.slot).toISOString(),
        secret: crypto.randomUUID().replace(/-/g, ""),
      };
      writeQrSessions([...sessions, session]);
      update((d) => logActivity(d, tr("errors.api.otkryta_otmetka_po_qr", { group: lesson.group })));
      return session;
    },

    async getAttendanceToken(sessionId) {
      const session = ownOpenQrSession(sessionId);
      const window = attendanceWindow();
      const signature = await signAttendance(
        session.secret,
        session.id,
        window,
      );
      return {
        token: `${session.id}.${window}.${signature}`,
        code: await attendanceCode(session.secret, session.id, window),
        expiresAt: new Date((window + 1) * QR_ROTATE_SEC * 1000).toISOString(),
      };
    },

    async closeAttendanceSession(sessionId) {
      closeExpiredQrSessions();
      const session = readQrSessions().find((s) => s.id === sessionId);
      if (!session) throw new DataError(tr("errors.api.sessiya_otmetki_ne_naydena"));
      if (session.closedAt) {
        // Пара закончилась и сессию закрыло само — не ошибка, отдаём итог
        if (session.autoClosed)
          return {
            ...qrCounts(session.lessonId, session.date),
            autoAbsent: 0,
            autoClosed: true,
          };
        throw new DataError(tr("errors.api.otmetka_na_etu_paru_uzhe"));
      }
      return finishQrSession(session, false);
    },

    async markAttendanceByQr(token) {
      closeExpiredQrSessions();
      const student = db().students.find((s) => s.id === CURRENT_STUDENT_ID);
      if (!student) throw new DataError(QR_ERRORS.notStudent);
      const [sessionId, rawWindow, signature] = token.split(".");
      const window = Number(rawWindow);
      if (!sessionId || !Number.isInteger(window) || !signature)
        throw new DataError(QR_ERRORS.notQr);
      const session = readQrSessions().find((s) => s.id === sessionId);
      if (
        !session ||
        signature !== (await signAttendance(session.secret, sessionId, window))
      )
        throw new DataError(QR_ERRORS.badToken);
      const today = new Date();
      const sessionLesson = db().lessons.find((l) => l.id === session.lessonId);
      if (
        sessionLesson &&
        today >= lessonEndsAt(session.date, sessionLesson.slot)
      )
        throw new DataError(QR_ERRORS.ended);
      if (session.closedAt || session.date !== isoDate(today))
        throw new DataError(QR_ERRORS.closed);
      const current = attendanceWindow();
      if (window !== current && window !== current - 1)
        throw new DataError(QR_ERRORS.expired);
      return markQrStudent(student, session);
    },

    async markAttendanceByCode(raw) {
      closeExpiredQrSessions();
      const student = db().students.find((s) => s.id === CURRENT_STUDENT_ID);
      if (!student) throw new DataError(QR_ERRORS.notStudent);
      const code = normalizeAttendanceCode(raw);
      if (!code) throw new DataError(QR_CODE_ERRORS.format);
      const today = new Date();
      const attempts = (codeAttempts.get(student.id) ?? []).filter(
        (t) => t > today.getTime() - QR_CODE_ATTEMPTS_WINDOW_MS,
      );
      codeAttempts.set(student.id, attempts);
      if (attempts.length >= QR_CODE_MAX_ATTEMPTS)
        throw new DataError(QR_CODE_ERRORS.tooMany);

      // Открытые сегодня сессии пар группы студента
      const open = readQrSessions().filter((s) => {
        const lesson = db().lessons.find((l) => l.id === s.lessonId);
        return (
          !s.closedAt &&
          s.date === isoDate(today) &&
          lesson?.group === student.group &&
          today < lessonEndsAt(s.date, lesson.slot)
        );
      });
      if (open.length === 0) throw new DataError(QR_CODE_ERRORS.noSession);
      const current = attendanceWindow();
      let stale = false;
      for (const session of open) {
        for (const w of [current, current - 1])
          if ((await attendanceCode(session.secret, session.id, w)) === code)
            return markQrStudent(student, session);
        for (let w = current - 12; w <= current - 2; w++)
          if ((await attendanceCode(session.secret, session.id, w)) === code)
            stale = true;
      }
      if (stale) throw new DataError(QR_CODE_ERRORS.stale);
      attempts.push(today.getTime());
      throw new DataError(QR_CODE_ERRORS.wrong);
    },

    async sendNotification(input) {
      const notification: Notification = {
        ...input,
        id: `N-${crypto.randomUUID().slice(0, 8)}`,
        createdAt: new Date().toISOString(),
        status: "Отправлено",
      };
      update((d) => ({
        ...d,
        notifications: [notification, ...d.notifications],
      }));
      return notification;
    },
    async getAnnouncementStats() {
      const stats: AnnouncementStats = {};
      for (const i of db().inbox) {
        if (!i.notificationId) continue;
        const s = (stats[i.notificationId] ??= { recipients: 0, read: 0 });
        s.recipients++;
        if (i.readAt) s.read++;
      }
      return stats;
    },

    async markInboxRead(ids) {
      const at = now();
      update((d) => ({
        ...d,
        inbox: d.inbox.map((i) =>
          !i.readAt && (ids === null || ids.includes(i.id))
            ? { ...i, readAt: at }
            : i,
        ),
      }));
    },

    async refreshInbox() {},

    async checkDeadlines() {
      // Напоминания добавляет обёртка update() (demoInbox)
      update((d) => ({ ...d }));
    },

    async savePushSubscription() {
      throw new DataError(PUSH_DEMO_ERROR());
    },

    async deletePushSubscription() {},

    async createSupportTicket() {
      throw new DataError(SUPPORT_DEMO_ERROR());
    },

    async getMySupportTickets() {
      return [];
    },

    async uploadMaterial(
      {
        file,
        category,
        group,
        assignmentId = null,
        moduleId = null,
        subjectId: commonSubject = null,
      },
      onProgress,
    ) {
      // Как триггер в базе: группа и дисциплина — из задания или модуля
      const assignment = db().assignments.find((a) => a.id === assignmentId);
      if (assignmentId && assignment?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(
          tr("errors.api.material_mozhno_prikrepit_tolko_k"),
        );
      const target = moduleId
        ? db().modules.find((m) => m.id === moduleId)
        : undefined;
      if (moduleId && target?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.fayl_mozhno_dobavit_tolko_v"));
      await simulateUpload(onProgress);
      const id = crypto.randomUUID();
      const storagePath = materialPath(null, CURRENT_TEACHER_ID, id, file.name);
      localFiles.set(storagePath, URL.createObjectURL(file));
      const subjectId =
        assignment?.subjectId ??
        target?.subjectId ??
        commonSubject ??
        materialSubject(db(), CURRENT_TEACHER_ID, group);
      const fileGroup = assignment?.group ?? target?.group ?? group;
      // Файл группы без задания и модуля — в модуль по умолчанию (как в базе)
      const placed =
        !assignment && !target && fileGroup && subjectId
          ? placeInModule(db(), CURRENT_TEACHER_ID, fileGroup, subjectId)
          : null;
      const material: Material = {
        id,
        teacherId: CURRENT_TEACHER_ID,
        group: fileGroup,
        subjectId,
        assignmentId: assignment?.id ?? null,
        moduleId:
          assignment?.moduleId ?? target?.id ?? placed?.moduleId ?? null,
        category,
        name: file.name,
        storagePath,
        size: file.size,
        createdAt: now(),
      };
      update((d) => ({
        ...d,
        modules: placed?.created ? [...d.modules, placed.created] : d.modules,
        materials: [material, ...d.materials],
      }));
      return material;
    },
    async deleteMaterial(id) {
      const material = db().materials.find((m) => m.id === id);
      if (!material) throw new DataError(tr("errors.api.material_ne_nayden"));
      update((d) => ({
        ...d,
        materials: d.materials.filter((m) => m.id !== id),
      }));
      return material;
    },
    async restoreMaterial(material) {
      update((d) =>
        d.materials.some((m) => m.id === material.id)
          ? d
          : {
              ...d,
              materials: [...d.materials, material].sort(
                byNewest((m) => m.createdAt),
              ),
            },
      );
    },
    async attachMaterial(materialId, assignmentId) {
      const material = db().materials.find((m) => m.id === materialId);
      if (!material || material.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.material_ne_nayden"));
      const assignment = db().assignments.find((a) => a.id === assignmentId);
      if (assignment?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(
          tr("errors.api.material_mozhno_prikrepit_tolko_k"),
        );
      // Как триггер materials_sync_assignment: группа и дисциплина — из задания
      const copy: Material = {
        ...material,
        id: crypto.randomUUID(),
        assignmentId: assignment.id,
        moduleId: assignment.moduleId,
        group: assignment.group,
        subjectId: assignment.subjectId,
        createdAt: now(),
      };
      update((d) => ({ ...d, materials: [copy, ...d.materials] }));
    },
    async detachMaterial(materialId) {
      const material = db().materials.find((m) => m.id === materialId);
      if (!material || material.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.material_ne_nayden"));
      const shared = sharesFile(db(), material);
      update((d) => ({
        ...d,
        materials: shared
          ? d.materials.filter((m) => m.id !== materialId)
          : d.materials.map((m) =>
              m.id === materialId ? { ...m, assignmentId: null } : m,
            ),
      }));
    },
    async createModule(input) {
      checkModule(db(), CURRENT_TEACHER_ID, input);
      const created: Module = {
        id: crypto.randomUUID(),
        teacherId: CURRENT_TEACHER_ID,
        group: input.group,
        subjectId: input.subjectId,
        title: input.title.trim(),
        description: input.description.trim(),
        checkpoint: input.checkpoint,
        position: nextModulePosition(
          db(),
          CURRENT_TEACHER_ID,
          input.group,
          input.subjectId,
        ),
        hidden: false,
        createdAt: now(),
      };
      update((d) => ({ ...d, modules: [...d.modules, created] }));
      return created;
    },
    async updateModule(id, input) {
      const existing = db().modules.find((m) => m.id === id);
      if (!existing) throw new DataError(tr("errors.api.modul_ne_nayden"));
      checkModule(db(), CURRENT_TEACHER_ID, input, existing);
      update((d) => ({
        ...d,
        modules: d.modules.map((m) =>
          m.id === id
            ? {
                ...m,
                title: input.title.trim(),
                description: input.description.trim(),
                checkpoint: input.checkpoint,
              }
            : m,
        ),
      }));
    },
    async setModuleHidden(id, hidden) {
      const existing = db().modules.find((m) => m.id === id);
      if (existing?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.modul_ne_nayden"));
      update((d) => ({
        ...d,
        modules: d.modules.map((m) => (m.id === id ? { ...m, hidden } : m)),
      }));
    },
    async moveModule(id, delta) {
      const existing = db().modules.find((m) => m.id === id);
      if (existing?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.modul_ne_nayden"));
      // Как move_module(): порядок 1…n, соседи меняются местами
      const list = teacherModules(
        db(),
        existing.teacherId,
        existing.group,
        existing.subjectId,
      ).map((m) => m.id);
      const i = list.indexOf(id);
      const j = i + delta;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      update((d) => ({
        ...d,
        modules: d.modules
          .map((m) =>
            list.includes(m.id)
              ? { ...m, position: list.indexOf(m.id) + 1 }
              : m,
          )
          .sort(compareModules),
      }));
    },
    async copyModule(id, group) {
      const d0 = db();
      const source = d0.modules.find((m) => m.id === id);
      if (source?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.modul_ne_nayden"));
      if (group === source.group) throw new DataError(tr("errors.api.vyberite_druguyu_gruppu"));
      checkModule(d0, CURRENT_TEACHER_ID, { ...source, group });
      // Как copy_module(): копия скрыта, прошедший срок — через неделю 23:59
      const week = almatyIso(
        almatyDate(addDays(new Date(), 7).toISOString()),
        "23:59",
      );
      const copy: Module = {
        ...source,
        id: crypto.randomUUID(),
        group,
        position: nextModulePosition(
          d0,
          source.teacherId,
          group,
          source.subjectId,
        ),
        hidden: true,
        createdAt: now(),
      };
      const assignments = d0.assignments
        .filter((a) => a.moduleId === id)
        .map((a) => ({
          from: a.id,
          to: {
            ...a,
            id: crypto.randomUUID(),
            moduleId: copy.id,
            group,
            deadline: Date.parse(a.deadline) > Date.now() ? a.deadline : week,
          },
        }));
      const newId = new Map(assignments.map((a) => [a.from, a.to.id]));
      const materials = d0.materials
        .filter(
          (m) =>
            (m.moduleId === id && !m.assignmentId) ||
            (m.assignmentId && newId.has(m.assignmentId)),
        )
        .map((m) => ({
          ...m,
          id: crypto.randomUUID(),
          group,
          moduleId: copy.id,
          assignmentId: m.assignmentId ? newId.get(m.assignmentId)! : null,
        }));
      const videos = d0.moduleVideos
        .filter((v) => v.moduleId === id)
        .map((v) => ({ ...v, id: crypto.randomUUID(), moduleId: copy.id }));
      update((d) => ({
        ...d,
        modules: [...d.modules, copy],
        assignments: [...d.assignments, ...assignments.map((a) => a.to)],
        materials: [...materials, ...d.materials],
        moduleVideos: [...d.moduleVideos, ...videos],
      }));
      return copy;
    },
    async deleteModule(id) {
      const existing = db().modules.find((m) => m.id === id);
      if (existing?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.modul_ne_nayden"));
      // Как каскад в базе: файлы, видео, задания и их сдачи
      const tasks = new Set(
        db()
          .assignments.filter((a) => a.moduleId === id)
          .map((a) => a.id),
      );
      update((d) => ({
        ...d,
        modules: d.modules.filter((m) => m.id !== id),
        moduleVideos: d.moduleVideos.filter((v) => v.moduleId !== id),
        materials: d.materials.filter((m) => m.moduleId !== id),
        assignments: d.assignments.filter((a) => a.moduleId !== id),
        submissions: d.submissions.filter((s) => !tasks.has(s.assignmentId)),
      }));
    },
    async addModuleVideo(moduleId, input) {
      const target = db().modules.find((m) => m.id === moduleId);
      if (target?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.video_mozhno_dobavit_tolko_v"));
      const video: ModuleVideo = {
        id: crypto.randomUUID(),
        moduleId,
        teacherId: CURRENT_TEACHER_ID,
        title: input.title.trim(),
        youtubeId: checkModuleVideo(input),
        createdAt: now(),
      };
      update((d) => ({ ...d, moduleVideos: [...d.moduleVideos, video] }));
      return video;
    },
    async deleteModuleVideo(id) {
      const video = db().moduleVideos.find((v) => v.id === id);
      if (video?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.video_ne_naydeno"));
      update((d) => ({
        ...d,
        moduleVideos: d.moduleVideos.filter((v) => v.id !== id),
      }));
    },
    async createAssignment(input) {
      checkAssignment(db(), CURRENT_TEACHER_ID, input);
      const placed = assignmentModule(db(), CURRENT_TEACHER_ID, input);
      const assignment: Assignment = {
        id: crypto.randomUUID(),
        moduleId: placed.moduleId,
        teacherId: CURRENT_TEACHER_ID,
        group: placed.group,
        subjectId: placed.subjectId,
        title: input.title.trim(),
        description: input.description.trim(),
        deadline: input.deadline,
        maxScore: input.maxScore,
      };
      update((d) => ({
        ...d,
        modules: placed.created ? [...d.modules, placed.created] : d.modules,
        assignments: [...d.assignments, assignment],
      }));
      return assignment;
    },
    async updateAssignment(id, input) {
      const existing = db().assignments.find((a) => a.id === id);
      if (!existing) throw new DataError(tr("errors.api.zadanie_ne_naydeno"));
      checkAssignment(db(), CURRENT_TEACHER_ID, input, existing);
      const placed = assignmentModule(
        db(),
        CURRENT_TEACHER_ID,
        input,
        existing,
      );
      update((d) => ({
        ...d,
        modules: placed.created ? [...d.modules, placed.created] : d.modules,
        assignments: d.assignments.map((a) =>
          a.id === id
            ? {
                ...a,
                moduleId: placed.moduleId,
                group: placed.group,
                subjectId: placed.subjectId,
                title: input.title.trim(),
                description: input.description.trim(),
                deadline: input.deadline,
                maxScore: input.maxScore,
              }
            : a,
        ),
        // Файлы задания следуют за ним (как триггер в базе)
        materials: d.materials.map((m) =>
          m.assignmentId === id
            ? {
                ...m,
                moduleId: placed.moduleId,
                group: placed.group,
                subjectId: placed.subjectId,
              }
            : m,
        ),
      }));
    },
    async deleteAssignment(id) {
      const existing = db().assignments.find((a) => a.id === id);
      if (!existing || existing.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(tr("errors.api.zadanie_ne_naydeno"));
      update((d) => ({
        ...d,
        assignments: d.assignments.filter((a) => a.id !== id),
        submissions: d.submissions.filter((s) => s.assignmentId !== id),
        materials: d.materials.map((m) =>
          m.assignmentId === id ? { ...m, assignmentId: null } : m,
        ),
      }));
    },
    async submitSolution(assignmentId, { file, answer }, onProgress) {
      const existing = checkSolution(db(), CURRENT_STUDENT_ID, assignmentId, {
        file,
        answer,
      });
      const id = existing?.id ?? crypto.randomUUID();
      let stored: Pick<Submission, "fileName" | "storagePath" | "size"> = {
        fileName: null,
        storagePath: null,
        size: null,
      };
      if (file instanceof File) {
        await simulateUpload(onProgress);
        const storagePath = submissionPath(
          assignmentId,
          CURRENT_STUDENT_ID,
          crypto.randomUUID(),
          file.name,
        );
        localFiles.set(storagePath, URL.createObjectURL(file));
        stored = { fileName: file.name, storagePath, size: file.size };
      } else if (file === "keep" && existing?.storagePath)
        stored = {
          fileName: existing.fileName,
          storagePath: existing.storagePath,
          size: existing.size,
        };
      const submission: Submission = {
        id,
        assignmentId,
        studentId: CURRENT_STUDENT_ID,
        ...stored,
        answer: answer.trim(),
        status: "На проверке",
        grade: null,
        feedback: "",
        submittedAt: now(),
      };
      update((d) => ({
        ...d,
        submissions: [submission, ...d.submissions.filter((s) => s.id !== id)],
      }));
      return submission;
    },
    async reviewSubmission(id, review) {
      checkReview(db(), id, review);
      update((d) => ({
        ...d,
        submissions: d.submissions.map((s) =>
          s.id !== id
            ? s
            : review.decision === "accept"
              ? {
                  ...s,
                  status: "Проверено",
                  grade: review.grade,
                  feedback: review.comment,
                  reviewedAt: now(),
                }
              : {
                  ...s,
                  status: "На доработке",
                  grade: null,
                  feedback: review.comment,
                  reviewedAt: now(),
                },
        ),
      }));
    },
    async getFileUrl(_kind, storagePath) {
      const url = localFiles.get(storagePath);
      if (!url)
        throw new DataError(
          tr("errors.api.v_demo_rezhime_otkryvayutsya_tolko"),
        );
      return url;
    },

    async publishTest(input) {
      return writeTest(crypto.randomUUID(), input, "Активен");
    },
    async saveTestDraft(id, input) {
      if (input.questions.length === 0)
        throw new DataError(tr("errors.api.v_teste_dolzhen_byt_hotya"));
      if (id === null) return writeTest(crypto.randomUUID(), input, "Черновик");
      const existing = db().tests.find(
        (t) => t.id === id && t.teacherId === CURRENT_TEACHER_ID,
      );
      if (!existing) throw new DataError(tr("errors.api.chernovik_ne_nayden"));
      if (existing.status !== "Черновик")
        throw new DataError(tr("errors.api.test_uzhe_opublikovan_izmenit_ego"));
      return writeTest(id, input, "Черновик", existing.startedAt);
    },
    async setTestKind(id, kind) {
      const test = db().tests.find(
        (t) => t.id === id && t.teacherId === CURRENT_TEACHER_ID,
      );
      if (!test) throw new DataError(tr("errors.api.tip_testa_menyaet_tolko_avtor"));
      update((d) => ({
        ...d,
        tests: d.tests.map((t) => (t.id === id ? { ...t, kind } : t)),
      }));
    },
    async publishTestDraft(id) {
      const test = db().tests.find((t) => t.id === id);
      if (!test || test.status !== "Черновик")
        throw new DataError(tr("errors.api.chernovik_ne_nayden_ili_uzhe"));
      update((d) => ({
        ...d,
        tests: d.tests.map((t) =>
          t.id === id ? { ...t, status: "Активен", startedAt: now() } : t,
        ),
      }));
    },
    async deleteTestDraft(id) {
      const test = db().tests.find((t) => t.id === id);
      if (!test || test.status !== "Черновик")
        throw new DataError(tr("errors.api.chernovik_ne_nayden_ili_uzhe"));
      const questionIds = new Set(
        db()
          .testQuestions.filter((q) => q.testId === id)
          .map((q) => q.id),
      );
      update((d) => ({
        ...d,
        tests: d.tests.filter((t) => t.id !== id),
        testQuestions: d.testQuestions.filter((q) => q.testId !== id),
        testKeys: d.testKeys.filter((k) => !questionIds.has(k.questionId)),
      }));
    },
    async finishTest(id) {
      update((d) => ({
        ...d,
        tests: d.tests.map((t) =>
          t.id === id ? { ...t, status: "Завершен" } : t,
        ),
      }));
    },
    async startTest(testId) {
      const test = db().tests.find((t) => t.id === testId);
      if (!test || test.status !== "Активен")
        throw new DataError(tr("errors.api.test_ne_aktiven"));
      if (
        db().testResults.some(
          (r) => r.testId === testId && r.studentId === CURRENT_STUDENT_ID,
        )
      )
        throw new DataError(tr("errors.api.test_uzhe_sdan"));
      // Как start_test(): повторный старт — то же время начала
      const attempts = readTestAttempts();
      const key = `${testId}:${CURRENT_STUDENT_ID}`;
      attempts[key] ??= Date.now();
      try {
        localStorage.setItem(TEST_ATTEMPTS_KEY, JSON.stringify(attempts));
      } catch {
        // Хранилище недоступно — время начала живёт до перезагрузки
      }
      // Демо — без перестановки (её хранит и отдаёт только сервер)
      return {
        remainingSec: testRemainingSec(attempts[key], test.timeLimit),
        order: null,
      };
    },
    async getTestAttempt(testId) {
      const test = db().tests.find((t) => t.id === testId);
      const startedAt =
        readTestAttempts()[`${testId}:${CURRENT_STUDENT_ID}`] ?? null;
      if (
        !test ||
        test.status !== "Активен" ||
        startedAt === null ||
        db().testResults.some(
          (r) => r.testId === testId && r.studentId === CURRENT_STUDENT_ID,
        )
      )
        return null;
      return {
        remainingSec: testRemainingSec(startedAt, test.timeLimit),
        order: null,
      };
    },
    async submitTest(testId, answers, timedOut) {
      const test = db().tests.find((t) => t.id === testId);
      if (!test || test.status !== "Активен")
        throw new DataError(tr("errors.api.test_ne_aktiven"));
      if (
        db().testResults.some(
          (r) => r.testId === testId && r.studentId === CURRENT_STUDENT_ID,
        )
      )
        throw new DataError(tr("errors.api.test_uzhe_sdan"));
      const questions = db().testQuestions.filter((q) => q.testId === testId);
      const correct = questions.filter((q) =>
        isCorrectAnswer(
          answers[q.id],
          db().testKeys.find((k) => k.questionId === q.id)?.correct,
        ),
      ).length;
      const total = questions.length;
      const result: TestResult = {
        id: crypto.randomUUID(),
        testId,
        studentId: CURRENT_STUDENT_ID,
        answers,
        correct,
        total,
        score: total ? Math.round((correct * 100) / total) : 0,
        timedOut,
        submittedAt: now(),
      };
      update((d) => ({ ...d, testResults: [...d.testResults, result] }));
      return result;
    },

    async getTestReview(testId) {
      const result = db().testResults.find(
        (r) => r.testId === testId && r.studentId === CURRENT_STUDENT_ID,
      );
      // Как test_review(): без сдачи — ничего; ключи — только когда
      // преподаватель завершил тест
      if (!result) return [];
      const keys =
        db().tests.find((t) => t.id === testId)?.status === "Завершен";
      return db()
        .testQuestions.filter((q) => q.testId === testId)
        .sort((a, b) => a.position - b.position)
        .map((q) => ({
          id: q.id,
          position: q.position,
          text: q.text,
          options: q.options,
          answer: [...(result.answers[q.id] ?? [])].sort((a, b) => a - b),
          correct: keys
            ? (db().testKeys.find((k) => k.questionId === q.id)?.correct ??
              null)
            : null,
        }));
    },

    async createDeanRequest(input) {
      const last = Math.max(
        1000,
        ...db().deanRequests.map((r) => requestNumber(r.id)),
      );
      const request: DeanRequest = {
        ...input,
        id: requestCode(last + 1),
        studentId: CURRENT_STUDENT_ID,
        status: "В обработке",
        createdAt: now(),
      };
      update((d) => ({ ...d, deanRequests: [request, ...d.deanRequests] }));
      // Демо: «деканат» готовит документ за несколько секунд
      setTimeout(
        () =>
          update((d) => ({
            ...d,
            deanRequests: d.deanRequests.map((r) =>
              r.id === request.id ? { ...r, status: "Готово" } : r,
            ),
          })),
        DEMO_REQUEST_MS,
      );
      return request;
    },

    async reload() {},

    async resetDemoData() {
      store.reset();
    },
  };
}
