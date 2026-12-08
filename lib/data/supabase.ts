/**
 * Реализация DataApi поверх Supabase: тот же интерфейс, что у localStorage,
 * поэтому компоненты не меняются. Данные читаются под сессией пользователя —
 * что видно, решает RLS (админ видит всё).
 *
 * Снимок базы держится в памяти; после каждой записи перечитываются
 * затронутые таблицы и audit_log (лента «Последние действия»).
 */
import { PUSH_DISPATCH_PATH, VAPID_PUBLIC_KEY } from "@/lib/push/shared";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY } from "@/lib/supabase/env";
import { sectionRole } from "@/lib/supabase/home";
import {
  ADMIN_DEFERRED,
  TEACHER_DEFERRED,
  takePrefetchedAccount,
  takePrefetchedSnapshot,
  type SnapshotKey,
} from "./snapshot-prefetch";
import {
  assertUniqueEmail,
  checkAssignment,
  checkModule,
  checkModuleVideo,
  checkReview,
  checkSolution,
  sharesFile,
  checkTeacherArchive,
  checkCurriculum,
  checkCurriculumBatch,
  checkDepartment,
  checkDepartmentDelete,
  checkGrades,
  checkInstitution,
  checkLesson,
  checkLogo,
  checkLessonDayChange,
  checkGroup,
  checkGroupDelete,
  checkRoom,
  checkRoomDelete,
  checkSpecialty,
  checkSpecialtyDelete,
  checkTeacherDepartment,
  DataError,
  normalizeSpecialty,
  nextRoomId,
  type DataApi,
  type TestOrder,
} from "./api";
import {
  BUCKETS,
  materialPath,
  SIGNED_URL_TTL_SEC,
  storageContentType,
  submissionPath,
  type FileKind,
  type OnProgress,
} from "./files";
import type { QrMarkResult } from "./attendance";
import { normalizeGroupCode } from "./groups";
import { normalizeDepartmentName } from "./departments";
import { INBOX_LIMIT } from "./inbox";
import { BRANDING_BUCKET, toAccentId } from "./institution";
import { changePasswordRequest } from "@/lib/auth/change-password";
import {
  NO_BACKGROUND,
  photoPath,
  rawPrefs,
  type BackgroundPhoto,
} from "@/lib/background-prefs";
import { retryStatementTimeout } from "./pagination";
import { readSettings } from "./profile";
import { nextStudentId, nextTeacherId } from "./selectors";
import {
  validateSpecialties,
  type GroupImportReport,
  type ImportReport,
  type InviteResult,
} from "./import";
import type { ScheduleImportReport } from "./schedule-import";
import {
  curriculumReport,
  curriculumRowTitle,
  planCurriculum,
  type CurriculumImportRow,
} from "./curriculum-import";
import type { DataStatus, SessionUser, StatusSource } from "./store";
import {
  COLUMNS,
  institutionToDb,
  DOCUMENT_TYPE_TO_DB,
  LESSON_TYPE_TO_DB,
  MATERIAL_CATEGORY_TO_DB,
  mapDatabase,
  mapAssignment,
  mapDeanRequest,
  mapLesson,
  mapMaterial,
  mapModule,
  mapModuleVideo,
  moduleRow,
  mapNotification,
  mapSubmission,
  mapTestResult,
  NOTIFICATION_TYPE_TO_DB,
  recipientToDb,
  REQUEST_FORMAT_TO_DB,
  ROOM_TYPE_TO_DB,
  scheduleImportArgs,
  specialtyToDb,
  CONTROL_FORM_TO_DB,
  FUNDING_TO_DB,
  STUDY_FORM_TO_DB,
  TEST_KIND_TO_DB,
  STUDENT_STATUS_TO_DB,
  TEACHER_STATUS_TO_DB,
  type AssignmentRow,
  type DeanRequestRow,
  type LessonRow,
  type MaterialRow,
  type ModuleRow,
  type ModuleVideoRow,
  type NotificationRow,
  type Rows,
  type SubmissionRow,
  type TestResultRow,
} from "./supabase-map";
import type {
  AssignmentInput,
  AttendanceStatus,
  CurriculumInput,
  Database,
  Funding,
  TestKind,
  GroupInput,
  Lesson,
  LessonInput,
  RoomInput,
  Student,
  StudentInput,
  SupportTicket,
  Teacher,
  TeacherInput,
} from "./types";
import {
  isMaintenanceError,
  isMfaError,
  isSuspendedError,
  MAINTENANCE_EVENT,
  MAINTENANCE_TITLE,
  SUSPENDED_TITLE,
} from "@/lib/dev/maintenance";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type TableKey = keyof Rows;
type Order = [column: string, ascending: boolean][];

/**
 * Таблицы снимка. own — колонка «свой студент»: у студента запрос идёт с
 * фильтром по ней (RLS и так отдаёт только свои строки, но без фильтра база
 * перебирает всю таблицу — нагрузочный тест, docs/load-test-report.md).
 * adminOnly — по RLS видит только админ: остальным не запрашиваем.
 * studentScope — в снимке студента одним запросом (cabinet_snapshot) только
 * строки его группы: group — своя группа; attended — плюс пары, по которым у
 * него есть отметки (перевод из другой группы). Чужие группы студенческим
 * экранам не нужны, а на 15 000 студентов это мегабайты на каждый вход.
 * teacherScope — у преподавателя тот же результат, что по RLS, но явным
 * фильтром по его множествам (my_lesson_ids / my_teaching_grade_keys /
 * my_teaching_groups): база идёт по индексу, а не перебирает всю таблицу;
 * у lessons / curriculum — только группы, где он ведёт (все их пары: итоги
 * группы в Blink считают и чужие дисциплины), без остальных групп учреждения.
 */
const TABLES: Record<
  TableKey,
  {
    table: string;
    order: Order;
    limit?: number;
    own?: string;
    adminOnly?: boolean;
    studentScope?: "group" | "group+attended";
    teacherScope?: "lessons" | "grades" | "groups";
    /**
     * Таблица новой миграции: если её ещё нет в базе (код выкатили раньше
     * SQL), снимок получает пустой список, а не ошибку загрузки кабинета.
     */
    optional?: true;
    /** Колонки новой миграции: их ещё нет — читаем без них (поле — null). */
    newColumns?: string[];
  }
> = {
  // Одна строка — сортировать нечего
  institution: { table: "institution_settings", order: [] },
  groups: {
    table: "groups",
    newColumns: ["study_form"],
    order: [
      ["created_at", true],
      ["id", true],
    ],
  },
  rooms: { table: "rooms", order: [["id", true]] },
  subjects: { table: "subjects", order: [["id", true]] },
  curriculum: {
    table: "curriculum",
    newColumns: ["control"],
    studentScope: "group",
    teacherScope: "groups",
    order: [
      ["group_id", true],
      ["semester", true],
      ["subject_id", true],
    ],
  },
  // Новые сверху, как в localStorage
  students: {
    table: "students",
    own: "id",
    teacherScope: "groups",
    order: [
      ["created_at", false],
      ["id", true],
    ],
  },
  teachers: {
    table: "teachers",
    order: [
      ["created_at", false],
      ["id", true],
    ],
  },
  // Справочник кафедр — только админу (у преподавателя — название в teachers)
  departments: {
    table: "departments",
    adminOnly: true,
    order: [["name", true]],
  },
  // Специальности — всем вошедшим (у студента — в шапке кабинета)
  specialties: {
    table: "specialties",
    order: [
      ["name", true],
      ["level", true],
    ],
  },
  // ИИН и телефон — только админу (RLS); остальным приходят пустыми
  studentPrivate: {
    table: "student_private",
    adminOnly: true,
    order: [["student_id", true]],
  },
  teacherPrivate: {
    table: "teacher_private",
    adminOnly: true,
    order: [["teacher_id", true]],
  },
  // Основа обучения — админу все, студенту своя (RLS); преподавателю — пусто
  studentFunding: {
    table: "student_funding",
    own: "student_id",
    optional: true,
    order: [["student_id", true]],
  },
  teacherSubjects: {
    table: "teacher_subjects",
    order: [
      ["teacher_id", true],
      ["subject_id", true],
    ],
  },
  lessons: {
    table: "lessons",
    studentScope: "group+attended",
    teacherScope: "groups",
    order: [
      ["day", true],
      ["slot", true],
      ["group_id", true],
    ],
  },
  grades: {
    table: "grades",
    own: "student_id",
    teacherScope: "grades",
    order: [
      ["student_id", true],
      ["subject_id", true],
      ["academic_year", true],
      ["semester", true],
    ],
  },
  attendance: {
    table: "attendance",
    own: "student_id",
    teacherScope: "lessons",
    order: [
      ["date", true],
      ["lesson_id", true],
      ["student_id", true],
    ],
  },
  notifications: {
    table: "notifications",
    order: [
      ["created_at", false],
      ["id", true],
    ],
  },
  // Своя лента уведомлений (RLS) — последние INBOX_LIMIT
  inbox: {
    table: "inbox",
    order: [
      ["created_at", false],
      ["id", true],
    ],
    limit: INBOX_LIMIT,
  },
  // Лента на дашборде — последние записи, не вся история
  audit: {
    table: "audit_log",
    order: [["id", false]],
    limit: 30,
    adminOnly: true,
  },
  // Модули своей группы (студенту — только нескрытые, RLS)
  modules: {
    table: "modules",
    studentScope: "group",
    order: [
      ["position", true],
      ["created_at", true],
      ["id", true],
    ],
  },
  moduleVideos: {
    table: "module_videos",
    order: [
      ["created_at", true],
      ["id", true],
    ],
  },
  materials: {
    table: "materials",
    order: [
      ["created_at", false],
      ["id", true],
    ],
  },
  assignments: {
    table: "assignments",
    order: [
      ["deadline", true],
      ["id", true],
    ],
  },
  submissions: {
    table: "submissions",
    own: "student_id",
    order: [
      ["submitted_at", false],
      ["id", true],
    ],
  },
  tests: {
    table: "tests",
    newColumns: ["kind"],
    order: [
      ["created_at", false],
      ["id", true],
    ],
  },
  testQuestions: {
    table: "test_questions",
    order: [
      ["test_id", true],
      ["position", true],
    ],
  },
  testKeys: { table: "test_question_keys", order: [["question_id", true]] },
  testResults: {
    table: "test_results",
    own: "student_id",
    order: [
      ["submitted_at", true],
      ["id", true],
    ],
  },
  deanRequests: {
    table: "dean_requests",
    order: [
      ["created_at", false],
      ["id", false],
    ],
  },
};

/** Таблица в публикации supabase_realtime → что перечитать при изменении. */
const REALTIME: Record<string, TableKey[]> = {
  institution_settings: ["institution"],
  attendance: ["attendance"],
  grades: ["grades"],
  assignments: ["assignments"],
  submissions: ["submissions"],
  materials: ["materials"],
  modules: ["modules"],
  module_videos: ["moduleVideos"],
  tests: ["tests", "testQuestions", "testKeys"],
  test_results: ["testResults"],
  notifications: ["notifications"],
  // inbox — отдельный канал с фильтром по profile_id (subscribeRealtime)
  dean_requests: ["deanRequests"],
};

/** Сколько ждём «Отменить», прежде чем удалить файл материала из Storage. */
const UNDO_MS = 10_000;
/** Строк на страницу запроса таблицы (= max-rows PostgREST в Supabase). */
const PAGE_SIZE = 1000;
/** Сколько страниц одной таблицы загружаются одновременно. */
const PAGE_PARALLEL = 4;
/** Пинок рассылки push после записи — не чаще (как на сервере). */
const PUSH_KICK_MS = 3_000;

const ALL_TABLES = Object.keys(TABLES) as TableKey[];

// Ключи снимка — те же, что у раннего запроса в <head> (snapshot-prefetch.ts)
const KEYS_MATCH: Exclude<TableKey, SnapshotKey> extends never
  ? Exclude<SnapshotKey, TableKey> extends never
    ? true
    : never
  : never = true;
void KEYS_MATCH;

/** Что догружается после первого экрана — по роли (студенту — всё сразу). */
const DEFERRED: Partial<Record<SessionUser["role"], TableKey[]>> = {
  admin: ADMIN_DEFERRED,
  teacher: TEACHER_DEFERRED,
};

/** Снимок кабинета и Realtime — для нагрузочного теста (scripts/load/gen-snapshot.ts). */
export { TABLES as SNAPSHOT_TABLES, REALTIME as REALTIME_TABLES };

// Колонки для восстановления после «Отменить» (без генерируемого grades.final)
const RAW_GRADE_COLUMNS =
  "id, student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_by, updated_at";

function emptyRows(): Rows {
  return {
    institution: [],
    groups: [],
    rooms: [],
    subjects: [],
    curriculum: [],
    students: [],
    teachers: [],
    departments: [],
    specialties: [],
    studentPrivate: [],
    teacherPrivate: [],
    studentFunding: [],
    teacherSubjects: [],
    lessons: [],
    grades: [],
    attendance: [],
    notifications: [],
    inbox: [],
    audit: [],
    modules: [],
    moduleVideos: [],
    materials: [],
    assignments: [],
    submissions: [],
    tests: [],
    testQuestions: [],
    testKeys: [],
    testResults: [],
    deanRequests: [],
  };
}

type PgError = {
  code?: string;
  message?: string;
  name?: string;
  /** Ошибки Storage */
  statusCode?: string;
  status?: number;
};

/** Ошибка Supabase/сети → DataError с понятным текстом для тоста. */
export function toDataError(
  e: unknown,
  overrides: Record<string, string> = {},
): DataError {
  if (e instanceof DataError) return e;
  const err = (e ?? {}) as PgError;
  const code = err.code ?? "";
  const message = err.message ?? "";
  if (overrides[code]) return new DataError(overrides[code]);
  // Режим обслуживания (check_request): страницу перезагрузит AppStatus
  if (isMaintenanceError(err)) {
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event(MAINTENANCE_EVENT));
    return new DataError(MAINTENANCE_TITLE);
  }
  // Учреждение приостановлено (check_request): AppStatus уведёт на заглушку
  if (isSuspendedError(err)) {
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event(MAINTENANCE_EVENT));
    return new DataError(SUSPENDED_TITLE);
  }
  // Сессия без 2FA (check_request): AppStatus уведёт на /auth/mfa
  if (isMfaError(err)) {
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event(MAINTENANCE_EVENT));
    return new DataError(tr("common.route.podtverdite_vhod_kodom_dvuhfaktornoy_aut"));
  }
  // Таблицы или колонки нет: код выкатили раньше миграции базы
  if (["PGRST205", "PGRST204", "42P01", "42703"].includes(code))
    return new SchemaPendingError();
  if (code === "23505") return new DataError(tr("errors.supabase.takaya_zapis_uzhe_suschestvuet"));
  if (code === "23503")
    return new DataError("Запись связана с другими данными");
  if (code === "42501" || code === "PGRST301" || code === "PGRST303")
    return new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
  if (/row-level security/i.test(message) || String(err.statusCode) === "403")
    return new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
  if (String(err.statusCode) === "404" || /not found/i.test(message))
    return new DataError("Файл не найден в хранилище");
  if (String(err.statusCode) === "413" || /maximum allowed size/i.test(message))
    return new DataError(tr("errors.supabase.fayl_bolshe_dopustimogo_razmera"));
  // raise exception из триггеров — сообщение уже на русском
  if (code === "P0001" && message) return new DataError(valueLabel(message));
  if (e instanceof TypeError || /fetch|network/i.test(message))
    return new DataError(tr("errors.supabase.net_soedineniya_s_serverom_supabase"));
  return new DataError(
    message
      ? tr("errors.supabase.oshibka_bazy_dannyh", { message })
      : tr("errors.supabase.neizvestnaya_oshibka_bazy_dannyh"),
  );
}

/**
 * В базе ещё нет таблицы или колонки новой миграции (PostgREST PGRST205 /
 * PGRST204, Postgres 42P01): код выкатили раньше SQL. Чтение необязательных
 * таблиц (TABLES.optional) даёт пусто, запись — этот текст.
 */
export class SchemaPendingError extends DataError {
  constructor() {
    super(
      tr("common.route.funkciya_poyavitsya_posle_obnovleniya_ba"),
    );
  }
}

type Result<T> = { data: T | null; error: PgError | null };

/** Дождаться запроса и вернуть data или бросить DataError. */
async function run<T>(
  query: PromiseLike<Result<T>>,
  overrides?: Record<string, string>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw toDataError(error, overrides);
  return data as T;
}

const NOT_FOUND = () => tr("errors.supabase.zapis_ne_naydena_ili_nedostatochno");

/** Ответ mark_attendance_qr / mark_attendance_code. */
type QrMarkRow = {
  subject: string;
  group: string;
  slot: number;
  start: string;
  status: AttendanceStatus;
  marked_at: string;
  already: boolean;
};

function toQrMarkResult(row: QrMarkRow): QrMarkResult {
  return {
    subject: row.subject,
    group: row.group,
    slot: row.slot,
    start: row.start,
    status: row.status,
    markedAt: row.marked_at,
    already: row.already,
  };
}

export type SupabaseData = {
  store: {
    getSnapshot: () => Database;
    getServerSnapshot: () => Database;
    subscribe: (listener: () => void) => () => void;
  };
  status: StatusSource;
  api: DataApi;
};

/**
 * @param getClient — клиент создаётся лениво, только в браузере
 *   (провайдер рендерится и на сервере).
 */
export function createSupabaseData(
  getClient: () => SupabaseClient,
): SupabaseData {
  const EMPTY = mapDatabase(emptyRows());
  const LOADING: DataStatus = { state: "loading" };

  let rows = emptyRows();
  let snapshot = EMPTY;
  let status: DataStatus = LOADING;
  let started = false;
  let loadSeq = 0;
  const listeners = new Set<() => void>();

  // Удалённые записи со связанными строками — для «Отменить» в тосте
  const trash = new Map<string, Record<string, unknown[]>>();

  const emit = () => listeners.forEach((l) => l());
  const db = () => snapshot;

  function setRows(patch: Partial<Rows>) {
    rows = { ...rows, ...patch };
    snapshot = mapDatabase(rows);
  }

  function currentUser(): SessionUser | null {
    return status.state === "ready" ? status.user : null;
  }

  /**
   * Все строки таблицы (постранично: у PostgREST лимит строк на ответ).
   * Первая страница — с числом строк, остальные — параллельно по
   * PAGE_PARALLEL: у админа большой учреждения посещаемость — десятки
   * страниц, и подряд они шли секундами.
   */
  async function selectAll<T>(
    table: string,
    columns: string,
    order: Order,
    filter?: (q: Filter) => Filter,
  ): Promise<T[]> {
    const page = (from: number, count: boolean) =>
      retryStatementTimeout(() => {
        let q = getClient()
          .from(table)
          .select(
            columns,
            count ? { count: "exact" } : undefined,
          ) as unknown as Filter;
        if (filter) q = filter(q);
        for (const [column, ascending] of order)
          q = q.order(column, { ascending });
        return q.range(from, from + PAGE_SIZE - 1);
      });
    const first = await page(0, true);
    if (first.error) throw toDataError(first.error);
    const out = [...((first.data ?? []) as T[])];
    const total = first.count ?? out.length;
    // Сервер отдал меньше страницы (свой max-rows) — дальше подряд, как раньше
    if (out.length < Math.min(PAGE_SIZE, total)) {
      while (out.length < total) {
        const { data, error } = await page(out.length, false);
        if (error) throw toDataError(error);
        if (!data?.length) break;
        out.push(...(data as T[]));
      }
      return out;
    }
    const starts: number[] = [];
    for (let from = PAGE_SIZE; from < total; from += PAGE_SIZE)
      starts.push(from);
    const pages: T[][] = new Array(starts.length);
    let next = 0;
    await Promise.all(
      Array.from(
        { length: Math.min(PAGE_PARALLEL, starts.length) },
        async () => {
          while (next < starts.length) {
            const i = next++;
            const { data, error } = await page(starts[i], false);
            if (error) throw toDataError(error);
            pages[i] = (data ?? []) as T[];
          }
        },
      ),
    );
    for (const p of pages) out.push(...p);
    return out;
  }

  /** Кто загружает снимок — для own / adminOnly в TABLES (ставит load()). */
  let scope: { role: SessionUser["role"]; studentId: string | null } | null =
    null;

  async function fetchTable<K extends TableKey>(key: K): Promise<Rows[K]> {
    const { adminOnly, optional, newColumns } = TABLES[key];
    // RLS отдаст пусто — не нагружаем базу перебором таблицы
    if (adminOnly && scope?.role !== "admin") return [] as unknown as Rows[K];
    // Новой таблицы или колонки ещё нет в базе (код раньше миграции):
    // таблица — пусто, колонка — читаем без неё; кабинет загружается как раньше
    return fetchAll(key).catch((e) => {
      if (!(e instanceof SchemaPendingError)) throw e;
      if (optional) return [] as unknown as Rows[K];
      if (!newColumns) throw e;
      const columns = COLUMNS[key]
        .split(",")
        .map((c) => c.trim())
        .filter((c) => !newColumns.includes(c))
        .join(", ");
      return fetchAll(key, columns);
    });
  }

  async function fetchAll<K extends TableKey>(
    key: K,
    columns: string = COLUMNS[key],
  ): Promise<Rows[K]> {
    const { table, order, limit, own } = TABLES[key];
    const studentId = scope?.role === "student" ? scope.studentId : null;
    const filter =
      own && studentId ? (q: Filter) => q.eq(own, studentId) : undefined;
    if (limit) {
      let q = getClient().from(table).select(columns) as unknown as Filter;
      if (filter) q = filter(q);
      for (const [column, ascending] of order)
        q = q.order(column, { ascending });
      return run(q.limit(limit)) as Promise<Rows[K]>;
    }
    return selectAll(table, columns, order, filter) as Promise<Rows[K]>;
  }

  /**
   * Студент и преподаватель: снимок одним запросом — RPC cabinet_snapshot
   * (миграция 20261105120100: те же колонки, порядок и RLS, что у запросов
   * по таблицам). Нет функции в базе (миграция не применена) — по таблицам.
   */
  let snapshotRpc = true;

  /** Снимок кабинета RPC; null — функции в базе нет (дальше — по таблицам). */
  async function fetchSnapshot(
    keys: TableKey[],
  ): Promise<Partial<Rows> | null> {
    if (!snapshotRpc) return null;
    const map = (data: unknown) =>
      Object.fromEntries(
        keys.map((k) => [k, ((data ?? {}) as Partial<Rows>)[k] ?? []]),
      ) as Partial<Rows>;
    // Ранний запрос из <head> (snapshot-prefetch.ts): тот же RPC и токен,
    // отправлен ещё до загрузки JS — забираем, если он для этого аккаунта
    const { data: session } = await getClient().auth.getSession();
    const early = session.session
      ? takePrefetchedSnapshot(keys, session.session.user.id)
      : null;
    const prefetched = early ? await early : null;
    if (prefetched) return map(prefetched);
    const { data, error } = await retryStatementTimeout(() =>
      getClient().rpc("cabinet_snapshot", { p_keys: keys }),
    );
    if (!error) return map(data);
    if (error.code === "PGRST202" || error.code === "42883") {
      snapshotRpc = false;
      return null;
    }
    throw toDataError(error);
  }

  async function fetchRows(keys: TableKey[]): Promise<Partial<Rows>> {
    if (scope?.role === "student" || scope?.role === "teacher") {
      const snap = await fetchSnapshot(keys);
      if (snap) return snap;
    }
    const entries = await Promise.all(
      keys.map(async (k) => [k, await fetchTable(k)] as const),
    );
    return Object.fromEntries(entries);
  }

  /**
   * Кто вошёл — из локальной сессии (куки), без запроса: getClaims() сначала
   * ходил за JWKS, и вся загрузка кабинета ждала лишний круг по сети. Права
   * всё равно проверяет база (RLS) по токену.
   */
  async function sessionAccount(): Promise<{
    id: string;
    email: string;
  } | null> {
    const { data, error } = await getClient().auth.getSession();
    if (error) throw toDataError(error);
    const user = data.session?.user;
    return user ? { id: user.id, email: user.email ?? "" } : null;
  }

  /** Профиль и привязанные записи — тремя параллельными запросами. */
  async function loadUser(account: {
    id: string;
    email: string;
  }): Promise<SessionUser> {
    const client = getClient();
    const id = account.id;
    // Ранний запрос из <head> (snapshot-prefetch.ts) — те же три запроса
    const early = takePrefetchedAccount(id);
    const prefetched = early ? await early : null;
    const [profile, teacher, student] = prefetched
      ? [prefetched.profile, prefetched.teacher, prefetched.student]
      : await fetchAccount(client, id);
    return {
      id,
      email: profile?.email ?? account.email,
      name: profile?.full_name ?? "",
      role: profile?.role ?? "student",
      institutionId: profile?.institution_id ?? null,
      teacherId: teacher?.id ?? null,
      studentId: student?.id ?? null,
    };
  }

  function fetchAccount(client: SupabaseClient, id: string) {
    return Promise.all([
      run<{
        role: SessionUser["role"];
        full_name: string;
        email: string | null;
        institution_id: string | null;
      } | null>(
        client
          .from("profiles")
          .select("role, full_name, email, institution_id")
          .eq("id", id)
          .maybeSingle(),
      ),
      run<{ id: string } | null>(
        client.from("teachers").select("id").eq("profile_id", id).maybeSingle(),
      ),
      run<{ id: string } | null>(
        client.from("students").select("id").eq("profile_id", id).maybeSingle(),
      ),
    ]);
  }

  // ---------- Realtime: изменения других пользователей (оценки, отметки…)
  let channel: RealtimeChannel | null = null;
  let inboxChannel: RealtimeChannel | null = null;
  const pendingKeys = new Set<TableKey>();
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  /** Пачка событий → одно перечитывание затронутых таблиц. */
  function scheduleRefresh(keys: TableKey[]) {
    keys.forEach((k) => pendingKeys.add(k));
    if (pendingTimer) return;
    pendingTimer = setTimeout(async () => {
      const batch = [...pendingKeys];
      pendingKeys.clear();
      pendingTimer = null;
      try {
        setRows(await fetchRows(batch));
        emit();
      } catch {
        // Сеть моргнула — следующее событие или запись перечитают данные
      }
    }, 250);
  }

  /**
   * Канал подключён. Повторное подключение (после сна телефона, обрыва сети)
   * — события за это время потеряны, перечитываем таблицы канала.
   */
  function onChannelStatus(keys: TableKey[]) {
    let joined = false;
    return (status: string) => {
      if (status !== "SUBSCRIBED") return;
      if (joined) scheduleRefresh(keys);
      joined = true;
    };
  }

  async function subscribeRealtime(userId: string) {
    unsubscribeRealtime();
    const client = getClient();
    // Токен пользователя — до подписки: иначе канал может войти с анонимным
    // ключом, и RLS молча отфильтрует все события (своя лента inbox — тоже)
    await client.realtime.setAuth().catch(() => {});
    // Пока ждали токен, вышли или вошёл другой — подпишется новая загрузка
    if (currentUser()?.id !== userId) return;
    unsubscribeRealtime();
    let next = client.channel(`db:${userId}`);
    for (const [table, keys] of Object.entries(REALTIME))
      next = next.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => scheduleRefresh(keys),
      );
    const allKeys = [...new Set(Object.values(REALTIME).flat())];
    channel = next.subscribe(onChannelStatus(allKeys));
    // Своя лента — отдельным каналом с фильтром: сбой подписки на другие
    // таблицы не гасит уведомления, сервер шлёт только свои строки
    const own = {
      schema: "public",
      table: "inbox",
      filter: `profile_id=eq.${userId}`,
    };
    inboxChannel = client
      .channel(`inbox:${userId}`)
      .on("postgres_changes", { event: "INSERT", ...own }, () =>
        scheduleRefresh(["inbox"]),
      )
      .on("postgres_changes", { event: "UPDATE", ...own }, () =>
        scheduleRefresh(["inbox"]),
      )
      .subscribe(onChannelStatus(["inbox"]));
  }

  function unsubscribeRealtime() {
    if (channel) void getClient().removeChannel(channel);
    if (inboxChannel) void getClient().removeChannel(inboxChannel);
    channel = null;
    inboxChannel = null;
  }

  /** Аккаунт загрузки, которая идёт сейчас (дубли SIGNED_IN не перезапускают её). */
  let loadingAccount: Promise<{ id: string } | null> | null = null;

  /** Экраны без данных кабинета (start() не загружает снимок сам). */
  function noDataPath() {
    return (
      typeof window !== "undefined" &&
      /^\/auth\/(?:mfa|change-password)(?:\/|$)/.test(window.location.pathname)
    );
  }

  /**
   * Загрузка кабинета — за два круга по сети, а не пять: сессия — локально;
   * затем параллельно профиль с привязками, закрытие истёкших QR-сессий и —
   * если адрес — кабинет студента или преподавателя — сам снимок (он
   * строится в базе по auth.uid(), роль знать заранее не нужно).
   */
  async function load(options?: { role?: SessionUser["role"] | null }) {
    const seq = ++loadSeq;
    if (status.state !== "loading") {
      status = LOADING;
      emit();
    }
    try {
      const accountPromise = sessionAccount();
      loadingAccount = accountPromise;
      const account = await accountPromise;
      if (seq !== loadSeq) return;
      if (!account) {
        scope = null;
        unsubscribeRealtime();
        setRows(emptyRows());
        status = { state: "signed-out" };
        emit();
        return;
      }
      // Отметки по QR на закончившихся парах закрываются сами (не отметившиеся
      // — absent). Обычно это делает pg_cron; здесь — на случай, если его нет.
      const closing = getClient()
        .rpc("close_expired_attendance_sessions")
        .then(
          ({ data }) => (typeof data === "number" ? data : 0),
          () => 0,
        );
      // Снимок — сразу, параллельно с профилем, если роль уже известна:
      // по адресу раздела (proxy пустил сюда только эту роль) или из ответа
      // входа. Не совпала с профилем — ниже перечитаем под фактической ролью
      const hint = options?.role ?? pathRole();
      const early = hint ? earlyRows(hint) : null;
      const user = await loadUser(account);
      if (seq !== loadSeq) return;
      scope = { role: user.role, studentId: user.studentId };
      const deferred = DEFERRED[user.role] ?? [];
      const core = ALL_TABLES.filter((k) => !deferred.includes(k));
      const own = early?.role === user.role ? early : null;
      const all = (own ? await own.core : null) ?? (await fetchRows(core));
      if (seq !== loadSeq) return;
      setRows(all);
      // Закрылись сессии — в снимке могли не успеть появиться absent: экран
      // их не ждёт, посещаемость перечитывается следом (админу она
      // догружается после closing — loadDeferred)
      if (core.includes("attendance"))
        void closing.then(async (closed) => {
          if (closed <= 0 || seq !== loadSeq) return;
          try {
            const fresh = await fetchRows(["attendance"]);
            if (seq !== loadSeq) return;
            setRows(fresh);
            emit();
          } catch {
            // Сеть моргнула — посещаемость перечитает Realtime или запись
          }
        });
      status = deferred.length
        ? { state: "ready", user, partial: true }
        : { state: "ready", user };
      fullLoad = deferred.length
        ? loadDeferred(seq, user, deferred, closing, own?.rest ?? null)
        : Promise.resolve();
      void subscribeRealtime(user.id);
    } catch (e) {
      if (seq !== loadSeq) return;
      status = { state: "error", message: toDataError(e).message };
      fullLoad = Promise.resolve();
    }
    emit();
  }

  /**
   * Ранние запросы снимка под ожидаемую роль: студент — весь снимок одним
   * RPC; преподаватель — ядро и остальное двумя RPC параллельно (ядро
   * легче и приходит раньше); админ — ядро по таблицам. null — RPC нет.
   */
  function earlyRows(role: SessionUser["role"]): {
    role: SessionUser["role"];
    core: Promise<Partial<Rows> | null>;
    rest: Promise<Partial<Rows> | null> | null;
  } | null {
    const deferred = DEFERRED[role] ?? [];
    const core = ALL_TABLES.filter((k) => !deferred.includes(k));
    if (role === "admin") {
      scope = { role: "admin", studentId: null };
      return { role, core: fetchRows(core).catch(() => null), rest: null };
    }
    if (role !== "student" && role !== "teacher") return null;
    return {
      role,
      core: fetchSnapshot(core).catch(() => null),
      rest: deferred.length ? fetchSnapshot(deferred).catch(() => null) : null,
    };
  }

  /**
   * Таблицы, не нужные первому экрану, — следом за ним (у преподавателя
   * уже запрошены параллельно с ядром). Ошибка — как ошибка загрузки
   * (экран с «Повторить»), а не молча пустые данные.
   */
  async function loadDeferred(
    seq: number,
    user: SessionUser,
    keys: TableKey[],
    closing: PromiseLike<number>,
    early: Promise<Partial<Rows> | null> | null,
  ) {
    try {
      await closing;
      const rest = (early ? await early : null) ?? (await fetchRows(keys));
      if (seq !== loadSeq) return;
      setRows(rest);
      status = { state: "ready", user };
    } catch (e) {
      if (seq !== loadSeq) return;
      status = { state: "error", message: toDataError(e).message };
    }
    emit();
  }

  /**
   * Записи ждут полной загрузки: проверки в браузере (checkLesson,
   * «Отменить» удаления и др.) смотрят и на догружаемые таблицы.
   */
  let fullLoad: Promise<void> = Promise.resolve();

  /** Роль раздела по адресу (кабинеты и админка), иначе null. */
  function pathRole(): SessionUser["role"] | null {
    return typeof window === "undefined"
      ? null
      : sectionRole(window.location.pathname);
  }

  function start() {
    if (started) return;
    started = true;
    // 2FA и смена временного пароля: база такой сессии закрыта (PT401), а
    // данные этим экранам не нужны — дальше они перезагружают страницу
    if (!noDataPath()) void load();
    getClient().auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_OUT" && event !== "SIGNED_IN") return;
      // Внутри колбэка нельзя ждать запросов Supabase — откладываем
      setTimeout(async () => {
        if (event === "SIGNED_IN") {
          // Форма входа загружает данные сама (api.reload), когда это нужно:
          // админу сначала 2FA — без кода база ответит только 401
          if (window.location.pathname === "/login" || noDataPath()) return;
          // SIGNED_IN приходит и при инициализации той же сессии, пока идёт
          // первая загрузка, — второй load() удвоил бы все запросы
          const known =
            currentUser()?.id ??
            (status.state === "loading"
              ? (await loadingAccount?.catch(() => null))?.id
              : undefined);
          if (session?.user.id === known) return;
        }
        void load();
      }, 0);
    });
  }

  /**
   * После своих действий — разбудить рассылку push (подстраховка к pg_net в
   * базе): fire-and-forget, не чаще раза в PUSH_KICK_MS, ответа не ждём.
   */
  let lastKick = 0;
  function kickPush() {
    if (!VAPID_PUBLIC_KEY || Date.now() - lastKick < PUSH_KICK_MS) return;
    lastKick = Date.now();
    void fetch(PUSH_DISPATCH_PATH, { method: "POST", keepalive: true }).catch(
      () => {},
    );
  }

  /** Перечитать таблицы после записи (+ ленту действий). */
  async function refresh(keys: TableKey[]) {
    if (keys.some((k) => k !== "inbox")) kickPush();
    try {
      setRows(await fetchRows([...keys, "audit"]));
    } catch {
      throw new DataError(
        tr("errors.supabase.izmeneniya_sohraneny_no_spisok_ne"),
      );
    }
    emit();
  }

  // ---------- Аватары: временные ссылки пачкой (список из 30 студентов —
  // один запрос), кеш на время жизни ссылки
  const AVATAR_TTL_SEC = SIGNED_URL_TTL_SEC.avatar;
  /** Своё фото фона студента (миграция 20261208120000_student_background_photo) */
  const BACKGROUND_BUCKET = "student-backgrounds";
  const avatarUrls = new Map<string, { url: Promise<string>; until: number }>();
  let avatarQueue: {
    path: string;
    resolve: (url: string) => void;
    reject: (e: unknown) => void;
  }[] = [];

  function flushAvatars() {
    const batch = avatarQueue;
    avatarQueue = [];
    client()
      .storage.from("avatars")
      .createSignedUrls(
        batch.map((b) => b.path),
        AVATAR_TTL_SEC,
      )
      .then(({ data, error }) => {
        for (const b of batch) {
          const url = data?.find((d) => d.path === b.path)?.signedUrl;
          if (url && !error) b.resolve(url);
          else {
            avatarUrls.delete(b.path);
            b.reject(toDataError(error ?? { statusCode: "404" }));
          }
        }
      });
  }

  function getAvatarUrl(path: string): Promise<string> {
    const cached = avatarUrls.get(path);
    if (cached && cached.until > Date.now()) return cached.url;
    const url = new Promise<string>((resolve, reject) => {
      if (!avatarQueue.length) setTimeout(flushAvatars, 30);
      avatarQueue.push({ path, resolve, reject });
    });
    // Ссылку обновляем заранее, за 5 минут до истечения
    avatarUrls.set(path, {
      url,
      until: Date.now() + (AVATAR_TTL_SEC - 300) * 1000,
    });
    return url;
  }

  function requireUser(): SessionUser {
    const user = currentUser();
    if (!user) throw new DataError(tr("errors.route_auth.sessiya_istekla_voydite_snova"));
    return user;
  }

  const client = () => getClient();

  function requireTeacher() {
    const id = requireUser().teacherId;
    if (!id) throw new DataError(tr("errors.supabase.uchetnaya_zapis_ne_privyazana_k"));
    return id;
  }

  /** Учреждение вошедшего — ключ строки institution_settings. */
  function requireInstitution() {
    const id = requireUser().institutionId;
    if (!id) throw new DataError(tr("errors.supabase.uchetnaya_zapis_ne_privyazana_k_2"));
    return id;
  }

  function requireStudent() {
    const id = requireUser().studentId;
    if (!id) throw new DataError(tr("errors.supabase.uchetnaya_zapis_ne_privyazana_k_3"));
    return id;
  }

  /**
   * Загрузка в Storage по подписанной ссылке через XHR — ради прогресса
   * (fetch в supabase-js его не сообщает). Формат запроса — как у
   * storage.uploadToSignedUrl().
   */
  async function uploadFile(
    kind: FileKind,
    path: string,
    file: File,
    onProgress?: OnProgress,
  ) {
    // Тип — по расширению (бакет принимает только FILE_TYPES)
    const contentType = storageContentType(kind, file.name);
    if (!contentType) throw new DataError(tr("errors.supabase.takoy_tip_fayla_zagruzit_nelzya"));
    const { data, error } = await client()
      .storage.from(BUCKETS[kind])
      .createSignedUploadUrl(path);
    if (error || !data) throw toDataError(error);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", data.signedUrl);
      if (SUPABASE_PUBLISHABLE_KEY)
        xhr.setRequestHeader("apikey", SUPABASE_PUBLISHABLE_KEY);
      xhr.setRequestHeader("x-upsert", "false");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable)
          onProgress?.(Math.min(99, (e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        let body: PgError = { statusCode: String(xhr.status) };
        try {
          body = { ...body, ...JSON.parse(xhr.responseText) };
        } catch {}
        reject(toDataError(body));
      };
      xhr.onerror = () =>
        reject(new DataError(tr("errors.supabase.net_soedineniya_s_serverom_supabase")));
      const body = new FormData();
      body.append("cacheControl", "3600");
      body.append("", new File([file], file.name, { type: contentType }));
      xhr.send(body);
    });
    onProgress?.(100);
  }

  function removeFile(kind: FileKind, path: string) {
    void client().storage.from(BUCKETS[kind]).remove([path]);
  }

  // Материалы, удалённые «с отменой»: файл стирается, когда окно отмены прошло
  const pendingRemovals = new Map<string, ReturnType<typeof setTimeout>>();

  // ---------- Строки для записи

  function assignmentRow(input: AssignmentInput) {
    return {
      // Модуль задан — группу и дисциплину возьмёт из него триггер
      ...(input.moduleId
        ? { module_id: input.moduleId }
        : { group_id: input.group, subject_id: input.subjectId }),
      title: input.title.trim(),
      description: input.description.trim() || null,
      deadline: input.deadline,
      max_score: input.maxScore,
    };
  }

  function studentRow(patch: Partial<StudentInput>) {
    const row: Record<string, unknown> = {};
    if (patch.name !== undefined) row.full_name = patch.name;
    if (patch.email !== undefined) row.email = patch.email;
    if (patch.group !== undefined) row.group_id = patch.group;
    if (patch.status !== undefined)
      row.status = STUDENT_STATUS_TO_DB[patch.status];
    // course не хранится: он берётся из группы
    return row;
  }

  function teacherRow(patch: Partial<TeacherInput>) {
    const row: Record<string, unknown> = {};
    if (patch.name !== undefined) row.full_name = patch.name;
    if (patch.email !== undefined) row.email = patch.email;
    // Без кафедры — null (ссылка на справочник departments по названию)
    if (patch.department !== undefined)
      row.department = patch.department || null;
    if (patch.position !== undefined) row.position = patch.position;
    if (patch.status !== undefined)
      row.status = TEACHER_STATUS_TO_DB[patch.status];
    return row;
  }

  /** ИИН — в student_private (только админ): пустой — строку удалить. */
  async function saveIin(id: string, iin: string | null | undefined) {
    if (iin === undefined) return;
    const table = client().from("student_private");
    if (iin)
      await run(table.upsert({ student_id: id, iin }), {
        "23505": tr("errors.supabase.student_s_takim_iin_uzhe"),
      });
    else await run(table.delete().eq("student_id", id));
  }

  /** Тип теста — колонка tests.kind (RLS «teacher: own», триггер — только автор). */
  async function writeTestKind(id: string, kind: TestKind) {
    const updated = await run(
      client()
        .from("tests")
        .update({ kind: TEST_KIND_TO_DB[kind] })
        .eq("id", id)
        .select("id"),
    );
    if (!updated?.length) throw new DataError(tr("errors.api.tip_testa_menyaet_tolko_avtor"));
  }

  /** Основа обучения — в student_funding: не указана — строку удалить. */
  async function saveFunding(id: string, funding: Funding | null | undefined) {
    if (funding === undefined) return;
    const table = client().from("student_funding");
    if (funding)
      await run(
        table.upsert(
          { student_id: id, funding: FUNDING_TO_DB[funding] },
          { onConflict: "institution_id,student_id" },
        ),
      );
    else await run(table.delete().eq("student_id", id));
  }

  /** Телефон — в teacher_private (только админ): пустой — строку удалить. */
  async function savePhone(id: string, phone: string | undefined) {
    if (phone === undefined) return;
    const table = client().from("teacher_private");
    if (phone.trim())
      await run(table.upsert({ teacher_id: id, phone: phone.trim() }));
    else await run(table.delete().eq("teacher_id", id));
  }

  /** current — группа до правки: снять форму обучения (null), если была. */
  function groupRow(patch: Partial<GroupInput>, current?: GroupInput) {
    const row: Record<string, unknown> = {};
    if (patch.id !== undefined) row.id = patch.id;
    if (patch.course !== undefined) row.course = patch.course;
    if (patch.specialtyId !== undefined) row.specialty_id = patch.specialtyId;
    // Без формы обучения колонку не пишем: группа создаётся и до миграции
    // 20261111120000; снять форму (null) — только если она была
    if (patch.studyForm) row.study_form = STUDY_FORM_TO_DB[patch.studyForm];
    else if (patch.studyForm === null && current?.studyForm)
      row.study_form = null;
    if (patch.curatorId !== undefined) row.curator_id = patch.curatorId;
    if (patch.headmanId !== undefined) row.headman_id = patch.headmanId;
    return row;
  }

  function roomRow(patch: Partial<RoomInput>) {
    const row: Record<string, unknown> = {};
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.capacity !== undefined) row.capacity = patch.capacity;
    if (patch.building !== undefined) row.building = patch.building;
    if (patch.type !== undefined) row.type = ROOM_TYPE_TO_DB[patch.type];
    return row;
  }

  /** current — запись до правки: снять форму контроля (null), если была. */
  function curriculumRow(
    patch: Partial<CurriculumInput>,
    current?: CurriculumInput,
  ) {
    const row: Record<string, unknown> = {};
    if (patch.group !== undefined) row.group_id = patch.group;
    if (patch.semester !== undefined) row.semester = patch.semester;
    if (patch.subjectId !== undefined) row.subject_id = patch.subjectId;
    if (patch.teacherId !== undefined) row.teacher_id = patch.teacherId;
    if (patch.hours !== undefined) row.hours = patch.hours;
    if (patch.credits !== undefined) row.credits = patch.credits;
    // Без формы контроля колонку не пишем: план добавляется и до миграции
    // 20261110120100; снять форму (null) — только если она была (колонка есть)
    if (patch.control) row.control = CONTROL_FORM_TO_DB[patch.control];
    else if (patch.control === null && current?.control) row.control = null;
    return row;
  }

  async function setTeacherSubjects(teacherId: string, subjectIds: string[]) {
    await run(
      client().from("teacher_subjects").delete().eq("teacher_id", teacherId),
    );
    if (subjectIds.length)
      await run(
        client()
          .from("teacher_subjects")
          .insert(
            subjectIds.map((s) => ({ teacher_id: teacherId, subject_id: s })),
          ),
      );
  }

  async function insertAll(table: string, list: unknown[] | undefined) {
    if (list?.length) await run(client().from(table).insert(list));
  }

  /** Запрос к серверным обработчикам админки (секретный ключ — только там). */
  async function postAdmin<T>(path: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new DataError(tr("errors.supabase.net_soedineniya_s_serverom"));
    }
    const data = (await res.json().catch(() => null)) as
      (T & { error?: string }) | null;
    if (!res.ok || !data)
      throw new DataError(data?.error ?? tr("errors.supabase.oshibka_servera", { status: res.status }));
    return data;
  }

  const EMAIL_TAKEN = { "23505": tr("errors.api.takoy_email_uzhe_ispolzuetsya") };
  const SPECIALTY_TAKEN = {
    "23505": tr("errors.supabase.takaya_specialnost_kod_ili_nazvanie"),
  };
  function lessonRow(input: LessonInput) {
    return {
      day: input.day,
      slot: input.slot,
      group_id: input.group,
      subject_id: input.subjectId,
      teacher_id: input.teacherId,
      room_id: input.roomId,
      type: LESSON_TYPE_TO_DB[input.type],
    };
  }

  const api: DataApi = {
    source: "supabase",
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

    // ---------- Студенты
    async createStudent(input) {
      assertUniqueEmail(db().students, input.email);
      const id = nextStudentId(db());
      await run(
        client()
          .from("students")
          .insert({ id, ...studentRow(input) }),
        EMAIL_TAKEN,
      );
      try {
        await saveIin(id, input.iin || undefined);
        await saveFunding(id, input.funding || undefined);
      } catch (e) {
        // ИИН или основа обучения не приняты — студента без них не оставляем
        await client().from("students").delete().eq("id", id);
        throw e;
      }
      await refresh(["students", "studentPrivate", "studentFunding"]);
      return (
        db().students.find((s) => s.id === id) ?? {
          ...input,
          id,
          archivedAt: null,
        }
      );
    },

    async updateStudent(id, patch) {
      if (patch.email) assertUniqueEmail(db().students, patch.email, id);
      const row = studentRow(patch);
      // Форма присылает все поля — ИИН пишем, только если он поменялся
      const before = db().students.find((s) => s.id === id)?.iin ?? null;
      const iin = (patch.iin ?? null) !== before ? patch.iin : undefined;
      const fundingBefore =
        db().students.find((s) => s.id === id)?.funding ?? null;
      const funding =
        patch.funding !== undefined && patch.funding !== fundingBefore
          ? patch.funding
          : undefined;
      if (
        !Object.keys(row).length &&
        iin === undefined &&
        funding === undefined
      )
        return;
      // Сначала ИИН: база проверит формат и уникальность до остальных правок
      await saveIin(id, iin);
      await saveFunding(id, funding);
      if (Object.keys(row).length) {
        const updated = await run(
          client().from("students").update(row).eq("id", id).select("id"),
          EMAIL_TAKEN,
        );
        if (!updated?.length) throw new DataError(NOT_FOUND());
      }
      // Перевод в другую группу снимает старосту (триггер в базе)
      await refresh(
        patch.group
          ? ["students", "studentPrivate", "studentFunding", "groups"]
          : ["students", "studentPrivate", "studentFunding"],
      );
    },

    async deleteStudents(ids) {
      const removed = db().students.filter((s) => ids.includes(s.id));
      // Оценки и посещаемость удалятся каскадом — сохраняем их для отмены
      const [students, personal, funding, grades, attendance] =
        await Promise.all([
          run(client().from("students").select("*").in("id", ids)),
          run<{ student_id: string }[]>(
            client().from("student_private").select("*").in("student_id", ids),
          ),
          // Таблицы ещё нет (миграция не применена) — сохранять нечего
          run<{ student_id: string }[]>(
            client().from("student_funding").select("*").in("student_id", ids),
          ).catch((e) => {
            if (e instanceof SchemaPendingError) return [];
            throw e;
          }),
          selectAll<{ student_id: string }>(
            "grades",
            RAW_GRADE_COLUMNS,
            [["id", true]],
            (q) => q.in("student_id", ids),
          ),
          selectAll<{ student_id: string }>(
            "attendance",
            "*",
            TABLES.attendance.order,
            (q) => q.in("student_id", ids),
          ),
        ]);
      const deleted = await run(
        client().from("students").delete().in("id", ids).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      for (const row of (students ?? []) as { id: string }[])
        trash.set(`student:${row.id}`, {
          students: [row],
          student_private: (personal ?? []).filter(
            (p) => p.student_id === row.id,
          ),
          student_funding: (funding ?? []).filter(
            (p) => p.student_id === row.id,
          ),
          grades: grades.filter((g) => g.student_id === row.id),
          attendance: attendance.filter((a) => a.student_id === row.id),
          // Староста снимается (on delete set null) — вернём при отмене
          headOf: db()
            .groups.filter((g) => g.headmanId === row.id)
            .map((g) => g.id),
        });
      await refresh([
        "students",
        "studentPrivate",
        "studentFunding",
        "grades",
        "attendance",
        "groups",
      ]);
      return removed;
    },

    async restoreStudents(students: Student[]) {
      const saved = students.map((s) => trash.get(`student:${s.id}`));
      await insertAll(
        "students",
        students.map(
          (s, i) =>
            saved[i]?.students[0] ?? {
              id: s.id,
              ...studentRow(s),
            },
        ),
      );
      for (const [i, s] of students.entries())
        if (saved[i]) {
          await insertAll("student_private", saved[i].student_private);
          await insertAll("student_funding", saved[i].student_funding);
        } else {
          await saveIin(s.id, s.iin || undefined);
          await saveFunding(s.id, s.funding || undefined);
        }
      await insertAll(
        "grades",
        saved.flatMap((t) => t?.grades ?? []),
      );
      await insertAll(
        "attendance",
        saved.flatMap((t) => t?.attendance ?? []),
      );
      for (const [i, s] of students.entries())
        for (const groupId of (saved[i]?.headOf ?? []) as string[])
          await run(
            client()
              .from("groups")
              .update({ headman_id: s.id })
              .eq("id", groupId),
          );
      students.forEach((s) => trash.delete(`student:${s.id}`));
      await refresh([
        "students",
        "studentPrivate",
        "studentFunding",
        "grades",
        "attendance",
        "groups",
      ]);
    },

    async updateStudents(ids, patch) {
      const row = studentRow(patch);
      if (!ids.length || !Object.keys(row).length) return;
      const updated = await run(
        client().from("students").update(row).in("id", ids).select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      // Перевод снимает старосту (триггер), курс берётся из группы
      await refresh(["students", "groups"]);
    },

    async archiveStudents(ids) {
      const archived = db().students.filter((s) => ids.includes(s.id));
      const updated = await run(
        client()
          .from("students")
          .update({ archived_at: new Date().toISOString() })
          .in("id", ids)
          .select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["students"]);
      return archived;
    },

    async unarchiveStudents(ids) {
      await run(
        client().from("students").update({ archived_at: null }).in("id", ids),
      );
      await refresh(["students"]);
    },

    // ---------- Преподаватели
    async createTeacher(input) {
      assertUniqueEmail(db().teachers, input.email);
      checkTeacherDepartment(db(), input.department);
      const id = nextTeacherId(db().teachers);
      await run(
        client()
          .from("teachers")
          .insert({ id, ...teacherRow(input) }),
        EMAIL_TAKEN,
      );
      try {
        await savePhone(id, input.phone || undefined);
      } catch (e) {
        await client().from("teachers").delete().eq("id", id);
        throw e;
      }
      await setTeacherSubjects(id, input.subjectIds);
      await refresh(["teachers", "teacherPrivate", "teacherSubjects"]);
      return (
        db().teachers.find((t) => t.id === id) ?? {
          ...input,
          id,
          archivedAt: null,
        }
      );
    },

    async updateTeacher(id, patch) {
      if (patch.email) assertUniqueEmail(db().teachers, patch.email, id);
      checkTeacherDepartment(db(), patch.department);
      const row = teacherRow(patch);
      if (Object.keys(row).length) {
        const updated = await run(
          client().from("teachers").update(row).eq("id", id).select("id"),
          EMAIL_TAKEN,
        );
        if (!updated?.length) throw new DataError(NOT_FOUND());
      }
      const before = db().teachers.find((t) => t.id === id)?.phone ?? "";
      if (patch.phone !== undefined && patch.phone.trim() !== before)
        await savePhone(id, patch.phone);
      if (patch.subjectIds) await setTeacherSubjects(id, patch.subjectIds);
      await refresh(["teachers", "teacherPrivate", "teacherSubjects"]);
    },

    async deleteTeacher(id) {
      const teacher = db().teachers.find((t) => t.id === id);
      if (!teacher) throw new DataError(tr("errors.api.prepodavatel_ne_nayden"));
      const lessons = db().lessons.filter((l) => l.teacherId === id).length;
      if (lessons > 0)
        throw new DataError(
          tr("errors.api.u_prepodavatelya_zanyatiy_v_raspisanii", { lessons }),
        );
      const [raw, personal, links, curriculum] = await Promise.all([
        run(client().from("teachers").select("*").eq("id", id)),
        run(client().from("teacher_private").select("*").eq("teacher_id", id)),
        run(
          client()
            .from("teacher_subjects")
            .select("teacher_id, subject_id")
            .eq("teacher_id", id),
        ),
        run(client().from("curriculum").select("id").eq("teacher_id", id)),
      ]);
      const deleted = await run(
        client().from("teachers").delete().eq("id", id).select("id"),
        {
          "23503":
            tr("errors.supabase.prepodavatel_ukazan_v_zadaniyah_ili"),
        },
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      trash.set(`teacher:${id}`, {
        teachers: raw ?? [],
        teacher_private: personal ?? [],
        teacher_subjects: links ?? [],
        curriculum: curriculum ?? [],
        curatorOf: db()
          .groups.filter((g) => g.curatorId === id)
          .map((g) => g.id),
      });
      await refresh([
        "teachers",
        "teacherPrivate",
        "teacherSubjects",
        "groups",
        "curriculum",
      ]);
      return teacher;
    },

    async restoreTeacher(teacher: Teacher) {
      // Позиция в списке восстановится сама: created_at сохранён
      const saved = trash.get(`teacher:${teacher.id}`);
      await insertAll(
        "teachers",
        saved?.teachers ?? [{ id: teacher.id, ...teacherRow(teacher) }],
      );
      if (saved) {
        await insertAll("teacher_private", saved.teacher_private);
        await insertAll("teacher_subjects", saved.teacher_subjects);
      } else {
        await savePhone(teacher.id, teacher.phone || undefined);
        await setTeacherSubjects(teacher.id, teacher.subjectIds);
      }
      const curriculumIds = (saved?.curriculum ?? []).map(
        (c) => (c as { id: string }).id,
      );
      if (curriculumIds.length)
        await run(
          client()
            .from("curriculum")
            .update({ teacher_id: teacher.id })
            .in("id", curriculumIds),
        );
      const curatorOf = (saved?.curatorOf ?? []) as string[];
      if (curatorOf.length)
        await run(
          client()
            .from("groups")
            .update({ curator_id: teacher.id })
            .in("id", curatorOf),
        );
      trash.delete(`teacher:${teacher.id}`);
      await refresh([
        "teachers",
        "teacherPrivate",
        "teacherSubjects",
        "groups",
        "curriculum",
      ]);
    },

    async updateTeachers(ids, patch) {
      checkTeacherDepartment(db(), patch.department);
      const row = teacherRow(patch);
      if (!ids.length || !Object.keys(row).length) return;
      const updated = await run(
        client().from("teachers").update(row).in("id", ids).select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["teachers"]);
    },

    async archiveTeachers(ids) {
      checkTeacherArchive(db(), ids);
      const archived = db().teachers.filter((t) => ids.includes(t.id));
      const updated = await run(
        client()
          .from("teachers")
          .update({ archived_at: new Date().toISOString() })
          .in("id", ids)
          .select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["teachers"]);
      return archived;
    },

    async unarchiveTeachers(ids) {
      await run(
        client().from("teachers").update({ archived_at: null }).in("id", ids),
      );
      await refresh(["teachers"]);
    },

    async importPeople(kind, rows, groups) {
      const report = await postAdmin<ImportReport>("/api/admin/import", {
        kind,
        rows,
        groups,
      });
      await refresh(
        kind === "teachers"
          ? ["teachers", "teacherPrivate", "teacherSubjects"]
          : ["groups", "students", "studentPrivate"],
      );
      return report;
    },

    async importSchedule(payload) {
      const result = await run<ScheduleImportReport>(
        client().rpc("import_schedule", scheduleImportArgs(payload)),
        { P0002: tr("errors.api.raspisanie_izmenilos_obnovite_stranicu_i") },
      );
      await refresh([
        "lessons",
        "subjects",
        "rooms",
        "teacherSubjects",
        "attendance",
      ]);
      return result;
    },

    async importGroups(rows) {
      const report = await postAdmin<GroupImportReport>(
        "/api/admin/import-groups",
        { rows },
      );
      await refresh(["groups"]);
      return report;
    },

    async invitePeople(kind, ids) {
      const { results } = await postAdmin<{ results: InviteResult[] }>(
        "/api/admin/invite",
        { kind, ids },
      );
      await refresh([kind]);
      return results;
    },

    async logExport(list, ids) {
      await run(client().rpc("log_export", { p_table: list, p_ids: ids }));
      await refresh([]);
    },

    // ---------- Группы
    async createGroup(input) {
      const group = { ...input, id: normalizeGroupCode(input.id) };
      checkGroup(db(), group);
      await run(client().from("groups").insert(groupRow(group)), {
        "23505": tr("errors.groups.gruppa_uzhe_suschestvuet", { id: group.id }),
      });
      await refresh(["groups"]);
      return db().groups.find((g) => g.id === group.id) ?? group;
    },

    async updateGroup(id, patch) {
      const current = db().groups.find((g) => g.id === id);
      if (!current) throw new DataError(tr("errors.api.gruppa_ne_naydena_2"));
      const nextId = normalizeGroupCode(patch.id ?? id);
      checkGroup(db(), { ...current, ...patch, id: nextId }, id);
      // Код — только если поменялся: переименование каскадом меняет ссылки
      const row = groupRow(
        {
          ...patch,
          id: nextId === id ? undefined : nextId,
        },
        current,
      );
      if (!Object.keys(row).length) return;
      const updated = await run(
        client().from("groups").update(row).eq("id", id).select("id"),
        { "23505": tr("errors.supabase.gruppa_uzhe_suschestvuet", { nextId }) },
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      // Курс студентов берётся из группы; при переименовании код сменился
      // во всех таблицах со ссылкой на группу
      await refresh(
        nextId === id
          ? ["groups", "students"]
          : [
              "groups",
              "students",
              "curriculum",
              "lessons",
              "materials",
              "assignments",
              "tests",
              "notifications",
            ],
      );
    },

    async deleteGroup(id) {
      const group = db().groups.find((g) => g.id === id);
      if (!group) throw new DataError(tr("errors.api.gruppa_ne_naydena_2"));
      checkGroupDelete(db(), id);
      // Учебный план удалится каскадом — сохраняем для отмены
      const curriculum = await run(
        client().from("curriculum").select("*").eq("group_id", id),
      );
      const deleted = await run(
        client().from("groups").delete().eq("id", id).select("id"),
        { "23503": tr("errors.supabase.gruppa_svyazana_s_drugimi_dannymi") },
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      trash.set(`group:${id}`, { curriculum: curriculum ?? [] });
      await refresh(["groups", "curriculum"]);
      return group;
    },

    async restoreGroup(group) {
      await run(client().from("groups").insert(groupRow(group)));
      await insertAll("curriculum", trash.get(`group:${group.id}`)?.curriculum);
      trash.delete(`group:${group.id}`);
      await refresh(["groups", "curriculum"]);
    },

    // ---------- Кафедры
    async createDepartment(name) {
      const value = normalizeDepartmentName(name);
      checkDepartment(db(), value);
      const row = await run(
        client()
          .from("departments")
          .insert({ name: value })
          .select("id")
          .single(),
        { "23505": tr("errors.supabase.kafedra_uzhe_est", { value }) },
      );
      const id = (row as unknown as { id: string }).id;
      await refresh(["departments"]);
      return db().departments.find((d) => d.id === id) ?? { id, name: value };
    },

    async updateDepartment(id, name) {
      const current = db().departments.find((d) => d.id === id);
      if (!current) throw new DataError(tr("errors.api.kafedra_ne_naydena"));
      const value = normalizeDepartmentName(name);
      checkDepartment(db(), value, id);
      if (value === current.name) return;
      const updated = await run(
        client()
          .from("departments")
          .update({ name: value })
          .eq("id", id)
          .select("id"),
        { "23505": tr("errors.supabase.kafedra_uzhe_est", { value }) },
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      // Название у преподавателей сменилось каскадом
      await refresh(["departments", "teachers"]);
    },

    async deleteDepartment(id) {
      const department = db().departments.find((d) => d.id === id);
      if (!department) throw new DataError(tr("errors.api.kafedra_ne_naydena"));
      checkDepartmentDelete(db(), id);
      const deleted = await run(
        client().from("departments").delete().eq("id", id).select("id"),
        {
          "23503":
            tr("errors.supabase.k_kafedre_privyazany_prepodavateli_ili"),
        },
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      await refresh(["departments"]);
      return department;
    },

    async restoreDepartment(department) {
      await run(
        client()
          .from("departments")
          .insert({ id: department.id, name: department.name }),
      );
      await refresh(["departments"]);
    },

    // ---------- Специальности
    async createSpecialty(input) {
      const value = normalizeSpecialty(input);
      checkSpecialty(db(), value);
      const row = await run(
        client()
          .from("specialties")
          .insert(specialtyToDb(value))
          .select("id")
          .single(),
        SPECIALTY_TAKEN,
      );
      const id = (row as unknown as { id: string }).id;
      await refresh(["specialties"]);
      return db().specialties.find((s) => s.id === id) ?? { ...value, id };
    },

    async updateSpecialty(id, input) {
      if (!db().specialties.some((s) => s.id === id))
        throw new DataError(tr("errors.api.specialnost_ne_naydena"));
      const value = normalizeSpecialty(input);
      checkSpecialty(db(), value, id);
      const updated = await run(
        client()
          .from("specialties")
          .update(specialtyToDb(value))
          .eq("id", id)
          .select("id"),
        SPECIALTY_TAKEN,
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["specialties"]);
    },

    async deleteSpecialty(id) {
      const specialty = db().specialties.find((s) => s.id === id);
      if (!specialty) throw new DataError(tr("errors.api.specialnost_ne_naydena"));
      checkSpecialtyDelete(db(), id);
      const deleted = await run(
        client().from("specialties").delete().eq("id", id).select("id"),
        {
          "23503":
            tr("errors.supabase.k_specialnosti_privyazany_gruppy_snachal"),
        },
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      await refresh(["specialties"]);
      return specialty;
    },

    async restoreSpecialty(specialty) {
      await run(
        client()
          .from("specialties")
          .insert({ id: specialty.id, ...specialtyToDb(specialty) }),
      );
      await refresh(["specialties"]);
    },

    async importSpecialties(rows) {
      // Проверка по свежему снимку; база повторит её (check и индексы)
      const checked = validateSpecialties(db(), rows);
      const valid = checked.filter((r) => r.input);
      // Один insert — все строки вместе или ни одной
      if (valid.length)
        await run(
          client()
            .from("specialties")
            .insert(valid.map((r) => specialtyToDb(r.input!))),
          {
            ...SPECIALTY_TAKEN,
            "23503": tr("errors.supabase.kafedra_ne_naydena_obnovite_stranicu"),
          },
        );
      await refresh(["specialties"]);
      return {
        added: valid.map((r) => ({ row: r.row, name: r.input!.name })),
        skipped: checked
          .filter((r) => !r.input)
          .map((r) => ({
            row: r.row,
            name: r.values["Специальность"] ?? "",
            reasons: r.errors,
          })),
      };
    },

    // ---------- Аудитории
    async createRoom(input) {
      checkRoom(db(), input);
      const id = nextRoomId(db(), input.name);
      await run(
        client()
          .from("rooms")
          .insert({ id, ...roomRow(input) }),
      );
      await refresh(["rooms"]);
      return db().rooms.find((r) => r.id === id) ?? { ...input, id };
    },

    async updateRoom(id, patch) {
      const current = db().rooms.find((r) => r.id === id);
      if (!current) throw new DataError(tr("errors.api.auditoriya_ne_naydena"));
      checkRoom(db(), { ...current, ...patch }, id);
      const row = roomRow(patch);
      if (!Object.keys(row).length) return;
      const updated = await run(
        client().from("rooms").update(row).eq("id", id).select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["rooms"]);
    },

    async deleteRoom(id) {
      const room = db().rooms.find((r) => r.id === id);
      if (!room) throw new DataError(tr("errors.api.auditoriya_ne_naydena"));
      checkRoomDelete(db(), id);
      const deleted = await run(
        client().from("rooms").delete().eq("id", id).select("id"),
        {
          "23503":
            tr("errors.supabase.v_auditorii_est_pary_po"),
        },
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      await refresh(["rooms"]);
      return room;
    },

    async restoreRoom(room) {
      await run(
        client()
          .from("rooms")
          .insert({ id: room.id, ...roomRow(room) }),
      );
      await refresh(["rooms"]);
    },

    // ---------- Учебный план
    async createCurriculumItem(input) {
      checkCurriculum(db(), input);
      const row = await run(
        client()
          .from("curriculum")
          .insert(curriculumRow(input))
          .select("id")
          .single(),
        {
          "23505": tr("errors.api.disciplina_uzhe_est_v_plane", { group: input.group, semester: input.semester }),
        },
      );
      const id = (row as unknown as { id: string }).id;
      await refresh(["curriculum"]);
      return db().curriculum.find((c) => c.id === id) ?? { ...input, id };
    },

    async updateCurriculumItem(id, patch) {
      const current = db().curriculum.find((c) => c.id === id);
      if (!current) throw new DataError(tr("errors.api.zapis_uchebnogo_plana_ne_naydena"));
      checkCurriculum(db(), { ...current, ...patch }, id);
      const row = curriculumRow(patch, current);
      if (!Object.keys(row).length) return;
      const updated = await run(
        client().from("curriculum").update(row).eq("id", id).select("id"),
        { "23505": tr("errors.supabase.takaya_disciplina_uzhe_est_v") },
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["curriculum"]);
    },

    async deleteCurriculumItem(id) {
      const item = db().curriculum.find((c) => c.id === id);
      if (!item) throw new DataError(tr("errors.api.zapis_uchebnogo_plana_ne_naydena"));
      const deleted = await run(
        client().from("curriculum").delete().eq("id", id).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      await refresh(["curriculum"]);
      return item;
    },

    async restoreCurriculumItem(item) {
      await run(
        client()
          .from("curriculum")
          .insert({ id: item.id, ...curriculumRow(item) }),
      );
      await refresh(["curriculum"]);
    },

    async createCurriculumItems(inputs) {
      checkCurriculumBatch(db(), inputs);
      if (!inputs.length) return [];
      // Один insert — все строки вместе или ни одной
      const rows = await run(
        client()
          .from("curriculum")
          .insert(inputs.map((input) => curriculumRow(input)))
          .select("id"),
        {
          "23505":
            tr("errors.supabase.plan_izmenilsya_chast_disciplin_uzhe"),
        },
      );
      const ids = new Set(
        ((rows ?? []) as unknown as { id: string }[]).map((r) => r.id),
      );
      await refresh(["curriculum"]);
      return db().curriculum.filter((c) => ids.has(c.id));
    },

    async deleteCurriculumItems(ids) {
      if (!ids.length) return;
      await run(client().from("curriculum").delete().in("id", ids));
      await refresh(["curriculum"]);
    },

    async importCurriculum(rows) {
      // Проверка по свежему снимку; база повторит её (check и unique плана)
      const plan = planCurriculum(db(), rows);
      const report = curriculumReport(plan);
      const TAKEN = {
        "23505":
          tr("errors.supabase.disciplina_uzhe_est_v_plane"),
      };
      // Строку, которую не приняла база, — в пропущенные, остальные пишем
      const failed = (r: CurriculumImportRow, e: unknown) => {
        if (!(e instanceof DataError)) throw e;
        report.skipped.push({
          row: r.row,
          title: curriculumRowTitle(r),
          reasons: [e.message],
        });
      };
      if (plan.newSubjects.length)
        await run(
          client()
            .from("subjects")
            .insert(
              plan.newSubjects.map(({ id, name, credits }) => ({
                id,
                name,
                credits,
              })),
            ),
          {
            "23505":
              tr("errors.supabase.spravochnik_disciplin_izmenilsya_obnovit"),
          },
        );

      const inserts = plan.rows.filter((r) => r.action === "insert");
      if (inserts.length)
        try {
          // Обычно — один insert; не принят — по строке
          await run(
            client()
              .from("curriculum")
              .insert(inserts.map((r) => curriculumRow(r.input!))),
            TAKEN,
          );
        } catch (e) {
          if (!(e instanceof DataError)) throw e;
          for (const r of inserts)
            await run(
              client().from("curriculum").insert(curriculumRow(r.input!)),
              TAKEN,
            ).catch((err) => {
              failed(r, err);
              report.inserted -= 1;
            });
        }

      await Promise.all(
        plan.rows
          .filter((r) => r.action === "update")
          .map(async (r) => {
            const current = db().curriculum.find((c) => c.id === r.itemId);
            try {
              const updated = await run(
                client()
                  .from("curriculum")
                  .update(curriculumRow(r.input!, current))
                  .eq("id", r.itemId!)
                  .select("id"),
              );
              if (!updated?.length) throw new DataError(NOT_FOUND());
            } catch (err) {
              failed(r, err);
              report.updated -= 1;
            }
          }),
      );
      report.skipped.sort((a, b) => a.row - b.row);
      await refresh(["subjects", "curriculum"]);
      return report;
    },

    // ---------- Расписание
    async createLesson(input, options = {}) {
      checkLesson(db(), input, options);
      // Триггер в базе повторяет проверку (если расписание успели изменить)
      const row = await run(
        client()
          .from("lessons")
          .insert({
            ...lessonRow(input),
            conflict_ack: Boolean(options.confirmConflicts),
          })
          .select(COLUMNS.lessons)
          .single(),
      );
      await refresh(["lessons"]);
      return mapLesson(row as unknown as LessonRow);
    },

    async updateLesson(id, input, options = {}) {
      const lesson = db().lessons.find((l) => l.id === id);
      if (!lesson) throw new DataError(tr("errors.api.zanyatie_ne_naydeno"));
      checkLessonDayChange(db(), lesson, input);
      checkLesson(db(), input, options, id);
      const updated = await run(
        client()
          .from("lessons")
          .update({
            ...lessonRow(input),
            conflict_ack: Boolean(options.confirmConflicts),
          })
          .eq("id", id)
          .select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["lessons"]);
    },

    async deleteLesson(id) {
      const lesson = db().lessons.find((l) => l.id === id);
      if (!lesson) throw new DataError(tr("errors.api.zanyatie_ne_naydeno"));
      const attendance = await selectAll(
        "attendance",
        "*",
        TABLES.attendance.order,
        (q) => q.eq("lesson_id", id),
      );
      const deleted = await run(
        client().from("lessons").delete().eq("id", id).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      trash.set(`lesson:${id}`, { attendance });
      await refresh(["lessons", "attendance"]);
      return lesson;
    },

    async restoreLesson(lesson: Lesson) {
      // Возвращаем как было — конфликт, если он появился, будет виден в сетке
      await run(
        client()
          .from("lessons")
          .insert({ id: lesson.id, ...lessonRow(lesson), conflict_ack: true }),
      );
      await insertAll(
        "attendance",
        trash.get(`lesson:${lesson.id}`)?.attendance,
      );
      trash.delete(`lesson:${lesson.id}`);
      await refresh(["lessons", "attendance"]);
    },

    // ---------- Журнал
    // ---------- Профиль студента (миграция student_profile)
    async getMyProfile() {
      const user = requireUser();
      const row = await run<{
        email: string | null;
        settings: unknown;
      } | null>(
        client()
          .from("profiles")
          .select("email, settings")
          .eq("id", user.id)
          .maybeSingle(),
      );
      return {
        email: row?.email ?? user.email,
        settings: readSettings(row?.settings),
      };
    },

    async updateMyProfile(patch) {
      const user = requireUser();
      // p_nickname = null — ник в базе не меняется (интерфейса ника больше нет)
      const row = await run<{ settings: unknown }>(
        client().rpc("update_my_profile", {
          p_nickname: null,
          p_settings: patch.settings ?? null,
        }),
      );
      return {
        email: user.email,
        settings: readSettings(row.settings),
      };
    },

    async uploadAvatar(image) {
      const user = requireUser();
      const path = `${user.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await client()
        .storage.from("avatars")
        .upload(path, image, { contentType: "image/jpeg" });
      if (error) throw toDataError(error);
      const old = await run<string | null>(
        client().rpc("set_my_avatar", { p_path: path }),
      ).catch(async (e) => {
        await client().storage.from("avatars").remove([path]);
        throw e;
      });
      if (old) void client().storage.from("avatars").remove([old]);
      await refresh(["students"]);
    },

    async removeAvatar() {
      const old = await run<string | null>(
        client().rpc("set_my_avatar", { p_path: null }),
      );
      if (old) void client().storage.from("avatars").remove([old]);
      await refresh(["students"]);
    },

    async uploadTeacherAvatar(image) {
      const user = requireUser();
      requireTeacher();
      const path = `${user.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await client()
        .storage.from("avatars")
        .upload(path, image, { contentType: "image/jpeg" });
      if (error) throw toDataError(error);
      const old = await run<string | null>(
        client().rpc("set_my_teacher_avatar", { p_path: path }),
      ).catch(async (e) => {
        await client().storage.from("avatars").remove([path]);
        throw e;
      });
      if (old) void client().storage.from("avatars").remove([old]);
      return path;
    },

    async removeTeacherAvatar() {
      const old = await run<string | null>(
        client().rpc("set_my_teacher_avatar", { p_path: null }),
      );
      if (old) void client().storage.from("avatars").remove([old]);
    },

    async getMyTeacherAvatar() {
      const id = currentUser()?.id;
      if (!id) return null;
      // Отдельно от снимка кабинета: пока миграции нет, ошибка = «фото нет»
      const { data, error } = await client()
        .from("teachers")
        .select("avatar_path")
        .eq("profile_id", id)
        .maybeSingle();
      if (error) return null;
      return (
        (data as { avatar_path: string | null } | null)?.avatar_path ?? null
      );
    },

    getAvatarUrl,

    async getMyAccent() {
      const id = currentUser()?.id;
      if (!id) return null;
      // Отдельно от профиля при входе: вход не зависит от колонки новой миграции
      const { data, error } = await client()
        .from("profiles")
        .select("accent")
        .eq("id", id)
        .maybeSingle();
      if (error) {
        if (error.code === "42703" || error.code === "PGRST204") return null;
        throw toDataError(error);
      }
      return toAccentId((data as { accent: unknown } | null)?.accent);
    },

    async setMyAccent(accent) {
      const { error } = await client().rpc("set_my_accent", {
        p_accent: accent,
      });
      if (!error) return;
      if (error.code === "PGRST202" || error.code === "42883")
        throw new SchemaPendingError();
      throw toDataError(error);
    },

    async getMyBackground() {
      const id = currentUser()?.id;
      if (!id) return NO_BACKGROUND;
      const { data, error } = await client()
        .from("ui_prefs")
        .select(
          "background_id, background_blur, background_dim, background_photo, background_photo_version",
        )
        .eq("profile_id", id)
        .maybeSingle();
      if (error) {
        // Миграции ещё нет — у всех «Без фона», как раньше
        if (
          ["42P01", "PGRST205", "42703", "PGRST204"].includes(error.code)
        )
          return NO_BACKGROUND;
        throw toDataError(error);
      }
      const row = data as {
        background_id: string | null;
        background_blur: number;
        background_dim: number;
        background_photo: string | null;
        background_photo_version: number | string | null;
      } | null;
      return rawPrefs(
        row && {
          backgroundId: row.background_id,
          blur: row.background_blur,
          dim: row.background_dim,
          photo: row.background_photo && {
            path: row.background_photo,
            version: Number(row.background_photo_version),
          },
        },
      );
    },

    async setMyBackground(prefs) {
      // Границы по каталогу проверил вызывающий (normalizePrefs), база — общие
      const { error } = await client().rpc("set_my_background", {
        p_background: prefs.backgroundId,
        p_blur: Math.round(prefs.blur),
        p_dim: Math.round(prefs.dim),
      });
      if (!error) return;
      if (error.code === "PGRST202" || error.code === "42883")
        throw new SchemaPendingError();
      throw toDataError(error);
    },

    async uploadBackgroundPhoto(blob, ext) {
      const user = requireUser();
      const path = photoPath(user.id, ext);
      const other = photoPath(user.id, ext === "webp" ? "jpg" : "webp");
      const bucket = client().storage.from(BACKGROUND_BUCKET);
      // Тот же путь — замена (upsert): файл у пользователя всегда один
      const { error } = await bucket.upload(path, blob, {
        contentType: ext === "webp" ? "image/webp" : "image/jpeg",
        upsert: true,
        cacheControl: "0",
      });
      if (error) {
        if (/bucket not found/i.test(error.message))
          throw new SchemaPendingError();
        throw toDataError(error);
      }
      const photo: BackgroundPhoto = { path, version: Date.now() };
      const { error: rpcError } = await client().rpc(
        "set_my_background_photo",
        { p_path: path, p_version: photo.version },
      );
      if (rpcError) {
        if (rpcError.code === "PGRST202" || rpcError.code === "42883")
          throw new SchemaPendingError();
        throw toDataError(rpcError);
      }
      // Прежнее фото другого формата (WebP ↔ JPEG) — удалить
      void bucket.remove([other]);
      return photo;
    },

    async deleteBackgroundPhoto() {
      const user = requireUser();
      const { error } = await client().rpc("set_my_background_photo", {
        p_path: null,
        p_version: null,
      });
      if (error) {
        if (error.code === "PGRST202" || error.code === "42883")
          throw new SchemaPendingError();
        throw toDataError(error);
      }
      await client()
        .storage.from(BACKGROUND_BUCKET)
        .remove([photoPath(user.id, "webp"), photoPath(user.id, "jpg")]);
    },

    async getBackgroundPhotoUrl(path) {
      const { data, error } = await client()
        .storage.from(BACKGROUND_BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL_SEC.avatar);
      if (error || !data) throw toDataError(error ?? { statusCode: "404" });
      return data.signedUrl;
    },

    // ---------- Настройки учреждения (миграция institution_settings)
    async updateInstitution(input) {
      checkInstitution(db(), input);
      await run(
        client()
          .from("institution_settings")
          .update(institutionToDb(input))
          .eq("institution_id", requireInstitution())
          .select("updated_at")
          .single(),
        {
          PGRST116: tr("errors.supabase.izmenyat_nastroyki_uchrezhdeniya_mozhet"),
        },
      );
      // Итоги могли пересчитаться — перечитываем и ведомость
      await refresh(["institution", "grades"]);
    },

    async setInstitutionLogo(file) {
      const old = db().institution.logoPath;
      let path: string | null = null;
      if (file) {
        checkLogo(file);
        // Папка учреждения: branding/{institution_id}/logo/…
        const institution = requireInstitution();
        // Расширение — по типу, не по имени файла
        const ext =
          { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" }[
            file.type
          ] ?? "";
        path = `${institution}/logo/${crypto.randomUUID()}${ext}`;
        const { error } = await client()
          .storage.from(BRANDING_BUCKET)
          .upload(path, file, { contentType: file.type });
        if (error) throw toDataError(error);
      }
      try {
        await run(
          client()
            .from("institution_settings")
            .update({ logo_path: path })
            .eq("institution_id", requireInstitution())
            .select("updated_at")
            .single(),
          {
            PGRST116:
              tr("errors.supabase.izmenyat_nastroyki_uchrezhdeniya_mozhet"),
          },
        );
      } catch (e) {
        if (path) await client().storage.from(BRANDING_BUCKET).remove([path]);
        throw e;
      }
      if (old && !old.startsWith("data:"))
        void client().storage.from(BRANDING_BUCKET).remove([old]);
      await refresh(["institution"]);
    },

    async changePassword(current, next) {
      requireUser();
      // Сервер проверяет текущий пароль отдельным входом (сессия этого
      // браузера и её 2FA не меняются) и правила passwordError()
      const error = await changePasswordRequest(current, next);
      if (error) throw new DataError(error);
    },

    async saveGrades(subjectId, entries) {
      checkGrades(db(), subjectId, entries);
      const user = requireUser();
      if (entries.length)
        await run(
          client()
            .from("grades")
            .upsert(
              entries.map((g) => ({
                student_id: g.studentId,
                subject_id: g.subjectId,
                // Семестр — из строки: ведомость открыта на текущем или
                // (льготный срок) прошлом семестре — editableTerms()
                academic_year: g.year,
                semester: g.semester,
                rk1: g.rk1,
                rk2: g.rk2,
                exam: g.exam,
                updated_by: user.id,
              })),
              {
                onConflict:
                  "institution_id,student_id,subject_id,academic_year,semester",
              },
            ),
          { "42501": tr("errors.supabase.ocenki_stavit_prepodavatel_etoy_discipli") },
        );
      await refresh(["grades"]);
    },

    async saveAttendance(lessonId, date, entries) {
      const user = requireUser();
      if (entries.length)
        await run(
          client()
            .from("attendance")
            .upsert(
              entries.map((e) => ({
                lesson_id: lessonId,
                date,
                student_id: e.studentId,
                status: e.status,
                method: "manual",
                score: e.score ?? null,
                marked_by: user.id,
                marked_at: new Date().toISOString(),
              })),
              { onConflict: "lesson_id,date,student_id" },
            ),
        );
      await refresh(["attendance"]);
    },

    // ---------- Посещаемость по QR (RPC из миграции qr_attendance)
    async openAttendanceSession(lessonId) {
      const row = await run<{
        id: string;
        lesson_id: string;
        date: string;
        started_at: string;
        ends_at: string;
      }>(client().rpc("open_attendance_session", { p_lesson_id: lessonId }));
      // Могли закрыться закончившиеся пары — их absent уже в attendance
      await refresh(["attendance"]);
      return {
        id: row.id,
        lessonId: row.lesson_id,
        date: row.date,
        startedAt: row.started_at,
        endsAt: row.ends_at,
      };
    },

    async getAttendanceToken(sessionId) {
      const row = await run<{
        token: string;
        code: string;
        expires_at: string;
      }>(client().rpc("attendance_token", { p_session_id: sessionId }));
      return { token: row.token, code: row.code, expiresAt: row.expires_at };
    },

    async closeAttendanceSession(sessionId) {
      const row = await run<Record<string, number> & { auto_closed?: boolean }>(
        client().rpc("close_attendance_session", { p_session_id: sessionId }),
      );
      await refresh(["attendance"]);
      return {
        present: row.present ?? 0,
        late: row.late ?? 0,
        absent: row.absent ?? 0,
        excused: row.excused ?? 0,
        autoAbsent: row.auto_absent ?? 0,
        autoClosed: row.auto_closed ?? false,
      };
    },

    async markAttendanceByQr(token, claim) {
      const row = await run<QrMarkRow>(
        client().rpc("mark_attendance_qr", {
          p_token: token,
          p_claim: claim ?? null,
        }),
      );
      await refresh(["attendance"]);
      return toQrMarkResult(row);
    },

    async markAttendanceByCode(code) {
      // Неверный код приходит как { error } — так база сохраняет попытку
      const row = await run<QrMarkRow | { error: string }>(
        client().rpc("mark_attendance_code", { p_code: code }),
      );
      if ("error" in row) throw new DataError(row.error);
      await refresh(["attendance"]);
      return toQrMarkResult(row);
    },

    // ---------- Оповещения
    async sendNotification(input) {
      const user = requireUser();
      const row = await run(
        client()
          .from("notifications")
          .insert({
            title: input.title,
            message: input.message,
            type: NOTIFICATION_TYPE_TO_DB[input.type],
            ...recipientToDb(input.recipient),
            author_id: user.id,
          })
          .select(COLUMNS.notifications)
          .single(),
      );
      await refresh(["notifications", "inbox"]);
      return mapNotification(row as unknown as NotificationRow);
    },

    async getAnnouncementStats() {
      const rows = await run<
        { notification_id: string; recipients: number; read_count: number }[]
      >(client().rpc("announcement_stats"));
      return Object.fromEntries(
        rows.map((r) => [
          r.notification_id,
          { recipients: r.recipients, read: r.read_count },
        ]),
      );
    },

    async markInboxRead(ids) {
      requireUser();
      await run(client().rpc("mark_inbox_read", { p_ids: ids }));
      await refresh(["inbox"]);
    },

    async refreshInbox() {
      if (!currentUser()) return;
      const inbox = await fetchTable("inbox");
      // Ничего не изменилось — снимок и экраны не трогаем (запрос раз в минуту)
      if (JSON.stringify(inbox) === JSON.stringify(rows.inbox)) return;
      setRows({ inbox });
      emit();
    },

    async checkDeadlines() {
      // Обычно напоминания создаёт pg_cron раз в час; это — на случай, если его нет
      const created = await run<number>(client().rpc("notify_deadlines"));
      if (created > 0) await refresh(["inbox"]);
    },

    async savePushSubscription({ endpoint, p256dh, auth, userAgent }) {
      requireUser();
      await run(
        client().rpc("save_push_subscription", {
          p_endpoint: endpoint,
          p_p256dh: p256dh,
          p_auth: auth,
          p_user_agent: userAgent,
        }),
      );
    },

    async deletePushSubscription(endpoint) {
      if (!currentUser()) return;
      await run(
        client().from("push_subscriptions").delete().eq("endpoint", endpoint),
      );
    },

    // ---------- Поддержка
    async createSupportTicket(input) {
      requireUser();
      await run(
        client().rpc("create_support_ticket", {
          p_message: input.message,
          p_page: input.page,
          p_user_agent: input.userAgent,
          p_app_version: input.appVersion,
        }),
      );
    },

    async getMySupportTickets() {
      const user = requireUser();
      const rows = await run<
        {
          id: string;
          created_at: string;
          message: string;
          page: string;
          status: SupportTicket["status"];
          dev_reply: string | null;
          replied_at: string | null;
        }[]
      >(
        client()
          .from("support_tickets")
          .select(
            "id, created_at, message, page, status, dev_reply, replied_at",
          )
          .eq("profile_id", user.id)
          .order("created_at", { ascending: false })
          .limit(50),
      );
      return rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        message: r.message,
        page: r.page,
        status: r.status,
        devReply: r.dev_reply,
        repliedAt: r.replied_at,
      }));
    },

    // ---------- Материалы и задания
    async uploadMaterial(
      {
        file,
        category,
        group,
        assignmentId = null,
        moduleId = null,
        subjectId = null,
      },
      onProgress,
    ) {
      const teacherId = requireTeacher();
      const id = crypto.randomUUID();
      const path = materialPath(
        requireUser().institutionId,
        teacherId,
        id,
        file.name,
      );
      await uploadFile("material", path, file, onProgress);
      let row: MaterialRow;
      try {
        row = await run(
          client()
            .from("materials")
            .insert({
              id,
              teacher_id: teacherId,
              // Группу и дисциплину по заданию или модулю подставит триггер
              group_id: group,
              assignment_id: assignmentId,
              module_id: moduleId,
              ...(subjectId ? { subject_id: subjectId } : {}),
              category: MATERIAL_CATEGORY_TO_DB[category],
              name: file.name,
              storage_path: path,
              size_bytes: file.size,
            })
            .select(COLUMNS.materials)
            .single(),
        );
      } catch (e) {
        removeFile("material", path);
        throw e;
      }
      await refresh(["materials", "modules"]);
      return mapMaterial(row);
    },

    async deleteMaterial(id) {
      const material = db().materials.find((m) => m.id === id);
      if (!material) throw new DataError(tr("errors.api.material_ne_nayden"));
      const deleted = await run(
        client().from("materials").delete().eq("id", id).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      pendingRemovals.set(
        id,
        setTimeout(() => {
          pendingRemovals.delete(id);
          if (!sharesFile(db(), material))
            removeFile("material", material.storagePath);
        }, UNDO_MS),
      );
      await refresh(["materials"]);
      return material;
    },

    async restoreMaterial(material) {
      clearTimeout(pendingRemovals.get(material.id));
      pendingRemovals.delete(material.id);
      await run(
        client().from("materials").insert({
          id: material.id,
          teacher_id: material.teacherId,
          group_id: material.group,
          subject_id: material.subjectId,
          assignment_id: material.assignmentId,
          module_id: material.moduleId,
          category: MATERIAL_CATEGORY_TO_DB[material.category],
          name: material.name,
          storage_path: material.storagePath,
          size_bytes: material.size,
          created_at: material.createdAt,
        }),
      );
      await refresh(["materials"]);
    },

    async attachMaterial(materialId, assignmentId) {
      const material = db().materials.find((m) => m.id === materialId);
      if (!material) throw new DataError(NOT_FOUND());
      // Новая запись на тот же файл; группу и дисциплину подставит
      // триггер materials_sync_assignment
      await run(
        client().from("materials").insert({
          teacher_id: material.teacherId,
          assignment_id: assignmentId,
          category: MATERIAL_CATEGORY_TO_DB[material.category],
          name: material.name,
          storage_path: material.storagePath,
          size_bytes: material.size,
        }),
      );
      await refresh(["materials"]);
    },

    async detachMaterial(materialId) {
      const material = db().materials.find((m) => m.id === materialId);
      if (!material) throw new DataError(NOT_FOUND());
      const query = sharesFile(db(), material)
        ? client().from("materials").delete()
        : client().from("materials").update({ assignment_id: null });
      const done = await run(query.eq("id", materialId).select("id"));
      if (!done?.length) throw new DataError(NOT_FOUND());
      await refresh(["materials"]);
    },

    // ---------- Модули курса
    async createModule(input) {
      const teacherId = requireTeacher();
      checkModule(db(), teacherId, input);
      const row = await run<ModuleRow>(
        client()
          .from("modules")
          .insert({
            ...moduleRow(input),
            teacher_id: teacherId,
            group_id: input.group,
            subject_id: input.subjectId,
          })
          .select(COLUMNS.modules)
          .single(),
        { "42501": tr("errors.api.vy_ne_vedete_etu_disciplinu") },
      );
      await refresh(["modules"]);
      return mapModule(row);
    },

    async updateModule(id, input) {
      const teacherId = requireTeacher();
      const existing = db().modules.find((m) => m.id === id);
      if (!existing) throw new DataError(NOT_FOUND());
      checkModule(db(), teacherId, input, existing);
      const updated = await run(
        client()
          .from("modules")
          .update(moduleRow(input))
          .eq("id", id)
          .select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["modules"]);
    },

    async setModuleHidden(id, hidden) {
      requireTeacher();
      const updated = await run(
        client().from("modules").update({ hidden }).eq("id", id).select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["modules"]);
    },

    async moveModule(id, delta) {
      requireTeacher();
      await run(client().rpc("move_module", { p_module: id, p_delta: delta }));
      await refresh(["modules"]);
    },

    async copyModule(id, group) {
      requireTeacher();
      const copyId = await run<string>(
        client().rpc("copy_module", { p_module: id, p_group: group }),
        { "42501": tr("errors.api.vy_ne_vedete_etu_disciplinu") },
      );
      await refresh(["modules", "moduleVideos", "materials", "assignments"]);
      const copy = db().modules.find((m) => m.id === copyId);
      if (!copy) throw new DataError(NOT_FOUND());
      return copy;
    },

    async deleteModule(id) {
      requireTeacher();
      // Файлы сдач — до строк (политика Storage пускает по существующему
      // заданию), пути — из базы: могли сдать только что
      const tasks = await run<{ id: string }[]>(
        client().from("assignments").select("id").eq("module_id", id),
      );
      if (tasks.length) {
        const subs = await run<{ storage_path: string | null }[]>(
          client()
            .from("submissions")
            .select("storage_path")
            .in(
              "assignment_id",
              tasks.map((t) => t.id),
            ),
        );
        const paths = subs.flatMap((s) =>
          s.storage_path ? [s.storage_path] : [],
        );
        if (paths.length) {
          const { error } = await client()
            .storage.from(BUCKETS.submission)
            .remove(paths);
          if (error) throw toDataError(error);
        }
      }
      // Файлы модуля, на которые не ссылается ничего вне модуля, — после строк
      const inside = db().materials.filter((m) => m.moduleId === id);
      const orphaned = [
        ...new Set(
          inside
            .filter(
              (m) =>
                !db().materials.some(
                  (o) => o.moduleId !== id && o.storagePath === m.storagePath,
                ),
            )
            .map((m) => m.storagePath),
        ),
      ];
      const deleted = await run(
        client().from("modules").delete().eq("id", id).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      if (orphaned.length)
        void client().storage.from(BUCKETS.material).remove(orphaned);
      await refresh([
        "modules",
        "moduleVideos",
        "materials",
        "assignments",
        "submissions",
      ]);
    },

    async addModuleVideo(moduleId, input) {
      const teacherId = requireTeacher();
      const youtube = checkModuleVideo(input);
      const row = await run<ModuleVideoRow>(
        client()
          .from("module_videos")
          .insert({
            module_id: moduleId,
            teacher_id: teacherId,
            title: input.title.trim(),
            youtube_id: youtube,
          })
          .select(COLUMNS.moduleVideos)
          .single(),
      );
      await refresh(["moduleVideos"]);
      return mapModuleVideo(row);
    },

    async deleteModuleVideo(id) {
      requireTeacher();
      const deleted = await run(
        client().from("module_videos").delete().eq("id", id).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      await refresh(["moduleVideos"]);
    },

    async createAssignment(input) {
      const teacherId = requireTeacher();
      checkAssignment(db(), teacherId, input);
      const row = await run<AssignmentRow>(
        client()
          .from("assignments")
          .insert({ ...assignmentRow(input), teacher_id: teacherId })
          .select(COLUMNS.assignments)
          .single(),
        { "42501": tr("errors.api.vy_ne_vedete_etu_disciplinu") },
      );
      await refresh(["assignments", "modules"]);
      return mapAssignment(row);
    },

    async updateAssignment(id, input) {
      const teacherId = requireTeacher();
      const existing = db().assignments.find((a) => a.id === id);
      if (!existing) throw new DataError(NOT_FOUND());
      checkAssignment(db(), teacherId, input, existing);
      const updated = await run(
        client()
          .from("assignments")
          .update(assignmentRow(input))
          .eq("id", id)
          .select("id"),
        { "42501": tr("errors.api.vy_ne_vedete_etu_disciplinu") },
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["assignments", "materials", "modules"]);
    },

    async deleteAssignment(id) {
      requireTeacher();
      // Пути файлов сдач — из базы, а не из снимка (могли сдать только что)
      const subs = await run<{ storage_path: string }[]>(
        client()
          .from("submissions")
          .select("storage_path")
          .eq("assignment_id", id),
      );
      // Файлы сдач — до строки: политика Storage пускает преподавателя
      // по его существующему заданию. Строки сдач удалит каскад.
      if (subs.length) {
        const { error } = await client()
          .storage.from(BUCKETS.submission)
          .remove(subs.map((s) => s.storage_path));
        if (error) throw toDataError(error);
      }
      const deleted = await run(
        client().from("assignments").delete().eq("id", id).select("id"),
      );
      if (!deleted?.length) throw new DataError(NOT_FOUND());
      await refresh(["assignments", "submissions", "materials"]);
    },

    async submitSolution(assignmentId, { file, answer }, onProgress) {
      const studentId = requireStudent();
      const existing = checkSolution(db(), studentId, assignmentId, {
        file,
        answer,
      });
      // Файл: новый — в Storage; «оставить» — прежний; иначе без файла
      const path =
        file instanceof File
          ? submissionPath(
              assignmentId,
              studentId,
              crypto.randomUUID(),
              file.name,
            )
          : null;
      if (file instanceof File && path)
        await uploadFile("submission", path, file, onProgress);
      const stored =
        file instanceof File
          ? { file_name: file.name, storage_path: path, size_bytes: file.size }
          : file === "keep" && existing?.storagePath
            ? {
                file_name: existing.fileName,
                storage_path: existing.storagePath,
                size_bytes: existing.size,
              }
            : { file_name: null, storage_path: null, size_bytes: null };
      let row: SubmissionRow;
      try {
        // Пересдача перезаписывает прежнюю сдачу и сбрасывает проверку
        row = await run(
          client()
            .from("submissions")
            .upsert(
              {
                assignment_id: assignmentId,
                student_id: studentId,
                ...stored,
                answer: answer.trim() || null,
                status: "submitted",
                grade: null,
                feedback: null,
                reviewed_by: null,
                reviewed_at: null,
                submitted_at: new Date().toISOString(),
              },
              { onConflict: "assignment_id,student_id" },
            )
            .select(COLUMNS.submissions)
            .single(),
        );
      } catch (e) {
        if (path) removeFile("submission", path);
        throw e;
      }
      // Прежний файл больше не нужен, если его заменили или убрали
      if (existing?.storagePath && existing.storagePath !== stored.storage_path)
        removeFile("submission", existing.storagePath);
      await refresh(["submissions"]);
      return mapSubmission(row);
    },

    async reviewSubmission(id, review) {
      const user = requireUser();
      checkReview(db(), id, review);
      const row =
        review.decision === "accept"
          ? {
              status: "graded",
              grade: review.grade,
              feedback: review.comment || null,
            }
          : { status: "returned", grade: null, feedback: review.comment };
      const updated = await run(
        client()
          .from("submissions")
          .update({
            ...row,
            reviewed_by: user.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", id)
          .select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["submissions"]);
    },

    async getFileUrl(kind, storagePath, fileName) {
      const { data, error } = await client()
        .storage.from(BUCKETS[kind])
        .createSignedUrl(storagePath, SIGNED_URL_TTL_SEC.download, {
          download: fileName,
        });
      if (error || !data) {
        const e = toDataError(error);
        throw e.message === "Файл не найден в хранилище"
          ? new DataError(
              tr("errors.supabase.fayla_net_v_hranilische_u"),
            )
          : e;
      }
      return data.signedUrl;
    },

    // ---------- Тесты
    async publishTest(input) {
      const id = await run<string>(
        client().rpc("publish_test", {
          p_title: input.title,
          p_subject_id: input.subjectId,
          p_group_id: input.group,
          p_time_limit: input.timeLimit,
          p_questions: input.questions,
        }),
        { "42501": tr("errors.api.vy_ne_vedete_etu_disciplinu") },
      );
      // Тип — отдельной записью: publish_test его не принимает, а «Обычный»
      // (по умолчанию в базе) не пишем вовсе — так тест публикуется и до
      // миграции 20261110120200_test_kind
      if (input.kind !== "Обычный") await writeTestKind(id, input.kind);
      await refresh(["tests", "testQuestions", "testKeys"]);
      const test = db().tests.find((t) => t.id === id);
      if (!test) throw new DataError(NOT_FOUND());
      return test;
    },

    async saveTestDraft(id, input) {
      const testId = await run<string>(
        client().rpc("save_test_draft", {
          p_test_id: id,
          p_title: input.title,
          p_subject_id: input.subjectId,
          p_group_id: input.group,
          p_time_limit: input.timeLimit,
          p_questions: input.questions,
        }),
        { "42501": tr("errors.api.vy_ne_vedete_etu_disciplinu") },
      );
      const before = id
        ? (db().tests.find((t) => t.id === id)?.kind ?? "Обычный")
        : "Обычный";
      if (input.kind !== before) await writeTestKind(testId, input.kind);
      await refresh(["tests", "testQuestions", "testKeys"]);
      const test = db().tests.find((t) => t.id === testId);
      if (!test) throw new DataError(NOT_FOUND());
      return test;
    },

    async setTestKind(id, kind) {
      await writeTestKind(id, kind);
      await refresh(["tests"]);
    },

    async publishTestDraft(id) {
      await run(client().rpc("publish_test_draft", { p_test_id: id }));
      await refresh(["tests"]);
    },

    async deleteTestDraft(id) {
      await run(client().rpc("delete_test_draft", { p_test_id: id }));
      await refresh(["tests", "testQuestions", "testKeys"]);
    },

    async finishTest(id) {
      const updated = await run(
        client()
          .from("tests")
          .update({ status: "finished", finished_at: new Date().toISOString() })
          .eq("id", id)
          .select("id"),
      );
      if (!updated?.length) throw new DataError(NOT_FOUND());
      await refresh(["tests"]);
    },

    async startTest(testId) {
      const row = await run<{
        remaining_sec: number;
        order?: TestOrder | null;
      }>(client().rpc("start_test", { p_test_id: testId }));
      return { remainingSec: row.remaining_sec, order: row.order ?? null };
    },

    async getTestAttempt(testId) {
      const row = await run<{
        remaining_sec: number;
        order?: TestOrder | null;
      } | null>(client().rpc("test_attempt", { p_test_id: testId }));
      return row
        ? { remainingSec: row.remaining_sec, order: row.order ?? null }
        : null;
    },

    async submitTest(testId, answers, timedOut) {
      const row = await run<TestResultRow>(
        client().rpc("submit_test", {
          p_test_id: testId,
          p_answers: answers,
          p_timed_out: timedOut,
        }),
        { "23505": tr("errors.api.test_uzhe_sdan") },
      );
      await refresh(["testResults"]);
      return mapTestResult(row);
    },

    async getTestReview(testId) {
      const rows = await run<
        {
          question_id: string;
          question_position: number;
          question_text: string;
          question_options: string[];
          answer: number[] | null;
          correct_options: number[] | null;
        }[]
      >(client().rpc("test_review", { p_test_id: testId }));
      return (rows ?? []).map((r) => ({
        id: r.question_id,
        position: r.question_position,
        text: r.question_text,
        options: r.question_options,
        answer: r.answer,
        correct: r.correct_options,
      }));
    },

    // ---------- Деканат
    async createDeanRequest(input) {
      const studentId = requireStudent();
      const row = await run<DeanRequestRow>(
        client()
          .from("dean_requests")
          .insert({
            student_id: studentId,
            type: DOCUMENT_TYPE_TO_DB[input.type],
            purpose: input.purpose,
            language: input.language,
            format: REQUEST_FORMAT_TO_DB[input.format],
          })
          .select(COLUMNS.deanRequests)
          .single(),
      );
      await refresh(["deanRequests"]);
      return mapDeanRequest(row);
    },

    reload: load,

    async resetDemoData() {
      throw new DataError(
        tr("errors.supabase.dannye_hranyatsya_v_supabase_sbros"),
      );
    },
  };

  return {
    store: {
      getSnapshot: db,
      getServerSnapshot: () => EMPTY,
      subscribe(listener) {
        listeners.add(listener);
        start();
        return () => listeners.delete(listener);
      },
    },
    status: {
      getStatus: () => status,
      getServerStatus: () => LOADING,
      subscribe(listener) {
        listeners.add(listener);
        start();
        return () => listeners.delete(listener);
      },
      retry: () => void load(),
    },
    api: afterFullLoad(api, () => fullLoad),
  };
}

/**
 * Записи — после полной загрузки (админка догружает часть таблиц после
 * первого экрана): чтение (get*) и перечитывание — сразу. Обычно к первому
 * действию пользователя всё уже загружено, и ожидание нулевое.
 */
function afterFullLoad(api: DataApi, full: () => Promise<void>): DataApi {
  const immediate = (key: string) =>
    key.startsWith("get") || key === "reload" || key === "refreshInbox";
  return Object.fromEntries(
    Object.entries(api).map(([key, value]) => [
      key,
      typeof value === "function" && !immediate(key)
        ? (...args: unknown[]) =>
            full().then(() =>
              (value as (...a: unknown[]) => unknown).apply(api, args),
            )
        : value,
    ]),
  ) as DataApi;
}

type Page = {
  data: unknown[] | null;
  error: PgError | null;
  count: number | null;
};

/** Нужная часть конструктора запросов PostgREST (без сгенерированных типов схемы). */
interface Filter {
  in(column: string, values: readonly unknown[]): Filter;
  eq(column: string, value: unknown): Filter;
  order(column: string, options: { ascending: boolean }): Filter;
  limit(count: number): PromiseLike<Page>;
  range(from: number, to: number): PromiseLike<Page>;
}
