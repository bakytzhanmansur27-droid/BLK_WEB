import {
  materialPath,
  submissionPath,
  type FileKind,
  type OnProgress,
} from "./files";
import { byNewest } from "./calendar";
import {
  assignIds,
  validateImport,
  type ImportKind,
  type ImportReport,
  type InviteResult,
  type RawRow,
  type StudentImport,
  type TeacherImport,
} from "./import";
import {
  lessonConflictDetails,
  materialSubject,
  peopleLabel,
  type LessonConflict,
  nextStudentId,
  nextTeacherId,
} from "./selectors";
import { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "./session";
import type { DataStore } from "./store";
import { requestCode, requestNumber } from "./supabase-map";
import type {
  AttendanceRecord,
  CurriculumInput,
  CurriculumItem,
  Database,
  DeanRequest,
  DeanRequestInput,
  Group,
  GroupInput,
  Lesson,
  LessonInput,
  Material,
  MaterialCategory,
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
  TestKey,
  TestResult,
} from "./types";

export type MaterialInput = {
  file: File;
  category: MaterialCategory;
  /** null — для всех групп (при задании — группа задания) */
  group: string | null;
  /** Прикрепить как файл ТЗ к заданию */
  assignmentId?: string | null;
};

/** Ответы на тест: id вопроса → выбранные варианты (индексы с 0). */
export type TestAnswers = Record<string, number[]>;

export type AttendanceEntry = Pick<
  AttendanceRecord,
  "studentId" | "present" | "score"
>;

/**
 * Точка доступа к данным для компонентов.
 * Две реализации с одним интерфейсом: localStorage (ниже) и Supabase
 * (./supabase). Изменяющие методы возвращают Promise и бросают DataError.
 */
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
   */
  importPeople: (kind: ImportKind, rows: RawRow[]) => Promise<ImportReport>;
  /** Создать аккаунт и отправить приглашение (или повторно), привязать запись. */
  invitePeople: (kind: ImportKind, ids: string[]) => Promise<InviteResult[]>;

  /** Записать в журнал выгрузку списка (сам файл собирается в браузере) */
  logExport: (list: "students" | "teachers", ids: string[]) => Promise<void>;

  // Группы (код группы — первичный ключ, после создания не меняется)
  createGroup: (input: GroupInput) => Promise<Group>;
  updateGroup: (
    id: string,
    patch: Partial<Omit<GroupInput, "id">>,
  ) => Promise<void>;
  deleteGroup: (id: string) => Promise<Group>;
  restoreGroup: (group: Group) => Promise<void>;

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

  // Журнал
  saveAttendance: (
    lessonId: string,
    date: string,
    entries: AttendanceEntry[],
  ) => Promise<void>;

  // Оповещения
  sendNotification: (input: NotificationInput) => Promise<Notification>;
  markNotificationDelivered: (id: string) => Promise<void>;

  // Материалы и задания (файлы — в Storage)
  uploadMaterial: (
    input: MaterialInput,
    onProgress?: OnProgress,
  ) => Promise<Material>;
  deleteMaterial: (id: string) => Promise<Material>;
  restoreMaterial: (material: Material) => Promise<void>;
  /** Сдать или пересдать решение текущего студента. */
  submitSolution: (
    assignmentId: string,
    file: File,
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
  finishTest: (id: string) => Promise<void>;
  /** Балл считает сервер по ключам (в Supabase — submit_test()). */
  submitTest: (
    testId: string,
    answers: TestAnswers,
    timedOut: boolean,
  ) => Promise<TestResult>;
  /** Правильные ответы для разбора — только после сдачи теста. */
  getTestReview: (testId: string) => Promise<TestKey[]>;

  // Деканат
  createDeanRequest: (input: DeanRequestInput) => Promise<DeanRequest>;

  /** Перечитать данные (после входа). В localStorage — ничего не делает. */
  reload: () => Promise<void>;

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
    super(`Конфликт расписания: ${conflicts.map((c) => c.text).join("; ")}`);
  }
}

/** Проверка перед сохранением пары (в базе её повторяет триггер). */
export function checkLesson(
  db: Database,
  input: LessonInput,
  options: LessonSaveOptions = {},
  ignoreId?: string,
) {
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
      "У пары есть отметки посещаемости — день недели менять нельзя",
    );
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
    throw new DataError("Такой email уже используется");
}

// ─── Проверки справочников (общие для localStorage и Supabase) ─────────────

export const GROUP_ID_RE = /^[A-Z]{2,4}-\d{4}$/;

/** Группа: формат кода, уникальность, куратор и староста существуют. */
export function checkGroup(db: Database, group: GroupInput, isNew: boolean) {
  if (!GROUP_ID_RE.test(group.id))
    throw new DataError("Код группы — в формате CS-2401");
  if (isNew && db.groups.some((g) => g.id === group.id))
    throw new DataError(`Группа ${group.id} уже существует`);
  if (group.curatorId && !db.teachers.some((t) => t.id === group.curatorId))
    throw new DataError("Куратор не найден среди преподавателей");
  if (
    group.headmanId &&
    !db.students.some((s) => s.id === group.headmanId && s.group === group.id)
  )
    throw new DataError(`Староста должен быть студентом группы ${group.id}`);
}

/** Удалять можно только пустую группу: иначе каскадом уйдут пары и оценки. */
export function checkGroupDelete(db: Database, id: string) {
  const students = db.students.filter((s) => s.group === id).length;
  if (students)
    throw new DataError(
      `В группе ${students} студентов — сначала переведите их в другую группу`,
    );
  const lessons = db.lessons.filter((l) => l.group === id).length;
  if (lessons)
    throw new DataError(
      `У группы ${lessons} пар в расписании — сначала удалите их`,
    );
}

export function checkRoom(db: Database, room: RoomInput, exceptId?: string) {
  const name = room.name.trim().toLowerCase();
  if (db.rooms.some((r) => r.id !== exceptId && r.name.toLowerCase() === name))
    throw new DataError(`Аудитория ${room.name} уже есть`);
}

export function checkRoomDelete(db: Database, id: string) {
  const lessons = db.lessons.filter((l) => l.roomId === id).length;
  if (lessons)
    throw new DataError(
      `В аудитории ${lessons} пар по расписанию — сначала перенесите их`,
    );
}

/** id новой аудитории — её номер (как у существующих), без повторов. */
export function nextRoomId(db: Database, name: string) {
  const base = name.trim();
  let id = base;
  for (let n = 2; db.rooms.some((r) => r.id === id); n++) id = `${base}-${n}`;
  return id;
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
      `Дисциплина уже есть в плане ${item.group} на ${item.semester} семестр`,
    );
}

/** Преподавателя с парами в расписании нельзя убрать в архив (как удалить). */
export function checkTeacherArchive(db: Database, ids: string[]) {
  for (const id of ids) {
    const lessons = db.lessons.filter((l) => l.teacherId === id).length;
    if (lessons) {
      const name = db.teachers.find((t) => t.id === id)?.name ?? id;
      throw new DataError(
        `У преподавателя ${name} ${lessons} пар в расписании — сначала переназначьте их`,
      );
    }
  }
}

export function createDataApi(store: DataStore): DataApi {
  const db = store.getSnapshot;
  const update = store.update;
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
      if (patch.group && !group) throw new DataError("Группа не найдена");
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
            ? `Переведено в ${patch.group}: ${who}`
            : `Статус «${patch.status}»: ${who}`,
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
          `В архив: ${peopleLabel("students", ids.length)}`,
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
          `Из архива: ${peopleLabel("students", ids.length)}`,
        ),
      );
    },

    async createTeacher(input) {
      assertUniqueEmail(db().teachers, input.email);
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
      update((d) => ({
        ...d,
        teachers: d.teachers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }));
    },
    async deleteTeacher(id) {
      const teacher = db().teachers.find((t) => t.id === id);
      if (!teacher) throw new DataError("Преподаватель не найден");
      const lessons = db().lessons.filter((l) => l.teacherId === id).length;
      if (lessons > 0)
        throw new DataError(
          `У преподавателя ${lessons} занятий в расписании — сначала переназначьте их`,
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
      checkGroup(db(), input, true);
      const group: Group = { ...input };
      update((d) => ({ ...d, groups: [...d.groups, group] }));
      return group;
    },
    async updateGroup(id, patch) {
      const current = db().groups.find((g) => g.id === id);
      if (!current) throw new DataError("Группа не найдена");
      const next = { ...current, ...patch, id };
      checkGroup(db(), next, false);
      update((d) => ({
        ...d,
        groups: d.groups.map((g) => (g.id === id ? next : g)),
        // Курс студента — курс его группы (в базе он берётся из groups)
        students: d.students.map((s) =>
          s.group === id ? { ...s, course: next.course } : s,
        ),
      }));
    },
    async deleteGroup(id) {
      const group = db().groups.find((g) => g.id === id);
      if (!group) throw new DataError("Группа не найдена");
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
              groups: [...d.groups, group],
              curriculum: [...d.curriculum, ...curriculum],
            },
      );
    },

    async createRoom(input) {
      checkRoom(db(), input);
      const room: Room = { ...input, id: nextRoomId(db(), input.name) };
      update((d) => ({ ...d, rooms: [...d.rooms, room] }));
      return room;
    },
    async updateRoom(id, patch) {
      const current = db().rooms.find((r) => r.id === id);
      if (!current) throw new DataError("Аудитория не найдена");
      checkRoom(db(), { ...current, ...patch }, id);
      update((d) => ({
        ...d,
        rooms: d.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
    },
    async deleteRoom(id) {
      const room = db().rooms.find((r) => r.id === id);
      if (!room) throw new DataError("Аудитория не найдена");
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
      if (!current) throw new DataError("Запись учебного плана не найдена");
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
      if (!item) throw new DataError("Запись учебного плана не найдена");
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

    async updateTeachers(ids, patch) {
      const set = new Set(ids);
      update((d) =>
        logActivity(
          {
            ...d,
            teachers: d.teachers.map((t) =>
              set.has(t.id) ? { ...t, ...patch } : t,
            ),
          },
          patch.department
            ? `Кафедра «${patch.department}»: ${peopleLabel("teachers", ids.length)}`
            : `Статус «${patch.status}»: ${peopleLabel("teachers", ids.length)}`,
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
          `В архив: ${peopleLabel("teachers", ids.length)}`,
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
          `Из архива: ${peopleLabel("teachers", ids.length)}`,
        ),
      );
    },
    async importPeople(kind, rows) {
      const checked = validateImport(db(), kind, rows);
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
      update((d) => {
        const next: Database =
          kind === "students"
            ? {
                ...d,
                students: [
                  ...added.map(({ id, input }) => {
                    const s = input as StudentImport;
                    return {
                      id,
                      name: s.name,
                      email: s.email,
                      iin: s.iin,
                      group: s.group,
                      course:
                        d.groups.find((g) => g.id === s.group)?.course ?? 1,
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
        const skippedCount = checked.length - added.length;
        return logActivity(
          next,
          `Импорт из Excel: добавлено ${peopleLabel(kind, added.length)}${
            skippedCount ? `, пропущено ${skippedCount}` : ""
          }`,
        );
      });
      return {
        kind,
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
        logActivity(d, `Выгрузка в Excel: ${peopleLabel(list, ids.length)}`),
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
      if (!lesson) throw new DataError("Занятие не найдено");
      checkLessonDayChange(db(), lesson, input);
      checkLesson(db(), input, options, id);
      update((d) => ({
        ...d,
        lessons: d.lessons.map((l) => (l.id === id ? { ...input, id } : l)),
      }));
    },
    async deleteLesson(id) {
      const lesson = db().lessons.find((l) => l.id === id);
      if (!lesson) throw new DataError("Занятие не найдено");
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

    async saveAttendance(lessonId, date, entries) {
      const markedAt = new Date().toISOString();
      update((d) => ({
        ...d,
        attendance: [
          ...d.attendance.filter(
            (r) => !(r.lessonId === lessonId && r.date === date),
          ),
          ...entries.map((e) => ({ ...e, lessonId, date, markedAt })),
        ],
      }));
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
    async markNotificationDelivered(id) {
      update((d) => ({
        ...d,
        notifications: d.notifications.map((n) =>
          n.id === id ? { ...n, status: "Доставлено" } : n,
        ),
      }));
    },

    async uploadMaterial(
      { file, category, group, assignmentId = null },
      onProgress,
    ) {
      // Как триггер в базе: группа и дисциплина — из задания
      const assignment = db().assignments.find((a) => a.id === assignmentId);
      if (assignmentId && assignment?.teacherId !== CURRENT_TEACHER_ID)
        throw new DataError(
          "Материал можно прикрепить только к своему заданию",
        );
      await simulateUpload(onProgress);
      const id = crypto.randomUUID();
      const storagePath = materialPath(CURRENT_TEACHER_ID, id, file.name);
      localFiles.set(storagePath, URL.createObjectURL(file));
      const material: Material = {
        id,
        teacherId: CURRENT_TEACHER_ID,
        group: assignment?.group ?? group,
        subjectId:
          assignment?.subjectId ??
          materialSubject(db(), CURRENT_TEACHER_ID, group),
        assignmentId: assignment?.id ?? null,
        category,
        name: file.name,
        storagePath,
        size: file.size,
        createdAt: now(),
      };
      update((d) => ({ ...d, materials: [material, ...d.materials] }));
      return material;
    },
    async deleteMaterial(id) {
      const material = db().materials.find((m) => m.id === id);
      if (!material) throw new DataError("Материал не найден");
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
    async submitSolution(assignmentId, file, onProgress) {
      await simulateUpload(onProgress);
      const existing = db().submissions.find(
        (s) =>
          s.assignmentId === assignmentId && s.studentId === CURRENT_STUDENT_ID,
      );
      if (existing?.status === "Проверено")
        throw new DataError("Работа уже оценена — пересдача закрыта");
      const id = existing?.id ?? crypto.randomUUID();
      const storagePath = submissionPath(
        assignmentId,
        CURRENT_STUDENT_ID,
        crypto.randomUUID(),
        file.name,
      );
      localFiles.set(storagePath, URL.createObjectURL(file));
      const submission: Submission = {
        id,
        assignmentId,
        studentId: CURRENT_STUDENT_ID,
        fileName: file.name,
        storagePath,
        size: file.size,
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
                }
              : {
                  ...s,
                  status: "На доработке",
                  grade: null,
                  feedback: review.comment,
                },
        ),
      }));
    },
    async getFileUrl(_kind, storagePath) {
      const url = localFiles.get(storagePath);
      if (!url)
        throw new DataError(
          "В демо-режиме открываются только файлы, загруженные в этой вкладке",
        );
      return url;
    },

    async publishTest(input) {
      const id = crypto.randomUUID();
      const test: Test = {
        id,
        title: input.title,
        subjectId: input.subjectId,
        group: input.group,
        teacherId: CURRENT_TEACHER_ID,
        timeLimit: input.timeLimit,
        status: "Активен",
        startedAt: now(),
      };
      const questions = input.questions.map((q, i) => ({
        id: crypto.randomUUID(),
        testId: id,
        position: i + 1,
        text: q.text,
        options: q.options,
      }));
      update((d) => ({
        ...d,
        tests: [test, ...d.tests],
        testQuestions: [...d.testQuestions, ...questions],
        testKeys: [
          ...d.testKeys,
          ...questions.map((q, i) => ({
            questionId: q.id,
            correct: [...input.questions[i].correct].sort(),
          })),
        ],
      }));
      return test;
    },
    async finishTest(id) {
      update((d) => ({
        ...d,
        tests: d.tests.map((t) =>
          t.id === id ? { ...t, status: "Завершен" } : t,
        ),
      }));
    },
    async submitTest(testId, answers, timedOut) {
      const test = db().tests.find((t) => t.id === testId);
      if (!test || test.status !== "Активен")
        throw new DataError("Тест не активен");
      if (
        db().testResults.some(
          (r) => r.testId === testId && r.studentId === CURRENT_STUDENT_ID,
        )
      )
        throw new DataError("Тест уже сдан");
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
      if (
        !db().testResults.some(
          (r) => r.testId === testId && r.studentId === CURRENT_STUDENT_ID,
        )
      )
        throw new DataError("Разбор доступен после сдачи теста");
      const ids = new Set(
        db()
          .testQuestions.filter((q) => q.testId === testId)
          .map((q) => q.id),
      );
      return db().testKeys.filter((k) => ids.has(k.questionId));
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
