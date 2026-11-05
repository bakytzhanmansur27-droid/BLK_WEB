import {
  activeTerm,
  addDays,
  almatyDate,
  formatRoom,
  inTerm,
  isoDate,
  pairsLabel,
  parseIsoDate,
  sameTerm,
  semesterStart,
  slots,
  termRange,
  toMinutes,
  weekdayIndex,
  type Term,
} from "./calendar";
import { ATTENDANCE_STATUS_LABEL, attendanceStatus } from "./attendance";
import {
  attendancePercent,
  computeGpa,
  currentAverage,
  gradePeriodWeeks,
  gradeFinal,
  type GradePart,
} from "./grading";
import type {
  AttendanceRecord,
  CurriculumInput,
  Database,
  Group,
  Lesson,
  LessonInput,
  Specialty,
  Student,
  Teacher,
} from "./types";
import { assignIds } from "./codes";
import { compareGroupCodes } from "./groups";
import { studentVisibleModules } from "./modules";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

// ─── Справочники ───────────────────────────────────────────────────────────

export function subjectName(db: Database, id: string) {
  return db.subjects.find((s) => s.id === id)?.name ?? "—";
}

export function roomName(db: Database, id: string) {
  return db.rooms.find((r) => r.id === id)?.name ?? id;
}

/** «Сарсенбаев Бауржан Каиратович» → «Сарсенбаев Б. К.» */
export function shortName(name: string) {
  const [last, ...rest] = name.trim().split(/\s+/);
  return [last, ...rest.map((p) => `${p[0]}.`)].join(" ");
}

/** Фамилия отдельно, имя-отчество отдельно — для обращений. */
export function splitName(name: string) {
  const [lastName, ...rest] = name.trim().split(/\s+/);
  return { lastName, firstName: rest.join(" ") };
}

export function studentName(db: Database, id: string) {
  return db.students.find((s) => s.id === id)?.name ?? tr("errors.selectors.neizvestnyy_student");
}

// ─── Студенты / преподаватели ──────────────────────────────────────────────

/** Не отчисленные и не в архиве: активные и в академическом отпуске. */
export function enrolledStudents(db: Database) {
  return db.students.filter((s) => s.status !== "Отчислен" && !s.archivedAt);
}

/** Студенты, которые ходят на занятия группы. */
export function groupRoster(db: Database, groupId: string): Student[] {
  return db.students.filter(
    (s) => s.group === groupId && s.status === "Активен" && !s.archivedAt,
  );
}

/** Преподаватели, которые сейчас работают (не «Неактивен», не в архиве). */
export function workingTeachers(db: Database) {
  return db.teachers.filter((t) => t.status !== "Неактивен" && !t.archivedAt);
}

export function teacherWeeklyLoad(db: Database, teacherId: string) {
  return db.lessons.filter((l) => l.teacherId === teacherId).length;
}

/** Код нового студента: ST-{год}{номер 4+ цифры} (assignIds). */
export function nextStudentId(db: Database, now = new Date()) {
  return assignIds(
    "students",
    db.students.map((s) => s.id),
    1,
    now,
  )[0];
}

/** Код нового преподавателя: T-{номер}, без предела 999 (assignIds). */
export function nextTeacherId(teachers: Teacher[]) {
  return assignIds(
    "teachers",
    teachers.map((t) => t.id),
    1,
  )[0];
}

// ─── Занятия ───────────────────────────────────────────────────────────────

/** Занятие с подставленными названиями — то, что показывает UI. */
export type LessonView = Lesson & {
  subject: string;
  /** Короткое ФИО преподавателя: «Сарсенбаев Б. К.» */
  teacher: string;
  /** Короткое название аудитории: «402», «Спортзал» */
  room: string;
};

export function lessonView(db: Database, lesson: Lesson): LessonView {
  const teacher = db.teachers.find((t) => t.id === lesson.teacherId);
  return {
    ...lesson,
    subject: subjectName(db, lesson.subjectId),
    teacher: teacher ? shortName(teacher.name) : "—",
    room: roomName(db, lesson.roomId),
  };
}

function byTime(a: Lesson, b: Lesson) {
  return a.day - b.day || a.slot - b.slot;
}

export function groupLessons(db: Database, groupId: string): LessonView[] {
  return db.lessons
    .filter((l) => l.group === groupId)
    .sort(byTime)
    .map((l) => lessonView(db, l));
}

export function teacherLessons(db: Database, teacherId: string): LessonView[] {
  return db.lessons
    .filter((l) => l.teacherId === teacherId)
    .sort(byTime)
    .map((l) => lessonView(db, l));
}

// ─── Конфликты расписания ──────────────────────────────────────────────────

export type ConflictKind = "teacher" | "room" | "group" | "capacity";

export type LessonConflict = {
  kind: ConflictKind;
  /** «Ахметова Г. Р. в это время ведёт Базы данных у CS-2402, ауд. 305» */
  text: string;
  /** Пара, с которой конфликт (нет у вместимости) */
  lessonId?: string;
};

/**
 * Конфликты пары в том же дне и слоте — те же правила и слова, что
 * public.lesson_conflicts() в базе (миграция schedule_conflicts):
 * преподаватель у другой группы, аудитория у другой группы, вторая пара
 * у группы, аудитория меньше числа активных студентов группы.
 */
export function lessonConflictDetails(
  db: Database,
  input: LessonInput,
  ignoreId?: string,
): LessonConflict[] {
  const out: LessonConflict[] = [];
  const sameTime = db.lessons.filter(
    (l) => l.id !== ignoreId && l.day === input.day && l.slot === input.slot,
  );
  for (const l of sameTime) {
    const v = lessonView(db, l);
    const room = formatRoom(v.room);
    if (l.teacherId === input.teacherId && l.group !== input.group)
      out.push({
        kind: "teacher",
        lessonId: l.id,
        text: tr("errors.selectors.v_eto_vremya_vedet_u", { teacher: v.teacher, subject: v.subject, group: l.group, room }),
      });
    if (l.roomId === input.roomId && l.group !== input.group)
      out.push({
        kind: "room",
        lessonId: l.id,
        text: tr("errors.selectors.auditoriya_zanyata_u", { room: v.room, subject: v.subject, group: l.group, teacher: v.teacher }),
      });
    if (l.group === input.group)
      out.push({
        kind: "group",
        lessonId: l.id,
        text: tr("errors.selectors.u_v_eto_vremya_uzhe", { group: l.group, subject: v.subject, room }),
      });
  }
  const room = db.rooms.find((r) => r.id === input.roomId);
  const students = groupRoster(db, input.group).length;
  if (room && room.capacity < students)
    out.push({
      kind: "capacity",
      text: tr("errors.selectors.auditoriya_mala_dlya_mest_studentov", { name: room.name, group: input.group, capacity: room.capacity, students }),
    });
  return out;
}

/**
 * Конфликты во всём расписании: по паре — её конфликты, count — сколько
 * всего (столкновение двух пар считается один раз).
 */
export function scheduleConflicts(db: Database) {
  const byLesson = new Map<string, LessonConflict[]>();
  const seen = new Set<string>();
  for (const lesson of db.lessons) {
    const list = lessonConflictDetails(db, lesson, lesson.id);
    if (!list.length) continue;
    byLesson.set(lesson.id, list);
    for (const c of list)
      seen.add(
        c.lessonId
          ? `${c.kind}:${[lesson.id, c.lessonId].sort().join("|")}`
          : `${c.kind}:${lesson.id}`,
      );
  }
  return { byLesson, count: seen.size };
}

/**
 * Свободные в этот день и пару аудитории, где хватает мест группе —
 * от самой тесной подходящей к самой просторной.
 */
export function freeRooms(
  db: Database,
  day: number,
  slot: number,
  group: string,
  ignoreId?: string,
) {
  const busy = new Set(
    db.lessons
      .filter((l) => l.id !== ignoreId && l.day === day && l.slot === slot)
      .map((l) => l.roomId),
  );
  const students = groupRoster(db, group).length;
  return db.rooms
    .filter((r) => !busy.has(r.id) && r.capacity >= students)
    .sort((a, b) => a.capacity - b.capacity || a.name.localeCompare(b.name));
}

export type LessonStatus = "done" | "live" | "upcoming";

export function lessonStatus(
  lesson: Pick<Lesson, "slot">,
  nowMin: number,
): LessonStatus {
  const { start, end } = slots()[lesson.slot];
  if (nowMin >= toMinutes(end)) return "done";
  if (nowMin >= toMinutes(start)) return "live";
  return "upcoming";
}

/**
 * Ближайший учебный день по списку занятий: сегодня, затем вперёд
 * (direction = 1) или назад (direction = -1). daysAhead < 0 — день в прошлом.
 */
export function nearestDay<T extends Lesson>(
  lessons: T[],
  now: Date,
  { includeToday = true, direction = 1 as 1 | -1 } = {},
): { daysAhead: number; date: Date; lessons: T[] } | null {
  for (let step = includeToday ? 0 : 1; step < 8; step++) {
    const offset = step * direction;
    const date = addDays(now, offset);
    const day = weekdayIndex(date);
    if (day === -1) continue;
    const list = lessons.filter((l) => l.day === day).sort(byTime);
    if (list.length) return { daysAhead: offset, date, lessons: list };
  }
  return null;
}

export type NextLesson<T extends Lesson = LessonView> = {
  lesson: T;
  live: boolean;
  daysAhead: number;
};

/** Текущая пара, иначе ближайшая следующая (в пределах недели). */
export function findNextLesson<T extends Lesson>(
  lessons: T[],
  now: Date,
): NextLesson<T> | null {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  for (let offset = 0; offset < 8; offset++) {
    const day = weekdayIndex(addDays(now, offset));
    if (day === -1) continue;
    const list = lessons.filter((l) => l.day === day).sort(byTime);
    for (const l of list) {
      if (offset === 0) {
        const status = lessonStatus(l, nowMin);
        if (status === "done") continue;
        return { lesson: l, live: status === "live", daysAhead: 0 };
      }
      return { lesson: l, live: false, daysAhead: offset };
    }
  }
  return null;
}

/** «Ближайшие дни» для предупреждения админу — столько учебных дней (Пн–Сб). */
export const SCHEDULE_LOOKAHEAD_DAYS = 3;

export type ScheduleGap = {
  group: string;
  /** Активных студентов в группе */
  students: number;
  /** Ближайшая пара позже окна; null — в расписании группы пар нет */
  next: NextLesson<Lesson> | null;
};

/**
 * Группы с активными студентами, у которых нет ни одной пары в ближайшие
 * `days` учебных дня (сегодня — только ещё не закончившиеся пары).
 */
export function groupsWithoutUpcomingLessons(
  db: Database,
  now: Date,
  days = SCHEDULE_LOOKAHEAD_DAYS,
): ScheduleGap[] {
  const active = enrolledStudents(db).filter((s) => s.status === "Активен");
  return db.groups
    .flatMap((g) => {
      const students = active.filter((s) => s.group === g.id).length;
      if (students === 0) return [];
      const next = findNextLesson(
        db.lessons.filter((l) => l.group === g.id),
        now,
      );
      if (next) {
        let studyDays = 0;
        for (let offset = 0; offset < next.daysAhead; offset++)
          if (weekdayIndex(addDays(now, offset)) !== -1) studyDays++;
        if (studyDays < days) return [];
      }
      return [{ group: g.id, students, next }];
    })
    .sort((a, b) => compareGroupCodes(a.group, b.group));
}

// ─── Посещаемость ──────────────────────────────────────────────────────────

export function attendanceFor(db: Database, lessonId: string, date: string) {
  return db.attendance.filter(
    (r) => r.lessonId === lessonId && r.date === date,
  );
}

function summarize(records: AttendanceRecord[]) {
  const attended = records.filter((r) => r.present).length;
  return {
    attended,
    total: records.length,
    percent: attendancePercent(attended, records.length),
  };
}

/** Посещаемость группы; можно ограничить занятиями одного преподавателя. */
export function groupAttendance(
  db: Database,
  groupId: string,
  teacherId?: string,
) {
  const lessonIds = new Set(
    db.lessons
      .filter(
        (l) => l.group === groupId && (!teacherId || l.teacherId === teacherId),
      )
      .map((l) => l.id),
  );
  const rosterIds = new Set(groupRoster(db, groupId).map((s) => s.id));
  return summarize(
    db.attendance.filter(
      (r) => lessonIds.has(r.lessonId) && rosterIds.has(r.studentId),
    ),
  );
}

export function studentAttendance(
  db: Database,
  studentId: string,
  lessonIds?: Set<string>,
  /** Только отметки с датой внутри семестра */
  term?: Term,
) {
  return summarize(
    db.attendance.filter(
      (r) =>
        r.studentId === studentId &&
        (!lessonIds || lessonIds.has(r.lessonId)) &&
        (!term || inTerm(r.date, term)),
    ),
  );
}

// ─── Материалы ─────────────────────────────────────────────────────────────

/**
 * Дисциплина материала без задания — основная у преподавателя для группы
 * (по числу пар), как триггер materials_sync_assignment в базе.
 */
export function materialSubject(
  db: Database,
  teacherId: string,
  group: string | null,
): string | null {
  const counts = new Map<string, number>();
  for (const l of db.lessons)
    if (l.teacherId === teacherId && (group === null || l.group === group))
      counts.set(l.subjectId, (counts.get(l.subjectId) ?? 0) + 1);
  return (
    [...counts].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0] ?? null
  );
}

/**
 * Материалы, которые видит студент: для его группы и общие («все группы»)
 * от преподавателей, у которых есть пары с его группой — как RLS в базе.
 */
export function studentMaterials(db: Database, studentId: string) {
  const group = db.students.find((s) => s.id === studentId)?.group;
  // Файлы скрытых модулей (и ТЗ их заданий) студенту не видны
  const visible = studentVisibleModules(db, studentId);
  return db.materials.filter(
    (m) =>
      (m.moduleId === null || visible.has(m.moduleId)) &&
      (m.group === group ||
        (m.group === null &&
          db.lessons.some(
            (l) => l.teacherId === m.teacherId && l.group === group,
          ))),
  );
}

// ─── Успеваемость ──────────────────────────────────────────────────────────

/** Текущая оценка: балл за занятие, задание или тест (0–100). */
export type ScoreItem = {
  /** Стабильный ключ: занятие+дата, id сдачи или результата теста */
  id: string;
  kind: "lesson" | "assignment" | "test";
  title: string;
  score: number;
  /** YYYY-MM-DD по Алматы */
  date: string;
  /** Подробности: «8 из 10 верно», «Опоздал», «45 из 50» */
  detail?: string;
  /** Комментарий преподавателя (к заданию) */
  comment?: string;
  /** Тест (kind = test): id теста — разбор открывается по нему */
  testId?: string;
};

export const SCORE_KIND_LABEL: Record<ScoreItem["kind"], string> = lazyMap(() => ({
  lesson: tr("errors.selectors.zanyatie"),
  assignment: tr("errors.selectors.zadanie"),
  test: tr("errors.selectors.test"),
}));

/**
 * Текущие баллы студента по дисциплине: за занятия (журнал пар,
 * attendance.score), проверенные задания (submissions.grade) и тесты
 * (test_results.score). Новые сверху. term — только баллы с датой внутри
 * семестра (inTerm), без него — все.
 */
export function studentScoreItems(
  db: Database,
  studentId: string,
  subjectId: string,
  term?: Term,
): ScoreItem[] {
  const group = db.students.find((s) => s.id === studentId)?.group;
  const lessons = new Map(
    db.lessons
      .filter((l) => l.group === group && l.subjectId === subjectId)
      .map((l) => [l.id, l]),
  );
  const items: ScoreItem[] = [];
  for (const r of db.attendance) {
    const lesson = lessons.get(r.lessonId);
    if (r.studentId !== studentId || !lesson || r.score === undefined) continue;
    items.push({
      id: `${r.lessonId}:${r.date}`,
      kind: "lesson",
      title: lesson.type,
      score: r.score,
      date: r.date,
      detail: ATTENDANCE_STATUS_LABEL[attendanceStatus(r)],
    });
  }
  for (const a of db.assignments) {
    if (a.group !== group || a.subjectId !== subjectId) continue;
    const sub = db.submissions.find(
      (s) =>
        s.assignmentId === a.id &&
        s.studentId === studentId &&
        s.grade !== null,
    );
    if (sub)
      items.push({
        id: sub.id,
        kind: "assignment",
        title:
          a.maxScore === 100
            ? a.title
            : tr("errors.selectors.iz", { title: a.title, grade: sub.grade, maxScore: a.maxScore }),
        score: Math.round((sub.grade! * 100) / a.maxScore),
        date: almatyDate(sub.submittedAt),
        detail: tr("errors.selectors.iz_2", { grade: sub.grade, maxScore: a.maxScore }),
        comment: sub.feedback || undefined,
      });
  }
  for (const t of db.tests) {
    if (t.group !== group || t.subjectId !== subjectId) continue;
    const res = db.testResults.find(
      (r) => r.testId === t.id && r.studentId === studentId,
    );
    if (res)
      items.push({
        id: res.id,
        kind: "test",
        testId: t.id,
        title: t.title,
        score: res.score,
        date: almatyDate(res.submittedAt),
        detail: tr("errors.selectors.iz_verno", { correct: res.correct, total: res.total, value: valueLabel(res.timedOut ? tr("errors.selectors.vremya_vyshlo") : "") }),
      });
  }
  return items
    .filter((i) => !term || inTerm(i.date, term))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Даты периода части ведомости (gradePeriodWeeks()) — YYYY-MM-DD; недели —
 * от начала семестра term (по умолчанию текущего).
 */
export function gradePeriod(part: GradePart, term?: Term) {
  const [fromWeek, toWeek] = gradePeriodWeeks()[part];
  const start = parseIsoDate(
    (term && termRange(term)?.from) || semesterStart(),
  );
  return {
    from: isoDate(addDays(start, (fromWeek - 1) * 7)),
    to: isoDate(addDays(start, toWeek * 7 - 1)),
  };
}

/** Средний балл (округлённый) — по всем баллам или за период; null — баллов нет. */
export function averageScore(
  items: ScoreItem[],
  period?: { from: string; to: string },
): number | null {
  const list = period
    ? items.filter((i) => i.date >= period.from && i.date <= period.to)
    : items;
  return currentAverage(list);
}

export type SubjectResult = {
  subjectId: string;
  /** Семестр ведомости, за который результат */
  term: Term;
  subject: string;
  teacher: string;
  credits: number;
  /** null — не выставлено */
  rk1: number | null;
  rk2: number | null;
  exam: number | null;
  /** Итог — только когда выставлены РК1, РК2 и экзамен */
  final: number | null;
  /** Текущие баллы за занятия, задания и тесты */
  items: ScoreItem[];
  /** Текущий средний балл по ним; null — баллов нет */
  current: number | null;
  attended: number;
  total: number;
};

/**
 * Дисциплины студента за семестр term (по умолчанию текущий — activeTerm()):
 * ведомость этого семестра, текущие баллы и посещаемость с датами внутри
 * него, кредиты, преподаватель. Дисциплины текущего семестра — из
 * расписания группы и ведомости, прошлого — только из ведомости (расписание
 * уже новое).
 */
export function studentResults(
  db: Database,
  studentId: string,
  term: Term = activeTerm(),
): SubjectResult[] {
  const student = db.students.find((s) => s.id === studentId);
  if (!student) return [];
  const lessons = db.lessons.filter((l) => l.group === student.group);
  const grades = db.grades.filter(
    (g) => g.studentId === studentId && sameTerm(g, term),
  );
  const subjectIds = [
    ...new Set([
      ...(sameTerm(term, activeTerm()) ? lessons.map((l) => l.subjectId) : []),
      ...grades.map((g) => g.subjectId),
    ]),
  ];

  return subjectIds.flatMap((subjectId) => {
    const grade = grades.find((g) => g.subjectId === subjectId);
    const subject = db.subjects.find((s) => s.id === subjectId);
    if (!subject) return [];
    const subjectLessons = lessons.filter((l) => l.subjectId === subjectId);
    const teacherId =
      subjectLessons[0]?.teacherId ??
      db.curriculum.find(
        (c) => c.group === student.group && c.subjectId === subjectId,
      )?.teacherId;
    const teacher = db.teachers.find((t) => t.id === teacherId);
    const { attended, total } = studentAttendance(
      db,
      studentId,
      new Set(subjectLessons.map((l) => l.id)),
      term,
    );
    const items = studentScoreItems(db, studentId, subjectId, term);
    return [
      {
        subjectId,
        term,
        subject: subject.name,
        teacher: teacher ? shortName(teacher.name) : "—",
        credits: subject.credits,
        rk1: grade?.rk1 ?? null,
        rk2: grade?.rk2 ?? null,
        exam: grade?.exam ?? null,
        final: grade ? gradeFinal(grade) : null,
        items,
        current: averageScore(items),
        attended,
        total,
      },
    ];
  });
}

/** Дисциплины с итоговой оценкой — только они входят в GPA и бейдж. */
export function finalResults(results: SubjectResult[]) {
  return results.flatMap((r) =>
    r.final === null ? [] : [{ ...r, final: r.final, exam: r.exam ?? 0 }],
  );
}

/** GPA за семестр (по умолчанию текущий) по итоговым оценкам; null — итоговых ещё нет. */
export function studentGpa(db: Database, studentId: string, term?: Term) {
  const finals = finalResults(studentResults(db, studentId, term));
  return finals.length ? computeGpa(finals) : null;
}

// ─── Группы и учебный план ─────────────────────────────────────────────────

/** Группа для админки: куратор, староста, численность и посещаемость. */
/** Специальность группы; null — не указана. */
export function groupSpecialty(
  db: Pick<Database, "groups" | "specialties">,
  groupId: string,
): Specialty | null {
  const id = db.groups.find((g) => g.id === groupId)?.specialtyId;
  return db.specialties.find((s) => s.id === id) ?? null;
}

/**
 * Строка группы для шапок: «SE-2402 · 1 курс · Программная инженерия»;
 * без специальности — «SE-2402 · 1 курс» (пустых «·» нет).
 */
export function groupLine(
  db: Pick<Database, "groups" | "specialties">,
  groupId: string,
): string {
  const group = db.groups.find((g) => g.id === groupId);
  return [
    groupId,
    group ? tr("errors.selectors.kurs", { course: group.course }) : "",
    groupSpecialty(db, groupId)?.name ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export type GroupView = Group & {
  specialty: Specialty | null;
  curator: Teacher | null;
  /** Староста — только если он всё ещё в этой группе */
  headman: Student | null;
  /** Не отчисленные студенты */
  students: number;
  /** Средняя посещаемость, %; null — отметок ещё нет */
  attendance: number | null;
};

export function groupView(db: Database, group: Group): GroupView {
  const att = groupAttendance(db, group.id);
  return {
    ...group,
    specialty: db.specialties.find((s) => s.id === group.specialtyId) ?? null,
    curator: db.teachers.find((t) => t.id === group.curatorId) ?? null,
    headman:
      db.students.find(
        (s) => s.id === group.headmanId && s.group === group.id,
      ) ?? null,
    students: enrolledStudents(db).filter((s) => s.group === group.id).length,
    attendance: att.total ? att.percent : null,
  };
}

/** Учебный план группы: по семестрам, внутри — по названию дисциплины. */
export function groupCurriculum(db: Database, groupId: string) {
  return db.curriculum
    .filter((c) => c.group === groupId)
    .sort(
      (a, b) =>
        a.semester - b.semester ||
        subjectName(db, a.subjectId).localeCompare(
          subjectName(db, b.subjectId),
          "ru",
        ),
    );
}

export type CurriculumCopyPlan = {
  /** Новые строки планов групп-получателей */
  insert: CurriculumInput[];
  /** Уже есть в плане получателя (дисциплина × семестр) — без изменений */
  existing: number;
};

/**
 * «Скопировать план из группы»: строки плана `source` (семестр `semester`
 * или все — null) в планы `targets`. Ведущий преподаватель не копируется:
 * он даёт доступ к группе (RLS teaches_group), его назначают в плане
 * группы. Дисциплина, которая уже есть в плане получателя на этот
 * семестр, пропускается.
 */
export function curriculumCopyPlan(
  db: Pick<Database, "curriculum">,
  source: string,
  targets: string[],
  semester: number | null = null,
): CurriculumCopyPlan {
  const from = db.curriculum.filter(
    (c) => c.group === source && (semester === null || c.semester === semester),
  );
  const taken = new Set(
    db.curriculum.map((c) => `${c.group}|${c.subjectId}|${c.semester}`),
  );
  const plan: CurriculumCopyPlan = { insert: [], existing: 0 };
  for (const group of targets) {
    if (group === source) continue;
    for (const c of from) {
      if (taken.has(`${group}|${c.subjectId}|${c.semester}`)) plan.existing++;
      else
        plan.insert.push({
          group,
          semester: c.semester,
          subjectId: c.subjectId,
          teacherId: null,
          hours: c.hours,
          credits: c.credits,
          control: c.control,
        });
    }
  }
  return plan;
}

/** «3 студента», «5 преподавателей», «2 группы» — для журнала и тостов. */
export function peopleLabel(
  list: "students" | "teachers" | "groups",
  n: number,
) {
  const m10 = n % 10;
  const m100 = n % 100;
  const form =
    m10 === 1 && m100 !== 11
      ? 0
      : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)
        ? 1
        : 2;
  const words = {
    students: [tr("errors.selectors.student"), tr("errors.selectors.studenta"), tr("errors.selectors.studentov")],
    teachers: [tr("errors.selectors.prepodavatel"), tr("errors.selectors.prepodavatelya"), tr("errors.selectors.prepodavateley")],
    groups: [tr("errors.selectors.gruppa"), tr("errors.selectors.gruppy"), tr("errors.selectors.grupp")],
  }[list];
  return `${n} ${words[form]}`;
}

/** Импорт, копирование и очистка расписания — в ленте «Последние действия». */
export function scheduleActivityText(
  source: string,
  groups: string[],
  inserted: number,
  updated: number,
  deleted: number,
) {
  if (source === "clear")
    return tr("errors.selectors.raspisanie_ochischeno_udaleno", { join: groups.join(", "), pairsLabel: pairsLabel(deleted) });
  const parts = [
    inserted ? tr("errors.selectors.dobavleno", { pairsLabel: pairsLabel(inserted) }) : "",
    updated ? tr("errors.selectors.izmeneno", { pairsLabel: pairsLabel(updated) }) : "",
    deleted ? tr("errors.selectors.udaleno", { pairsLabel: pairsLabel(deleted) }) : "",
  ].filter(Boolean);
  const what = parts.join(", ") || tr("errors.selectors.bez_izmeneniy");
  return source === "copy"
    ? tr("errors.selectors.raspisanie_skopirovano_v", { join: groups.join(", "), what })
    : tr("errors.selectors.import_raspisaniya_iz_excel", { what });
}

/**
 * Итог импорта в ленте «Последние действия» — одинаково в демо и из
 * audit_log (IMPORT). `groups` — сколько групп создал импорт студентов.
 */
export function importActivityText(
  table: "students" | "teachers" | "groups",
  added: number,
  skipped: number,
  groups = 0,
) {
  const tail = skipped ? tr("errors.selectors.propuscheno", { skipped }) : "";
  if (table === "groups")
    return tr("errors.selectors.import_grupp_iz_excel_dobavleno", { peopleLabel: peopleLabel("groups", added), tail });
  return tr("errors.selectors.import_iz_excel_dobavleno", { peopleLabel: peopleLabel(table, added), value: groups ? tr("errors.selectors.novyh_grupp", { groups }) : "", tail });
}

/**
 * Группы и дисциплины, которые ведёт преподаватель: по расписанию или как
 * ведущий в учебном плане (как teaches_subject() в базе). Группы — по алфавиту.
 */
export function teacherSubjectsByGroup(
  db: Database,
  teacherId: string,
): { group: string; subjectIds: string[] }[] {
  const pairs = new Map<string, Set<string>>();
  const add = (group: string, subjectId: string) =>
    pairs.set(group, (pairs.get(group) ?? new Set()).add(subjectId));
  for (const l of db.lessons)
    if (l.teacherId === teacherId) add(l.group, l.subjectId);
  for (const c of db.curriculum)
    if (c.teacherId === teacherId) add(c.group, c.subjectId);
  return [...pairs]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, ids]) => ({ group, subjectIds: [...ids].sort() }));
}
