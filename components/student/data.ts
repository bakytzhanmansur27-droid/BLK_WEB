"use client";

import {
  academicStanding,
  activeTerm,
  attendancePercent,
  attendanceStatus,
  byNewest,
  computeGpa,
  FILE_MAX_MB,
  FILE_TYPES,
  finalResults,
  formatClock,
  formatShortDate,
  groupLessons,
  groupLine,
  REQUEST_LANGUAGES,
  shortName,
  studentMaterials,
  studentResults,
  studentVisibleModules,
  subjectName,
  compareModules,
  compareTerms,
  sameTerm,
  type Database,
  type DeanRequest as DeanRequestRecord,
  type Module,
  type ModuleVideo,
  type TestKind,
  type TestResult,
  type Term,
} from "@/lib/data";
import { useDatabase, useSessionIds } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";

export { DOCUMENT_TYPES, type DocumentType } from "@/lib/data";

/** Срок действия студенческого билета (демо). */
export const STUDENT_CARD_VALID_UNTIL = "30.06.2027";

/** Id студента, чей кабинет открыт (сессия Supabase или демо). */
export function useStudentId() {
  // Кабинет рендерится только после RoleGate — id уже есть
  return useSessionIds().studentId ?? "";
}

/**
 * Семестры «Оценок» студента: текущий и те, где у него есть ведомость
 * (прошлый — итоги сессии), новые первыми.
 */
export function studentTerms(db: Database, studentId: string): Term[] {
  const terms: Term[] = [activeTerm()];
  for (const g of db.grades)
    if (g.studentId === studentId && !terms.some((t) => sameTerm(t, g)))
      terms.push({ year: g.year, semester: g.semester });
  return terms.sort(compareTerms);
}

/**
 * Студент, чей кабинет открыт, со всем, что нужно кабинету:
 * профиль, группа, расписание, дисциплины с оценками, GPA за семестр и
 * посещаемость. term — семестр оценок, GPA и посещаемости (по умолчанию
 * текущий). Всё считается из общей базы — web- и мобильная версии видят
 * одно и то же.
 */
export function useCurrentStudent(term?: Term) {
  const db = useDatabase();
  const id = useStudentId();
  const student = db.students.find((s) => s.id === id) ?? db.students[0];
  const shownTerm = term ?? activeTerm();
  const results = studentResults(db, student.id, shownTerm);
  const finals = finalResults(results);
  const attended = results.reduce((a, r) => a + r.attended, 0);
  const total = results.reduce((a, r) => a + r.total, 0);
  const own = db.attendance.filter((r) => r.studentId === student.id);
  const latest = own.reduce<(typeof own)[number] | null>(
    (best, r) =>
      !best || r.date + r.markedAt > best.date + best.markedAt ? r : best,
    null,
  );
  const latestLesson = latest
    ? db.lessons.find((l) => l.id === latest.lessonId)
    : undefined;

  return {
    student,
    /** «SE-2402 · 1 курс · Программная инженерия» (groupLine) */
    groupLine: groupLine(db, student.group),
    lessons: groupLessons(db, student.group),
    /** Семестр results / gpa / attendance */
    term: shownTerm,
    /** Семестры, которые можно открыть в «Оценках» (studentTerms) */
    terms: studentTerms(db, student.id),
    results,
    /** GPA за семестр — только по итоговым оценкам; null — итоговых ещё нет (не 0.00) */
    gpa: finals.length ? computeGpa(finals) : null,
    /** Бейдж «Отличник» / «Хорошист» / «Есть задолженности» или null */
    standing: academicStanding(finals),
    credits: results.reduce((a, r) => a + r.credits, 0),
    attendance: {
      attended,
      total,
      percent: attendancePercent(attended, total),
      late: own.filter((r) => attendanceStatus(r) === "late").length,
      /** Последняя отметка — видно, что QR-скан записался */
      latest:
        latest && latestLesson
          ? {
              subject: subjectName(db, latestLesson.subjectId),
              date: latest.date,
              status: attendanceStatus(latest),
              method: latest.method,
            }
          : null,
    },
  };
}

export type CurrentStudent = ReturnType<typeof useCurrentStudent>;

// ─── Задания ───────────────────────────────────────────────────────────────

export type AssignmentStatus =
  "Не сдано" | "Загрузка" | "На проверке" | "Оценено";

/** Задание глазами студента: задание группы + его сдача. */
export type Assignment = {
  id: string;
  moduleId: string;
  subjectId: string;
  subject: string;
  title: string;
  deadline: string;
  /** Срок сдачи (ISO) — для деления на ближайшие и просроченные */
  deadlineAt: string;
  status: AssignmentStatus;
  /** Условие от преподавателя; "" — нет */
  description: string;
  /** Файл сдачи (или загружаемый сейчас) */
  file?: string;
  /** Текст сдачи; "" — без текста */
  answer: string;
  progress?: number;
  grade?: number;
  /** Максимальный балл задания */
  maxScore: number;
  feedback?: string;
  /** Возвращено на доработку (статус снова «Не сдано», комментарий — feedback) */
  returned: boolean;
  /** Файлы ТЗ, прикреплённые преподавателем */
  files: AttachedFile[];
};

/** Файл из Storage, который можно скачать. */
export type AttachedFile = {
  id: string;
  name: string;
  size: number;
  storagePath: string;
};

/** Типы и предел — общие с бакетом submissions (lib/data/files.ts). */
export const ACCEPTED_SOLUTIONS = Object.keys(FILE_TYPES.submission);
export const MAX_SOLUTION_MB = FILE_MAX_MB.submission;

/** Сдачи, идущие прямо сейчас: id задания → файл (или «Ответ») и прогресс. */
export type UploadState = Record<string, { file: string; progress: number }>;

/**
 * Задания группы студента. Возвращённые на доработку снова «Не сдано»
 * (можно пересдать), комментарий преподавателя сохраняется.
 * Порядок: несданные — по ближайшему сроку, остальные — новые сверху.
 */
export function studentAssignments(
  db: Database,
  studentId: string,
  uploads: UploadState,
): Assignment[] {
  const group = db.students.find((s) => s.id === studentId)?.group;
  // Задания скрытых модулей не видны (в Supabase их не отдаёт RLS)
  const visible = studentVisibleModules(db, studentId);
  const list = db.assignments
    .filter((a) => a.group === group && visible.has(a.moduleId))
    .map((a) => {
      const s = db.submissions.find(
        (x) => x.assignmentId === a.id && x.studentId === studentId,
      );
      const upload = uploads[a.id];
      const status: AssignmentStatus = upload
        ? "Загрузка"
        : !s || s.status === "На доработке"
          ? "Не сдано"
          : s.status === "Проверено"
            ? "Оценено"
            : "На проверке";
      return {
        id: a.id,
        moduleId: a.moduleId,
        subjectId: a.subjectId,
        subject: subjectName(db, a.subjectId),
        title: a.title,
        deadline: `${formatShortDate(a.deadline)}, ${formatClock(a.deadline)}`,
        deadlineAt: a.deadline,
        status,
        description: a.description,
        maxScore: a.maxScore,
        file: upload?.file ?? s?.fileName ?? undefined,
        answer: s?.answer ?? "",
        progress: upload?.progress,
        grade: s?.grade ?? undefined,
        feedback: s?.feedback || undefined,
        returned: !upload && s?.status === "На доработке",
        files: db.materials
          .filter((m) => m.assignmentId === a.id)
          .map(({ id, name, size, storagePath }) => ({
            id,
            name,
            size,
            storagePath,
          })),
      };
    });
  const open = list
    .filter((a) => a.status === "Не сдано")
    .sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
  const rest = list
    .filter((a) => a.status !== "Не сдано")
    .sort(byNewest((a) => a.deadlineAt));
  return [...open, ...rest];
}

/** Несданное задание, срок которого уже прошёл. */
export function isOverdue(a: Assignment, now: Date | null) {
  return (
    now !== null &&
    a.status === "Не сдано" &&
    Date.parse(a.deadlineAt) <= now.getTime()
  );
}

/**
 * Несданные задания: ближайшие (срок впереди, по возрастанию) и просроченные
 * (сначала самые свежие). now = null на сервере — списки пустые до гидратации.
 */
export function splitDeadlines(assignments: Assignment[], now: Date | null) {
  if (!now) return { upcoming: [], overdue: [] };
  const pending = assignments.filter((a) => a.status === "Не сдано");
  const at = (a: Assignment) => Date.parse(a.deadlineAt);
  return {
    upcoming: pending
      .filter((a) => at(a) > now.getTime())
      .sort((a, b) => at(a) - at(b)),
    overdue: pending
      .filter((a) => at(a) <= now.getTime())
      .sort((a, b) => at(b) - at(a)),
  };
}

// ─── Модули курса ──────────────────────────────────────────────────────────

/** Модуль глазами студента: файлы, видео и задания внутри. */
export type CourseModule = {
  module: Module;
  files: AttachedFile[];
  videos: ModuleVideo[];
  assignments: Assignment[];
};

/** Дисциплина студента: модули по порядку и «Общее». */
export type CourseSubject = {
  subjectId: string;
  subject: string;
  modules: CourseModule[];
  /** Материалы преподавателя для всех групп */
  common: AttachedFile[];
  /** Несданные задания */
  pending: number;
};

const attached = ({ id, name, size, storagePath }: AttachedFile) => ({
  id,
  name,
  size,
  storagePath,
});

/**
 * «Модули» / «Учёба»: дисциплины студента → нескрытые модули своей группы
 * (по преподавателю и порядку) → файлы, видео, задания; «Общее» —
 * материалы для всех групп. Только дисциплины, где что-то есть.
 */
export function studentCourse(
  db: Database,
  studentId: string,
  assignments: Assignment[],
): CourseSubject[] {
  const visible = studentVisibleModules(db, studentId);
  const materials = studentMaterials(db, studentId);
  const modules = db.modules
    .filter((m) => visible.has(m.id))
    .sort(
      (a, b) => a.teacherId.localeCompare(b.teacherId) || compareModules(a, b),
    );
  const common = materials.filter((m) => !m.moduleId && !m.assignmentId);
  const subjectIds = [
    ...new Set([
      ...modules.map((m) => m.subjectId),
      ...common.map((m) => m.subjectId ?? ""),
    ]),
  ];
  return subjectIds
    .map((subjectId) => {
      const own = modules
        .filter((m) => m.subjectId === subjectId)
        .map((module) => ({
          module,
          files: materials
            .filter((f) => f.moduleId === module.id && !f.assignmentId)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            .map(attached),
          videos: db.moduleVideos
            .filter((v) => v.moduleId === module.id)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
          assignments: assignments
            .filter((a) => a.moduleId === module.id)
            .sort(
              (a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt),
            ),
        }));
      return {
        subjectId,
        subject: subjectId ? subjectName(db, subjectId) : tr("common.course_data.obschie_materialy"),
        modules: own,
        common: common
          .filter((m) => (m.subjectId ?? "") === subjectId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map(attached),
        pending: assignments.filter(
          (a) => a.subjectId === subjectId && a.status === "Не сдано",
        ).length,
      };
    })
    .filter(
      (s) =>
        s.common.length ||
        s.modules.some(
          (m) => m.files.length || m.videos.length || m.assignments.length,
        ) ||
        s.modules.length,
    )
    .sort((a, b) => a.subject.localeCompare(b.subject, "ru"));
}

// ─── Тест ──────────────────────────────────────────────────────────────────

/** Вопрос без правильного ответа — ключи студенту не приходят. */
export type TestQuestion = { id: string; text: string; options: string[] };

export type ActiveTest = {
  id: string;
  title: string;
  kind: TestKind;
  subject: string;
  /** «Бекова А. М.» */
  teacher: string;
  minutes: number;
  questions: TestQuestion[];
  /** Преподаватель завершил тест — разбор с правильными ответами открыт. */
  finished: boolean;
};

/** Сколько дней после сдачи на главной остаётся завершённый тест (ради разбора). */
export const TEST_REVIEW_DAYS = 7;

/**
 * Тест группы студента для карточки и вкладки: сначала ещё не сданный
 * активный (самый свежий), иначе — последний сданный активный, чтобы
 * показать результат. Активных нет — последний сданный из завершённых
 * преподавателем за `TEST_REVIEW_DAYS` дней: только тогда открываются
 * правильные ответы. `now` = null (сервер, гидратация) — без завершённых.
 */
export function activeTest(
  db: Database,
  studentId: string,
  now: Date | null,
): ActiveTest | null {
  const group = db.students.find((s) => s.id === studentId)?.group;
  const ofGroup = db.tests.filter((t) => t.group === group);
  const active = ofGroup
    .filter((t) => t.status === "Активен")
    .sort(byNewest((t) => t.startedAt));
  const resultOf = (id: string) =>
    db.testResults.find((r) => r.testId === id && r.studentId === studentId);
  const since = now ? now.getTime() - TEST_REVIEW_DAYS * 86_400_000 : null;
  const reviewable = ofGroup
    .filter((t) => {
      const r = t.status === "Завершен" ? resultOf(t.id) : undefined;
      return r && since !== null && Date.parse(r.submittedAt) >= since;
    })
    .sort(byNewest((t) => resultOf(t.id)!.submittedAt));
  // Все сданы — показываем последний сданный (только что сданный не «уезжает»)
  const test =
    active.find((t) => !resultOf(t.id)) ??
    [...active]
      .filter((t) => resultOf(t.id))
      .sort(byNewest((t) => resultOf(t.id)!.submittedAt))[0] ??
    reviewable[0];
  if (!test) return null;
  const teacher = db.teachers.find((t) => t.id === test.teacherId);
  return {
    id: test.id,
    title: test.title,
    kind: test.kind,
    subject: subjectName(db, test.subjectId),
    teacher: teacher ? shortName(teacher.name) : "",
    minutes: test.timeLimit,
    questions: db.testQuestions
      .filter((q) => q.testId === test.id)
      .sort((a, b) => a.position - b.position)
      .map(({ id, text, options }) => ({ id, text, options })),
    finished: test.status === "Завершен",
  };
}

/** Название теста, которого нет в снимке: студента перевели, RLS тестов — по текущей группе. */
export const OTHER_GROUP_TEST = () => tr("common.course_data.test_prezhney_gruppy");

/** Сданный тест в списке «Пройденные тесты». */
export type PassedTest = {
  testId: string;
  /** Тест прежней группы — `OTHER_GROUP_TEST` */
  title: string;
  /** У теста прежней группы — «Обычный» */
  kind: TestKind;
  /** null — тест прежней группы, без дисциплины */
  subjectId: string | null;
  /** Название дисциплины; у прежней группы — "" */
  subject: string;
  /** «Бекова А. М.»; у теста прежней группы — "" */
  teacher: string;
  /** ISO — для сортировки */
  submittedAt: string;
  /** «12 окт.» (Алматы) */
  date: string;
  score: number;
  correct: number;
  total: number;
  timedOut: boolean;
  /** Преподаватель завершил тест — ключи открыты; null — неизвестно (прежняя группа) */
  finished: boolean | null;
};

export type PassedTestGroup = {
  /** null — тесты прежней группы, без дисциплины */
  subjectId: string | null;
  /** Название дисциплины; у прежней группы — "" */
  subject: string;
  tests: PassedTest[];
};

/**
 * Свой сданный тест: результат + тест из снимка. Тест не своей группы (в
 * Supabase его строки нет в снимке, в демо она есть) — без дисциплины и
 * названия: одинаково в обеих реализациях. Нет своего результата — null.
 */
export function passedTest(
  db: Database,
  studentId: string,
  testId: string,
): PassedTest | null {
  const r = db.testResults.find(
    (x) => x.testId === testId && x.studentId === studentId,
  );
  return r ? toPassedTest(db, studentId, r) : null;
}

function toPassedTest(
  db: Database,
  studentId: string,
  r: TestResult,
): PassedTest {
  const group = db.students.find((s) => s.id === studentId)?.group;
  const found = db.tests.find((t) => t.id === r.testId);
  const test = found && found.group === group ? found : undefined;
  const teacher = test && db.teachers.find((t) => t.id === test.teacherId);
  return {
    testId: r.testId,
    title: test?.title ?? OTHER_GROUP_TEST(),
    kind: test?.kind ?? "Обычный",
    subjectId: test?.subjectId ?? null,
    subject: test ? subjectName(db, test.subjectId) : "",
    teacher: teacher ? shortName(teacher.name) : "",
    submittedAt: r.submittedAt,
    date: formatShortDate(r.submittedAt),
    score: r.score,
    correct: r.correct,
    total: r.total,
    timedOut: r.timedOut,
    finished: test ? test.status === "Завершен" : null,
  };
}

/**
 * Все сданные тесты студента по дисциплинам, свежие сверху (и группы — по
 * последней сдаче), тесты прежней группы — одной группой в конце. Только
 * свои результаты — как RLS «student: own results». Разбор любого из них —
 * `useTestReview(testId)`.
 */
export function studentTestResults(
  db: Database,
  studentId: string,
): PassedTestGroup[] {
  const groups = new Map<string | null, PassedTestGroup>();
  const results = db.testResults
    .filter((r) => r.studentId === studentId)
    .sort(byNewest((r) => r.submittedAt));
  for (const r of results) {
    const test = toPassedTest(db, studentId, r);
    const entry = groups.get(test.subjectId);
    if (entry) entry.tests.push(test);
    else
      groups.set(test.subjectId, {
        subjectId: test.subjectId,
        subject: test.subject,
        tests: [test],
      });
  }
  const list = [...groups.values()];
  // Map хранит порядок первой (самой свежей) сдачи; прежняя группа — в конце
  return [
    ...list.filter((g) => g.subjectId !== null),
    ...list.filter((g) => g.subjectId === null),
  ];
}

/** Пометка у сданного теста, пока ключи закрыты (тест не завершён или статус неизвестен). */
export const KEYS_PENDING = () => tr("common.course_data.klyuchi_posle_zaversheniya");

export function keysPending(test: PassedTest) {
  return test.finished !== true;
}

/** Фильтр «Пройденных тестов»: "" — все, иначе id дисциплины или `OTHER_GROUP_FILTER`. */
export const ALL_SUBJECTS = "";
export const OTHER_GROUP_FILTER = "other-group";
/** Заголовок группы и пункт фильтра для тестов прежней группы. */
export const OTHER_GROUP_TESTS = () => tr("common.course_data.testy_prezhney_gruppy");

export function passedTestGroupKey(group: PassedTestGroup) {
  return group.subjectId ?? OTHER_GROUP_FILTER;
}

export function passedTestGroupLabel(group: PassedTestGroup) {
  return group.subjectId ? group.subject : OTHER_GROUP_TESTS();
}

/**
 * Группы по фильтру. Фильтр, которого больше нет в списке (тесты удалили,
 * студента перевели), — как «Все дисциплины»: `filter` — действующий.
 */
export function filterPassedTests(groups: PassedTestGroup[], filter: string) {
  const picked = groups.filter((g) => passedTestGroupKey(g) === filter);
  return picked.length
    ? { filter, groups: picked }
    : { filter: ALL_SUBJECTS, groups };
}

// ─── Деканат ───────────────────────────────────────────────────────────────

/** Заявка в таблице: язык и дата — уже в виде для показа. */
export type DeanRequest = Omit<
  DeanRequestRecord,
  "language" | "studentId" | "createdAt"
> & {
  language: string;
  date: string;
};

export function useDeanRequests(): DeanRequest[] {
  const db = useDatabase();
  const studentId = useStudentId();
  return db.deanRequests
    .filter((r) => r.studentId === studentId)
    .sort(byNewest((r) => r.createdAt))
    .map((r) => ({
      id: r.id,
      type: r.type,
      purpose: r.purpose,
      format: r.format,
      status: r.status,
      language: REQUEST_LANGUAGES[r.language],
      date: formatShortDate(r.createdAt),
    }));
}

// ─── Новые оценки (бейдж «Оценки» в мобилке) ───────────────────────────────

/** Без отметки «просмотрено» новыми считаются оценки за столько дней. */
export const NEW_GRADES_DAYS = 7;

/**
 * Когда студенту выставляли оценки: РК/экзамен (ведомость), проверенные
 * работы, баллы за занятия. Тесты не считаем — результат студент видит сам
 * при сдаче.
 */
export function gradeEvents(db: Database, studentId: string): string[] {
  return [
    ...db.grades
      .filter((g) => g.studentId === studentId && g.updatedAt)
      .map((g) => g.updatedAt!),
    ...db.submissions
      .filter(
        (s) =>
          s.studentId === studentId && s.status === "Проверено" && s.reviewedAt,
      )
      .map((s) => s.reviewedAt!),
    ...db.attendance
      .filter((r) => r.studentId === studentId && r.score !== undefined)
      .map((r) => r.markedAt),
  ];
}

/** Сколько оценок появилось после последнего просмотра «Оценок». */
export function countNewGrades(
  events: string[],
  seenAt: string | undefined,
  now: Date | null,
) {
  if (!now) return 0;
  const since = seenAt
    ? Date.parse(seenAt)
    : now.getTime() - NEW_GRADES_DAYS * 86_400_000;
  return events.filter((at) => Date.parse(at) > since).length;
}
