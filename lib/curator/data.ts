/**
 * Кураторская группа (миграция 20261201120000_curator_group): чистые функции
 * поверх снимка базы и данных группы, которые куратору приходят отдельно
 * (снимок преподавателя — только свои дисциплины и пары).
 */
import {
  activeTerm,
  attendanceMin,
  attendanceStatus,
  compareGroupCodes,
  inTerm,
  passScore,
  RISK_MIN_MARKED,
  studentAttendance,
  studentResults,
  tuitionSummary,
  type AttendanceRecord,
  type Database,
  type Grade,
  type Group,
  type Lesson,
  type PaymentRecord,
  type Student,
  type SubjectResult,
  type Term,
  type TuitionPlan,
  type TuitionSummary,
} from "@/lib/data";

/** Группы, где преподаватель — куратор (по естественному порядку кодов). */
export function curatedGroups(db: Pick<Database, "groups">, teacherId: string | null): Group[] {
  if (!teacherId) return [];
  return db.groups
    .filter((g) => g.curatorId === teacherId)
    .sort((a, b) => compareGroupCodes(a.id, b.id));
}

/** Пары, оценки и посещаемость кураторской группы (отдельный запрос). */
export type GroupData = {
  lessons: Lesson[];
  grades: Grade[];
  attendance: AttendanceRecord[];
};

const lessonKey = (l: Lesson) => l.id;
const gradeKey = (g: Grade) => `${g.studentId}|${g.subjectId}|${g.year}|${g.semester}`;
const attendanceKey = (r: AttendanceRecord) => `${r.lessonId}|${r.date}|${r.studentId}`;

function union<T>(a: T[], b: T[], key: (x: T) => string): T[] {
  const seen = new Set(a.map(key));
  return [...a, ...b.filter((x) => !seen.has(key(x)))];
}

/** Снимок + данные группы: селекторы кабинета видят всю группу. */
export function withGroupData(db: Database, extra: GroupData | null): Database {
  if (!extra) return db;
  return {
    ...db,
    lessons: union(db.lessons, extra.lessons, lessonKey),
    grades: union(db.grades, extra.grades, gradeKey),
    attendance: union(db.attendance, extra.attendance, attendanceKey),
  };
}

/** Студенты группы без архивных: сначала обучающиеся, затем по ФИО. */
export function curatorRoster(db: Pick<Database, "students">, groupId: string): Student[] {
  const rank = { Активен: 0, Академ: 1, Отчислен: 2 } as const;
  return db.students
    .filter((s) => s.group === groupId && !s.archivedAt)
    .sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name, "ru"));
}

export type RiskReason = "grade" | "attendance";

export type StudentProgress = {
  student: Student;
  results: SubjectResult[];
  /** Средний итог по дисциплинам с итогом; null — итогов нет */
  finalAvg: number | null;
  /** Средний текущий (по дисциплинам без итога — РК / текущий балл) */
  currentAvg: number | null;
  /** Дисциплины ниже порога (итог, иначе любой выставленный РК / экзамен) */
  failing: string[];
  attendance: {
    attended: number;
    total: number;
    percent: number;
    late: number;
    absent: number;
  };
  risk: RiskReason[];
};

const avg = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;

/** Балл дисциплины ниже порога: итог, иначе выставленные РК1 / РК2 / экзамен. */
function belowPass(r: SubjectResult, pass: number): boolean {
  if (r.final !== null) return r.final < pass;
  return [r.rk1, r.rk2, r.exam].some((v) => v !== null && v < pass);
}

/**
 * Успеваемость и посещаемость студента за семестр; зона риска — как в
 * аналитике: балл ниже passScore() или посещаемость ниже attendanceMin()
 * (от RISK_MIN_MARKED отмеченных пар; 0 — не учитывать).
 */
export function studentProgress(db: Database, student: Student, term: Term = activeTerm()): StudentProgress {
  const results = studentResults(db, student.id, term);
  const pass = passScore();
  const summary = studentAttendance(db, student.id, undefined, term);
  let late = 0;
  let absent = 0;
  for (const r of db.attendance) {
    if (r.studentId !== student.id || !inTerm(r.date, term)) continue;
    const s = attendanceStatus(r);
    if (s === "late") late += 1;
    else if (s === "absent") absent += 1;
  }
  const failing = results.filter((r) => belowPass(r, pass)).map((r) => r.subject);
  const min = attendanceMin();
  const risk: RiskReason[] = [];
  if (failing.length) risk.push("grade");
  if (min > 0 && summary.total >= RISK_MIN_MARKED && summary.percent < min) risk.push("attendance");
  return {
    student,
    results,
    finalAvg: avg(results.flatMap((r) => (r.final === null ? [] : [r.final]))),
    currentAvg: avg(
      results.flatMap((r) => {
        if (r.final !== null) return [];
        const set = [r.rk1, r.rk2, r.exam].filter((v): v is number => v !== null);
        if (set.length) return [set.reduce((a, b) => a + b, 0) / set.length];
        return r.current === null ? [] : [r.current];
      }),
    ),
    failing,
    attendance: { ...summary, late, absent },
    risk,
  };
}

export type GroupSummary = {
  students: number;
  risk: number;
  /** Средняя посещаемость по студентам с отметками; null — отметок нет */
  attendance: number | null;
};

export function groupSummary(rows: StudentProgress[]): GroupSummary {
  const active = rows.filter((r) => r.student.status === "Активен");
  const marked = active.filter((r) => r.attendance.total > 0);
  return {
    students: active.length,
    risk: active.filter((r) => r.risk.length > 0).length,
    attendance: marked.length
      ? Math.floor(marked.reduce((a, r) => a + r.attendance.percent, 0) / marked.length)
      : null,
  };
}

// ─── Оплата ─────────────────────────────────────────────────────────────────

export type PaymentRow = {
  student: Student;
  plan: TuitionPlan | null;
  summary: TuitionSummary | null;
};

/** Оплата студентов группы за учебный год: план, оплачено, остаток, просрочка. */
export function groupPayments(
  roster: Student[],
  plans: TuitionPlan[],
  payments: PaymentRecord[],
  year: number,
  today: string,
): PaymentRow[] {
  return roster
    .filter((s) => s.funding === "Платное" || plans.some((p) => p.studentId === s.id))
    .map((student) => {
      const plan = plans.find((p) => p.studentId === student.id && p.academicYear === year) ?? null;
      return {
        student,
        plan,
        summary: plan
          ? tuitionSummary(plan, payments.filter((p) => p.planId === plan.id), today)
          : null,
      };
    })
    .sort(
      (a, b) =>
        (b.summary?.overdueAmount ?? 0) - (a.summary?.overdueAmount ?? 0) ||
        (b.summary?.remaining ?? 0) - (a.summary?.remaining ?? 0) ||
        a.student.name.localeCompare(b.student.name, "ru"),
    );
}

// ─── Контакты ───────────────────────────────────────────────────────────────

export type StudentContact = { studentId: string; phone: string; email: string };

export const CONTACT_PHONE_RE = /^\+?[0-9][0-9 ()-]{4,22}$/;
export const CONTACT_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Ошибки полей контакта (= check student_contacts_*_format). */
export function contactErrors(phone: string, email: string): { phone?: true; email?: true } {
  const p = phone.trim();
  const e = email.trim();
  return {
    ...(p && !CONTACT_PHONE_RE.test(p) ? { phone: true as const } : {}),
    ...(e && (e.length > 254 || !CONTACT_EMAIL_RE.test(e)) ? { email: true as const } : {}),
  };
}
