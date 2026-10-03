import {
  gradeFinal,
  groupRoster,
  letter,
  parseIsoDate,
  PASS_SCORE,
  QUALITY_SCORE,
  subjectName,
  type Database,
} from "@/lib/data";

/** Отчеты строятся по данным преподавателя: его дисциплины и его пары. */
export type ReportContext = { db: Database; teacherId: string };

export type PerformanceRow = {
  name: string;
  /** null — не выставлено */
  rk1: number | null;
  rk2: number | null;
  exam: number | null;
  /** null — итога ещё нет */
  final: number | null;
  letter: string;
};

export type AttendanceRow = {
  name: string;
  attended: number;
  missed: number;
  percent: number;
};

export type SessionRow = {
  group: string;
  students: number;
  avg: number;
  passRate: number;
  quality: number;
  attendance: number;
};

function teacherLessonIds({ db, teacherId }: ReportContext, group: string) {
  return new Set(
    db.lessons
      .filter((l) => l.teacherId === teacherId && l.group === group)
      .map((l) => l.id),
  );
}

/** Дисциплина, которую преподаватель ведёт у группы (первая, если их несколько). */
export function teacherSubject(
  { db, teacherId }: ReportContext,
  group: string,
) {
  return db.lessons.find((l) => l.teacherId === teacherId && l.group === group)
    ?.subjectId;
}

export function performance(
  ctx: ReportContext,
  group: string,
): PerformanceRow[] {
  const subjectId = teacherSubject(ctx, group);
  return groupRoster(ctx.db, group).flatMap((s) => {
    const g = ctx.db.grades.find(
      (x) => x.studentId === s.id && x.subjectId === subjectId,
    );
    if (!g) return [];
    const final = gradeFinal(g);
    return [
      {
        name: s.name,
        rk1: g.rk1,
        rk2: g.rk2,
        exam: g.exam,
        final,
        letter: final === null ? "—" : letter(final).letter,
      },
    ];
  });
}

export function attendance(ctx: ReportContext, group: string): AttendanceRow[] {
  const lessonIds = teacherLessonIds(ctx, group);
  return groupRoster(ctx.db, group).map((s) => {
    const records = ctx.db.attendance.filter(
      (r) => r.studentId === s.id && lessonIds.has(r.lessonId),
    );
    const attended = records.filter((r) => r.present).length;
    return {
      name: s.name,
      attended,
      missed: records.length - attended,
      percent: records.length
        ? Math.floor((attended / records.length) * 100)
        : 0,
    };
  });
}

/** Сколько проведено занятий с группой (уникальные пары «занятие + дата» в журнале). */
export function sessionsHeld(ctx: ReportContext, group: string) {
  const lessonIds = teacherLessonIds(ctx, group);
  return new Set(
    ctx.db.attendance
      .filter((r) => lessonIds.has(r.lessonId))
      .map((r) => `${r.lessonId}:${r.date}`),
  ).size;
}

/** Период, за который есть записи журнала: «31 авг. — 26 сент.» */
export function reportPeriod({ db }: ReportContext) {
  if (!db.attendance.length) return "текущий период";
  const dates = db.attendance.map((r) => r.date).sort();
  const fmt = (iso: string) =>
    parseIsoDate(iso).toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
    });
  return `${fmt(dates[0])} — ${fmt(dates[dates.length - 1])}`;
}

function average(values: number[]) {
  return values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : 0;
}

export function sessionSummary(
  ctx: ReportContext,
  groupIds: string[],
): SessionRow[] {
  return groupIds.map((group) => {
    // Средний итог, успеваемость и качество — по выставленным итогам
    const perf = performance(ctx, group).filter((r) => r.final !== null);
    const att = attendance(ctx, group);
    const share = (pred: (r: PerformanceRow) => boolean) =>
      perf.length
        ? Math.round((perf.filter(pred).length / perf.length) * 100)
        : 0;
    return {
      group,
      students: perf.length,
      avg: average(perf.map((r) => r.final!)),
      passRate: share((r) => r.final! >= PASS_SCORE),
      quality: share((r) => r.final! >= QUALITY_SCORE),
      attendance: average(att.map((r) => r.percent)),
    };
  });
}

/** Таблица отчета: заголовки + строки, общий формат для CSV и печати в PDF. */
export type ReportTable = {
  title: string;
  subtitle: string;
  head: string[];
  rows: (string | number)[][];
};

export function buildReport(
  ctx: ReportContext,
  kind: "performance" | "attendance" | "session",
  group: string,
  allGroups: string[],
): ReportTable {
  const period = reportPeriod(ctx);
  if (kind === "performance") {
    const subject = subjectName(ctx.db, teacherSubject(ctx, group) ?? "");
    return {
      title: "Ведомость успеваемости",
      subtitle: `Группа ${group} · ${subject} · ${period}`,
      head: ["№", "Студент", "РК1", "РК2", "Экзамен", "Итог", "Оценка"],
      rows: performance(ctx, group).map((r, i) => [
        i + 1,
        r.name,
        r.rk1 ?? "—",
        r.rk2 ?? "—",
        r.exam ?? "—",
        r.final ?? "—",
        r.letter,
      ]),
    };
  }
  if (kind === "attendance") {
    return {
      title: "Журнал посещаемости за месяц",
      subtitle: `Группа ${group} · ${period} · занятий: ${sessionsHeld(ctx, group)}`,
      head: ["№", "Студент", "Посещено", "Пропущено", "Посещаемость, %"],
      rows: attendance(ctx, group).map((r, i) => [
        i + 1,
        r.name,
        r.attended,
        r.missed,
        r.percent,
      ]),
    };
  }
  const groups = group === "all" ? allGroups : [group];
  return {
    title: "Итоговый отчет сессии",
    subtitle: `${group === "all" ? "Все группы" : `Группа ${group}`} · ${period}`,
    head: [
      "Группа",
      "Студентов",
      "Средний балл",
      "Успеваемость, %",
      "Качество, %",
      "Посещаемость, %",
    ],
    rows: sessionSummary(ctx, groups).map((r) => [
      r.group,
      r.students,
      r.avg,
      r.passRate,
      r.quality,
      r.attendance,
    ]),
  };
}
