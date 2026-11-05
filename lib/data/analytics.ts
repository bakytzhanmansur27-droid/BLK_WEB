/**
 * «Аналитика» админки: показатели по студентам, группам, дисциплинам и
 * преподавателям. Только чтение снимка базы (под сессией админа — RLS).
 *
 * Пара «студент × дисциплина» — дисциплины из расписания группы студента.
 * У пары два балла: итог из ведомости (gradeFinal, за выбранный семестр
 * учебного года настроек — academicYear()) и текущий средний за период (баллы за занятия,
 * проверенные задания и тесты — как studentScoreItems()). Режим «Итоговые» /
 * «Текущие» выбирает, по какому из них считать средние, успеваемость,
 * качество и риски. Пороги — настройки учреждения: passScore(),
 * qualityScore(), attendanceMin().
 *
 * Пустые данные — null («нет данных»), не ноль.
 */
import { lessonEndsAt } from "./attendance";
import {
  academicYear,
  addDays,
  almatyDate,
  isoDate,
  parseIsoDate,
} from "./calendar";
import {
  attendanceMin,
  attendancePercent,
  gradeFinal,
  passScore,
  qualityScore,
} from "./grading";
import { institution } from "./institution";
import { enrolledStudents, subjectName, workingTeachers } from "./selectors";
import type { Database, Lesson, Student } from "./types";
import { compareGroupCodes } from "./groups";
import { tr, lazyMap } from "@/lib/i18n";

export type AnalyticsMode = "final" | "current";
export type AnalyticsPeriod = "semester" | "rk1" | "rk2" | "recent";

export const ANALYTICS_MODE_LABEL: Record<AnalyticsMode, string> = lazyMap(() => ({
  final: tr("common.admin_analytics.itogovye"),
  current: tr("common.admin_analytics.tekuschie"),
}));

export const ANALYTICS_PERIOD_LABEL: Record<AnalyticsPeriod, string> = lazyMap(() => ({
  semester: tr("common.admin_analytics.ves_semestr"),
  rk1: tr("common.admin_analytics.do_rk1"),
  rk2: tr("common.admin_analytics.rk1_rk2"),
  recent: tr("common.admin_analytics.poslednie_4_nedeli"),
}));

/** Меньше отмеченных пар — посещаемость студента не делает его «в риске». */
export const RISK_MIN_MARKED = 3;

export type AnalyticsFilter = {
  /** 1 или 2 — семестр учебного года из настроек учреждения */
  semester: 1 | 2;
  period: AnalyticsPeriod;
  /** id группы или «all» */
  group: string;
  /** id специальности, «all» или NO_SPECIALTY (группы без неё); нет — все */
  specialty?: string;
  /** id дисциплины или «all» */
  subjectId: string;
};

/** Специальность в фильтре аналитики: группы, у которых она не указана. */
export const NO_SPECIALTY = "none";

/** Группа проходит фильтр: выбранная группа и специальность. */
export function analyticsGroupFilter(
  db: Pick<Database, "groups">,
  filter: Pick<AnalyticsFilter, "group" | "specialty">,
): (group: string) => boolean {
  const specialty = filter.specialty ?? "all";
  const of = new Map(db.groups.map((g) => [g.id, g.specialtyId]));
  return (group) =>
    (filter.group === "all" || group === filter.group) &&
    (specialty === "all" ||
      (specialty === NO_SPECIALTY
        ? !of.get(group)
        : of.get(group) === specialty));
}

/** Даты периода (YYYY-MM-DD, включительно); empty — период ещё не начался. */
export type AnalyticsRange = {
  from: string;
  to: string;
  semesterStart: string;
  empty: boolean;
};

const minIso = (...d: string[]) => d.reduce((a, b) => (a < b ? a : b));
const maxIso = (...d: string[]) => d.reduce((a, b) => (a > b ? a : b));
const shift = (iso: string, days: number) =>
  isoDate(addDays(parseIsoDate(iso), days));

/** Период фильтра; конец — не позже сегодняшнего дня (today — YYYY-MM-DD). */
export function analyticsRange(
  filter: Pick<AnalyticsFilter, "semester" | "period">,
  today: string,
): AnalyticsRange {
  const { semesters, rk1Week, rk2Week } = institution();
  const s = semesters[filter.semester - 1];
  const week = (n: number) => shift(s.start, (n - 1) * 7);
  let from = s.start;
  let to = minIso(s.end, today);
  if (filter.period === "rk1") to = minIso(to, shift(week(rk1Week), 6));
  if (filter.period === "rk2") {
    from = week(rk1Week + 1);
    to = minIso(to, shift(week(rk2Week), 6));
  }
  if (filter.period === "recent") from = maxIso(s.start, shift(to, -27));
  return { from, to, semesterStart: s.start, empty: from > to };
}

/** Студент × дисциплина за период. */
export type AnalyticsPair = {
  studentId: string;
  group: string;
  subjectId: string;
  /** Итог ведомости; null — не выставлен (или семестр без ведомости) */
  final: number | null;
  /** Текущий средний за период; null — баллов нет */
  current: number | null;
  attended: number;
  /** Отмеченных пар за период */
  total: number;
};

export type AnalyticsBase = {
  range: AnalyticsRange;
  students: Student[];
  pairs: AnalyticsPair[];
  /** Пары расписания в фильтре (группа, дисциплина) */
  lessons: Lesson[];
};

const inRange = (r: AnalyticsRange, date: string) =>
  !r.empty && date >= r.from && date <= r.to;

/**
 * Один проход по снимку: пары «студент × дисциплина» с итогом, текущим
 * средним и посещаемостью за период.
 */
export function analyticsBase(
  db: Database,
  filter: AnalyticsFilter,
  today: string,
): AnalyticsBase {
  const range = analyticsRange(filter, today);
  const inGroups = analyticsGroupFilter(db, filter);
  const matches = (group: string, subjectId: string) =>
    inGroups(group) &&
    (filter.subjectId === "all" || subjectId === filter.subjectId);

  const students = enrolledStudents(db).filter((s) => inGroups(s.group));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const lessons = db.lessons.filter((l) => matches(l.group, l.subjectId));
  const lessonById = new Map(lessons.map((l) => [l.id, l]));

  const subjectsByGroup = new Map<string, Set<string>>();
  for (const l of lessons)
    subjectsByGroup.set(
      l.group,
      (subjectsByGroup.get(l.group) ?? new Set()).add(l.subjectId),
    );

  type Acc = AnalyticsPair & { sum: number; n: number };
  const acc = new Map<string, Acc>();
  const key = (studentId: string, subjectId: string) =>
    `${studentId}|${subjectId}`;
  for (const s of students)
    for (const subjectId of subjectsByGroup.get(s.group) ?? [])
      acc.set(key(s.id, subjectId), {
        studentId: s.id,
        group: s.group,
        subjectId,
        final: null,
        current: null,
        attended: 0,
        total: 0,
        sum: 0,
        n: 0,
      });
  const pairOf = (studentId: string, group: string, subjectId: string) => {
    const s = studentById.get(studentId);
    return s && s.group === group
      ? acc.get(key(studentId, subjectId))
      : undefined;
  };
  const addScore = (p: Acc | undefined, score: number) => {
    if (!p) return;
    p.sum += score;
    p.n++;
  };

  for (const r of db.attendance) {
    const lesson = lessonById.get(r.lessonId);
    if (!lesson || !inRange(range, r.date)) continue;
    const p = pairOf(r.studentId, lesson.group, lesson.subjectId);
    if (!p) continue;
    p.total++;
    if (r.present) p.attended++;
    if (r.score !== undefined) addScore(p, r.score);
  }

  const assignments = new Map(
    db.assignments
      .filter((a) => matches(a.group, a.subjectId))
      .map((a) => [a.id, a]),
  );
  // Как studentScoreItems(): одна проверенная сдача на задание
  const counted = new Set<string>();
  for (const sub of db.submissions) {
    const a = assignments.get(sub.assignmentId);
    const k = `${sub.assignmentId}|${sub.studentId}`;
    if (!a || sub.grade === null || counted.has(k)) continue;
    if (!inRange(range, almatyDate(sub.submittedAt))) continue;
    counted.add(k);
    addScore(
      pairOf(sub.studentId, a.group, a.subjectId),
      Math.round((sub.grade * 100) / a.maxScore),
    );
  }

  const tests = new Map(
    db.tests.filter((t) => matches(t.group, t.subjectId)).map((t) => [t.id, t]),
  );
  for (const r of db.testResults) {
    const t = tests.get(r.testId);
    if (!t || !inRange(range, almatyDate(r.submittedAt))) continue;
    addScore(pairOf(r.studentId, t.group, t.subjectId), r.score);
  }

  // Ведомость — за выбранный семестр учебного года настроек
  const year = academicYear();
  for (const g of db.grades) {
    if (g.year !== year || g.semester !== filter.semester) continue;
    const p = acc.get(key(g.studentId, g.subjectId));
    if (p) p.final = gradeFinal(g);
  }

  const pairs = [...acc.values()].map(({ sum, n, ...p }) => ({
    ...p,
    current: n ? Math.round(sum / n) : null,
  }));
  return { range, students, pairs, lessons };
}

/** Балл пары в режиме. */
export const pairScore = (p: AnalyticsPair, mode: AnalyticsMode) =>
  mode === "final" ? p.final : p.current;

/** Есть ли итоги в фильтре — режим по умолчанию «Итоговые», иначе «Текущие». */
export const hasFinals = (base: AnalyticsBase) =>
  base.pairs.some((p) => p.final !== null);

const mean = (values: number[]) =>
  values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : null;
const share = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 100) : null;

// ─── Студенты ──────────────────────────────────────────────────────────────

export type StudentSummary = {
  student: Student;
  pairs: AnalyticsPair[];
  /** Баллы по дисциплинам в режиме (без пустых) */
  scores: number[];
  attended: number;
  total: number;
  /** null — отметок нет */
  attendance: number | null;
  lowScore: boolean;
  lowAttendance: boolean;
};

export function studentSummaries(
  base: AnalyticsBase,
  mode: AnalyticsMode,
): StudentSummary[] {
  const byStudent = new Map<string, AnalyticsPair[]>();
  for (const p of base.pairs)
    byStudent.set(p.studentId, [...(byStudent.get(p.studentId) ?? []), p]);
  const pass = passScore();
  const minAttendance = attendanceMin();
  return base.students.map((student) => {
    const pairs = byStudent.get(student.id) ?? [];
    const scores = pairs.flatMap((p) => {
      const v = pairScore(p, mode);
      return v === null ? [] : [v];
    });
    const attended = pairs.reduce((a, p) => a + p.attended, 0);
    const total = pairs.reduce((a, p) => a + p.total, 0);
    const attendance = total ? attendancePercent(attended, total) : null;
    return {
      student,
      pairs,
      scores,
      attended,
      total,
      attendance,
      lowScore: scores.some((v) => v < pass),
      lowAttendance:
        minAttendance > 0 &&
        attendance !== null &&
        total >= RISK_MIN_MARKED &&
        attendance < minAttendance,
    };
  });
}

export const isAtRisk = (s: StudentSummary) => s.lowScore || s.lowAttendance;

// ─── KPI ───────────────────────────────────────────────────────────────────

export type AnalyticsKpis = {
  /** null — студентов в фильтре нет */
  students: number | null;
  /** Средний балл по дисциплинам в режиме */
  average: number | null;
  /** % студентов с баллами, у которых все баллы ≥ passScore() */
  passRate: number | null;
  /** % студентов с баллами, у которых все баллы ≥ qualityScore() */
  quality: number | null;
  attendance: number | null;
  /** Балл ниже проходного или посещаемость ниже порога */
  debtors: number | null;
};

export function analyticsKpis(
  base: AnalyticsBase,
  summaries: StudentSummary[],
  mode: AnalyticsMode,
): AnalyticsKpis {
  const scored = summaries.filter((s) => s.scores.length);
  const quality = qualityScore();
  const attended = summaries.reduce((a, s) => a + s.attended, 0);
  const total = summaries.reduce((a, s) => a + s.total, 0);
  const hasData = scored.length > 0 || total > 0;
  return {
    students: summaries.length || null,
    average: mean(
      base.pairs.flatMap((p) => {
        const v = pairScore(p, mode);
        return v === null ? [] : [v];
      }),
    ),
    passRate: share(scored.filter((s) => !s.lowScore).length, scored.length),
    quality: share(
      scored.filter((s) => s.scores.every((v) => v >= quality)).length,
      scored.length,
    ),
    attendance: total ? attendancePercent(attended, total) : null,
    debtors: hasData ? summaries.filter(isAtRisk).length : null,
  };
}

// ─── Графики ───────────────────────────────────────────────────────────────

export type WeekPoint = {
  /** Неделя семестра, с 1 */
  week: number;
  from: string;
  to: string;
  /** null — отметок за неделю нет */
  percent: number | null;
  total: number;
};

/** Посещаемость по неделям семестра в пределах периода. */
export function weeklyAttendance(
  db: Database,
  base: AnalyticsBase,
): WeekPoint[] {
  const { range } = base;
  if (range.empty) return [];
  const studentGroup = new Map(base.students.map((s) => [s.id, s.group]));
  const lessonById = new Map(base.lessons.map((l) => [l.id, l]));
  const start = parseIsoDate(range.semesterStart).getTime();
  const weekOf = (iso: string) =>
    Math.floor(
      Math.round((parseIsoDate(iso).getTime() - start) / 86_400_000) / 7,
    ) + 1;
  const first = weekOf(range.from);
  const last = weekOf(range.to);
  const points: WeekPoint[] = [];
  for (let w = first; w <= last; w++) {
    const wFrom = shift(range.semesterStart, (w - 1) * 7);
    points.push({
      week: w,
      from: maxIso(wFrom, range.from),
      to: minIso(shift(wFrom, 6), range.to),
      percent: null,
      total: 0,
    });
  }
  const attended = new Array(points.length).fill(0);
  for (const r of db.attendance) {
    const lesson = lessonById.get(r.lessonId);
    if (!lesson || !inRange(range, r.date)) continue;
    if (studentGroup.get(r.studentId) !== lesson.group) continue;
    const i = weekOf(r.date) - first;
    if (i < 0 || i >= points.length) continue;
    points[i].total++;
    if (r.present) attended[i]++;
  }
  return points.map((p, i) => ({
    ...p,
    percent: p.total ? attendancePercent(attended[i], p.total) : null,
  }));
}

export type BarDatum = {
  id: string;
  label: string;
  /** null — нет данных */
  value: number | null;
  /** По скольким студентам (группы) или оценкам (дисциплины) */
  count: number;
};

/** Средний балл по группам (по алфавиту). */
export function averageByGroup(
  base: AnalyticsBase,
  mode: AnalyticsMode,
): BarDatum[] {
  const groups = [...new Set(base.students.map((s) => s.group))].sort(
    compareGroupCodes,
  );
  return groups.map((g) => {
    const values = base.pairs.flatMap((p) => {
      const v = p.group === g ? pairScore(p, mode) : null;
      return v === null ? [] : [v];
    });
    const students = new Set(
      base.pairs
        .filter((p) => p.group === g && pairScore(p, mode) !== null)
        .map((p) => p.studentId),
    );
    return { id: g, label: g, value: mean(values), count: students.size };
  });
}

/** Средний балл по дисциплинам, по убыванию (без данных — в конце). */
export function averageBySubject(
  db: Database,
  base: AnalyticsBase,
  mode: AnalyticsMode,
): BarDatum[] {
  const ids = [...new Set(base.pairs.map((p) => p.subjectId))];
  return ids
    .map((id) => {
      const values = base.pairs.flatMap((p) => {
        const v = p.subjectId === id ? pairScore(p, mode) : null;
        return v === null ? [] : [v];
      });
      return {
        id,
        label: subjectName(db, id),
        value: mean(values),
        count: values.length,
      };
    })
    .sort(
      (a, b) =>
        (b.value ?? -1) - (a.value ?? -1) ||
        a.label.localeCompare(b.label, "ru"),
    );
}

// ─── Группы риска ──────────────────────────────────────────────────────────

export type RiskRow = {
  student: Student;
  /** Проблемная дисциплина: худший балл ниже проходного, иначе худшая посещаемость */
  subjectId: string | null;
  /** Балл по проблемной дисциплине в режиме */
  score: number | null;
  /** Посещаемость студента за период (по всем дисциплинам фильтра) */
  attendance: number | null;
  lowScore: boolean;
  lowAttendance: boolean;
};

export function riskRows(
  summaries: StudentSummary[],
  mode: AnalyticsMode,
): RiskRow[] {
  const pass = passScore();
  return summaries
    .filter(isAtRisk)
    .map((s) => {
      const byScore = s.pairs
        .filter((p) => {
          const v = pairScore(p, mode);
          return v !== null && v < pass;
        })
        .sort((a, b) => pairScore(a, mode)! - pairScore(b, mode)!)[0];
      const byAttendance = s.pairs
        .filter((p) => p.total > 0)
        .sort((a, b) => a.attended / a.total - b.attended / b.total)[0];
      const problem = byScore ?? byAttendance;
      return {
        student: s.student,
        subjectId: problem?.subjectId ?? null,
        score: problem ? pairScore(problem, mode) : null,
        attendance: s.attendance,
        lowScore: s.lowScore,
        lowAttendance: s.lowAttendance,
      };
    })
    .sort(
      (a, b) =>
        Number(b.lowScore) - Number(a.lowScore) ||
        (a.score ?? 101) - (b.score ?? 101) ||
        (a.attendance ?? 101) - (b.attendance ?? 101) ||
        a.student.name.localeCompare(b.student.name, "ru"),
    );
}

// ─── Преподаватели ─────────────────────────────────────────────────────────

export type TeacherActivity = {
  teacherId: string;
  name: string;
  /** Прошедшие пары по расписанию за период */
  expected: number;
  /** Отмечено пар (есть хоть одна отметка за дату) */
  marked: number;
  /** Из них по QR (хоть одна QR-отметка) */
  qr: number;
  manual: number;
  /** Заполненность журнала, %; null — пар за период не было */
  fill: number | null;
  /** Тестов, запущенных за период */
  tests: number;
  /** Работ проверено за период */
  reviewed: number;
  /** Ждут проверки сейчас */
  pending: number;
};

/**
 * Активность преподавателей по их парам в фильтре. Ожидаемые пары — даты
 * периода по дню недели пары, уже закончившиеся к now (праздников в базе нет).
 */
export function teacherActivity(
  db: Database,
  filter: AnalyticsFilter,
  base: AnalyticsBase,
  now: Date,
): TeacherActivity[] {
  const { range } = base;
  const inGroups = analyticsGroupFilter(db, filter);
  const matches = (group: string, subjectId: string) =>
    inGroups(group) &&
    (filter.subjectId === "all" || subjectId === filter.subjectId);

  // Даты периода по дню недели (0 = Пн)
  const datesByDay = new Map<number, string[]>();
  if (!range.empty)
    for (let d = range.from; d <= range.to; d = shift(d, 1)) {
      const wd = (parseIsoDate(d).getDay() + 6) % 7;
      datesByDay.set(wd, [...(datesByDay.get(wd) ?? []), d]);
    }
  const ended = (l: Lesson, date: string) =>
    lessonEndsAt(date, l.slot).getTime() <= now.getTime();

  // занятие → дата → была ли QR-отметка
  const marks = new Map<string, Map<string, boolean>>();
  for (const l of base.lessons) marks.set(l.id, new Map());
  for (const r of db.attendance) {
    const byDate = marks.get(r.lessonId);
    if (!byDate || !inRange(range, r.date)) continue;
    byDate.set(r.date, (byDate.get(r.date) ?? false) || r.method === "qr");
  }

  const assignmentTeacher = new Map(
    db.assignments
      .filter((a) => matches(a.group, a.subjectId))
      .map((a) => [a.id, a.teacherId]),
  );

  return workingTeachers(db)
    .map((t) => {
      const own = base.lessons.filter((l) => l.teacherId === t.id);
      let expected = 0;
      let markedExpected = 0;
      let marked = 0;
      let qr = 0;
      for (const l of own) {
        const dates = new Set(
          (datesByDay.get(l.day) ?? []).filter((d) => ended(l, d)),
        );
        expected += dates.size;
        for (const [date, isQr] of marks.get(l.id) ?? []) {
          marked++;
          if (isQr) qr++;
          if (dates.has(date)) markedExpected++;
        }
      }
      const tests = db.tests.filter(
        (x) =>
          x.teacherId === t.id &&
          x.status !== "Черновик" &&
          matches(x.group, x.subjectId) &&
          inRange(range, almatyDate(x.startedAt)),
      ).length;
      let reviewed = 0;
      let pending = 0;
      for (const s of db.submissions) {
        if (assignmentTeacher.get(s.assignmentId) !== t.id) continue;
        if (s.status === "На проверке") pending++;
        if (s.reviewedAt && inRange(range, almatyDate(s.reviewedAt)))
          reviewed++;
      }
      return {
        teacherId: t.id,
        name: t.name,
        expected,
        marked,
        qr,
        manual: marked - qr,
        fill: expected
          ? Math.min(100, Math.floor((markedExpected / expected) * 100))
          : null,
        tests,
        reviewed,
        pending,
      };
    })
    .filter(
      (a) =>
        a.expected > 0 ||
        a.marked > 0 ||
        a.tests > 0 ||
        a.reviewed > 0 ||
        a.pending > 0,
    )
    .sort(
      (a, b) =>
        (a.fill ?? 101) - (b.fill ?? 101) || a.name.localeCompare(b.name, "ru"),
    );
}
