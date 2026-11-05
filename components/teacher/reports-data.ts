import {
  activeTerm,
  APP_TIME_ZONE,
  currentSemester,
  gradeFinal,
  groupRoster,
  letter,
  parseIsoDate,
  passScore,
  qualityScore,
  subjectName,
  teacherSubjectsByGroup,
  sameTerm,
  type Database,
} from "@/lib/data";
import { tr, intlLocale, pluralForm } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Отчеты строятся по данным преподавателя: его дисциплины и его пары. */
export type ReportContext = { db: Database; teacherId: string };

/** Группа × дисциплина, которую ведёт преподаватель. */
export type ReportScope = { group: string; subjectId: string };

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
  /** Проведённые пары группы по дисциплине без отметки студента */
  notMarked: number;
  /** От отмеченных пар; null — отметок ещё нет */
  percent: number | null;
};

export type SessionRow = {
  group: string;
  subject: string;
  students: number;
  /** null — итогов ещё нет */
  avg: number | null;
  passRate: number | null;
  quality: number | null;
  attendance: number | null;
};

/** Группы и дисциплины преподавателя — как teacherSubjectsByGroup() (и RLS). */
export function teacherScopes({ db, teacherId }: ReportContext) {
  return teacherSubjectsByGroup(db, teacherId);
}

/** Все пары «группа × дисциплина» преподавателя в группе или во всех («all»). */
export function scopesOf(ctx: ReportContext, group: string): ReportScope[] {
  return teacherScopes(ctx)
    .filter((g) => group === "all" || g.group === group)
    .flatMap((g) =>
      g.subjectIds.map((subjectId) => ({ group: g.group, subjectId })),
    );
}

function teacherLessonIds(
  { db, teacherId }: ReportContext,
  { group, subjectId }: ReportScope,
) {
  return new Set(
    db.lessons
      .filter(
        (l) =>
          l.teacherId === teacherId &&
          l.group === group &&
          l.subjectId === subjectId,
      )
      .map((l) => l.id),
  );
}

export function performance(
  ctx: ReportContext,
  { group, subjectId }: ReportScope,
): PerformanceRow[] {
  // Ведомость текущего семестра (как вкладка «Ведомость» по умолчанию)
  const term = activeTerm();
  return groupRoster(ctx.db, group).flatMap((s) => {
    const g = ctx.db.grades.find(
      (x) =>
        x.studentId === s.id && x.subjectId === subjectId && sameTerm(x, term),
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

function attendanceRecords(ctx: ReportContext, scope: ReportScope) {
  const lessonIds = teacherLessonIds(ctx, scope);
  return ctx.db.attendance.filter((r) => lessonIds.has(r.lessonId));
}

export function attendance(
  ctx: ReportContext,
  scope: ReportScope,
): AttendanceRow[] {
  const records = attendanceRecords(ctx, scope);
  // Пара проведена, если в журнале есть хоть одна отметка за эту дату
  const held = sessionsHeld(ctx, scope);
  return groupRoster(ctx.db, scope.group).map((s) => {
    const own = records.filter((r) => r.studentId === s.id);
    const attended = own.filter((r) => r.present).length;
    const marked = new Set(own.map((r) => `${r.lessonId}:${r.date}`)).size;
    return {
      name: s.name,
      attended,
      missed: own.length - attended,
      notMarked: Math.max(0, held - marked),
      percent: own.length ? Math.floor((attended / own.length) * 100) : null,
    };
  });
}

/** Сколько проведено занятий (уникальные пары «занятие + дата» в журнале). */
export function sessionsHeld(ctx: ReportContext, scope: ReportScope) {
  return new Set(
    attendanceRecords(ctx, scope).map((r) => `${r.lessonId}:${r.date}`),
  ).size;
}

const fullDate = (iso: string) =>
  parseIsoDate(iso).toLocaleDateString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** Период, за который есть записи журнала по паре: «31 авг. — 26 сент.» */
export function reportPeriod(ctx: ReportContext, scope: ReportScope) {
  const dates = attendanceRecords(ctx, scope)
    .map((r) => r.date)
    .sort();
  if (!dates.length) return tr("common.teacher_reports_data.otmetok_poka_net");
  const fmt = (iso: string) =>
    parseIsoDate(iso).toLocaleDateString(intlLocale(), {
      day: "numeric",
      month: "short",
    });
  return `${fmt(dates[0])} — ${fmt(dates[dates.length - 1])}`;
}

/** «1 семестр (31.08.2026 — 27.12.2026)» — по настройкам учреждения. Не в рендере: зависит от даты. */
function semesterPeriod() {
  const s = currentSemester();
  return tr("common.teacher_reports_data.semestr", { index: s.index, fullDate: fullDate(s.start), fullDate2: fullDate(s.end) });
}

/** «08.10.2026, 14:35» по времени вуза. */
export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

function average(values: number[]) {
  return values.length
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : null;
}

const known = <T>(values: (T | null)[]) =>
  values.filter((v): v is T => v !== null);

export function sessionSummary(
  ctx: ReportContext,
  scopes: ReportScope[],
): SessionRow[] {
  return scopes.map((scope) => {
    // Средний итог, успеваемость и качество — по выставленным итогам
    const finals = known(performance(ctx, scope).map((r) => r.final));
    const share = (pred: (final: number) => boolean) =>
      finals.length
        ? Math.round((finals.filter(pred).length / finals.length) * 100)
        : null;
    return {
      group: scope.group,
      subject: subjectName(ctx.db, scope.subjectId),
      students: finals.length,
      avg: average(finals),
      passRate: share((f) => f >= passScore()),
      quality: share((f) => f >= qualityScore()),
      attendance: average(known(attendance(ctx, scope).map((r) => r.percent))),
    };
  });
}

export type ReportCell = string | number | null;

/** Таблица отчета: общий формат для Excel и печати в PDF. */
export type ReportTable = {
  title: string;
  /** Строки под названием: группа, дисциплина, период */
  meta: string[];
  head: string[];
  /** null — пусто (в PDF — «—») */
  rows: ReportCell[][];
  /** Итоги под таблицей */
  footer: ReportCell[][];
  /** Колонки с баллами 0–100: ниже passScore() — подсветка в Excel */
  scoreColumns: number[];
  /** Ячейки [строка, колонка] «обратите внимание» — в Excel жёлтым */
  warnCells: [number, number][];
  /** Начало имени файла: «Ведомость», затем группа, дисциплина… */
  fileParts: string[];
};

export type ReportKind = "performance" | "attendance" | "session";

export function buildReport(
  ctx: ReportContext,
  kind: ReportKind,
  /** Для отчета сессии subjectId не нужен, group может быть «all» */
  scope: ReportScope,
): ReportTable {
  if (kind === "performance") {
    const subject = subjectName(ctx.db, scope.subjectId);
    const rows = performance(ctx, scope);
    const col = (pick: (r: PerformanceRow) => number | null) =>
      average(known(rows.map(pick)));
    const finals = known(rows.map((r) => r.final));
    return {
      title: tr("common.teacher_reports_data.vedomost_uspevaemosti"),
      meta: [
        tr("common.teacher_reports_data.gruppa", { group: scope.group }),
        tr("common.teacher_reports_data.disciplina", { subject }),
        tr("common.teacher_reports_data.period", { semesterPeriod: semesterPeriod() }),
      ],
      head: ["№", tr("common.verify_view.student"), "РК1", "РК2", "Экзамен", tr("common.teacher_reports_data.itog"), tr("common.teacher_reports_data.ocenka")],
      rows: rows.map((r, i) => [
        i + 1,
        r.name,
        r.rk1,
        r.rk2,
        r.exam,
        r.final,
        r.letter,
      ]),
      footer: [
        [
          null,
          tr("common.teacher_reports_data.sredniy_ball"),
          col((r) => r.rk1),
          col((r) => r.rk2),
          col((r) => r.exam),
          col((r) => r.final),
          null,
        ],
        [
          null,
          tr("common.teacher_reports_data.itog_nizhe", { passScore: passScore() }),
          finals.filter((f) => f < passScore()).length,
        ],
        [null, tr("common.teacher_reports_data.studentov"), rows.length],
      ],
      scoreColumns: [2, 3, 4, 5],
      warnCells: [],
      fileParts: [tr("common.teacher_reports_data.vedomost"), scope.group, subject],
    };
  }
  if (kind === "attendance") {
    const s = scope;
    const subject = subjectName(ctx.db, s.subjectId);
    const rows = attendance(ctx, s);
    return {
      title: tr("common.teacher_reports_data.zhurnal_poseschaemosti"),
      meta: [
        tr("common.teacher_reports_data.gruppa", { group: s.group }),
        tr("common.teacher_reports_data.disciplina", { subject }),
        tr("common.teacher_reports_data.period_zanyatiy", { reportPeriod: reportPeriod(ctx, s), sessionsHeld: sessionsHeld(ctx, s) }),
      ],
      head: [
        "№",
        tr("common.verify_view.student"),
        tr("common.teacher_reports_data.posescheno"),
        tr("common.teacher_reports_data.propuscheno"),
        tr("common.teacher_reports_data.ne_otmecheno"),
        tr("common.teacher_reports_data.poseschaemost"),
      ],
      rows: rows.map((r, i) => [
        i + 1,
        r.name,
        r.attended,
        r.missed,
        r.notMarked,
        r.percent,
      ]),
      footer: [
        [
          null,
          tr("common.teacher_reports_data.itogo"),
          rows.reduce((a, r) => a + r.attended, 0),
          rows.reduce((a, r) => a + r.missed, 0),
          rows.reduce((a, r) => a + r.notMarked, 0),
          average(known(rows.map((r) => r.percent))),
        ],
      ],
      scoreColumns: [],
      // % считается от отмеченных: есть неотмеченные пары — проверить журнал
      warnCells: rows.flatMap((r, i) =>
        r.notMarked > 0 ? [[i, 5] as [number, number]] : [],
      ),
      fileParts: [tr("common.teacher_reports_data.poseschaemost_2"), s.group, subject],
    };
  }
  const all = scope.group === "all";
  const rows = sessionSummary(ctx, scopesOf(ctx, scope.group));
  const avgOf = (pick: (r: SessionRow) => number | null) =>
    average(known(rows.map(pick)));
  // Посещаемость в «Итого» — только по группам с отметками
  const groups = new Set(rows.map((r) => r.group));
  const withData = new Set(
    rows.filter((r) => r.attendance !== null).map((r) => r.group),
  );
  const totalAttendance = avgOf((r) => r.attendance);
  const groupsWord =
    pluralForm(
      groups.size,
      tr("common.teacher_reports_data.gruppy"),
      tr("common.admin_import.grupp"),
      tr("common.admin_import.grupp"),
    );
  return {
    title: tr("common.teacher_reports_data.itogovyy_otchet_sessii"),
    meta: [
      all ? tr("common.teacher_reports_data.gruppy_vse") : tr("common.teacher_reports_data.gruppa", { group: scope.group }),
      tr("common.teacher_reports_data.discipliny_vse_kotorye_vy_vedete"),
      tr("common.teacher_reports_data.period", { semesterPeriod: semesterPeriod() }),
    ],
    head: [
      "Группа",
      "Дисциплина",
      tr("common.teacher_reports_data.studentov_s_itogom"),
      tr("common.teacher_reports_data.sredniy_ball"),
      tr("common.teacher_reports_data.uspevaemost"),
      tr("common.teacher_reports_data.kachestvo"),
      tr("common.teacher_reports_data.poseschaemost"),
    ],
    rows: rows.map((r) => [
      r.group,
      r.subject,
      r.students,
      r.avg,
      r.passRate,
      r.quality,
      r.attendance ?? "—",
    ]),
    footer: [
      [
        tr("common.teacher_reports_data.itogo"),
        null,
        rows.reduce((a, r) => a + r.students, 0),
        avgOf((r) => r.avg),
        avgOf((r) => r.passRate),
        avgOf((r) => r.quality),
        totalAttendance === null
          ? "—"
          : withData.size < groups.size
            ? tr("common.teacher_reports_data.po_iz", { totalAttendance, size: withData.size, size2: groups.size, groupsWord: valueLabel(groupsWord) })
            : totalAttendance,
      ],
    ],
    scoreColumns: [3],
    warnCells: [],
    fileParts: [tr("common.teacher_reports_data.itogi_sessii"), all ? tr("common.teacher_reports_data.vse_gruppy") : scope.group],
  };
}

/** Результаты теста: все студенты группы, несдавшие — «не сдавал». */
export function testReport(db: Database, testId: string): ReportTable | null {
  const test = db.tests.find((t) => t.id === testId);
  if (!test) return null;
  const results = db.testResults.filter((r) => r.testId === testId);
  const byStudent = new Map(results.map((r) => [r.studentId, r]));
  // Сдавшие, но уже не в группе (перевод, архив), тоже в отчёте
  const roster = groupRoster(db, test.group);
  const rosterIds = new Set(roster.map((s) => s.id));
  const students = [
    ...roster,
    ...db.students.filter((s) => byStudent.has(s.id) && !rosterIds.has(s.id)),
  ];
  const subject = subjectName(db, test.subjectId);
  const questions = db.testQuestions.filter((q) => q.testId === testId).length;
  const scores = results.map((r) => r.score);
  return {
    title: tr("common.teacher_reports_data.rezultaty_testa", { title: test.title }),
    meta: [
      tr("common.teacher_reports_data.gruppa", { group: test.group }),
      tr("common.teacher_reports_data.disciplina", { subject }),
      tr("common.teacher_reports_data.data_testa_limit_min_voprosov", { formatDateTime: formatDateTime(test.startedAt), timeLimit: test.timeLimit, questions }),
    ],
    head: ["№", tr("common.verify_view.student"), tr("common.teacher_reports_data.ball"), tr("common.teacher_reports_data.verno"), tr("common.teacher_reports_data.vremya_sdachi"), tr("common.teacher_reports_data.vremya_vyshlo")],
    rows: students.map((s, i) => {
      const r = byStudent.get(s.id);
      return r
        ? [
            i + 1,
            s.name,
            r.score,
            tr("common.teacher_reports_data.iz", { correct: r.correct, total: r.total }),
            formatDateTime(r.submittedAt),
            r.timedOut ? tr("common.teacher_reports_data.da") : tr("common.teacher_reports_data.net"),
          ]
        : [i + 1, s.name, null, tr("common.teacher_reports_data.ne_sdaval"), null, null];
    }),
    footer: [
      [null, tr("common.teacher_reports_data.sredniy_ball"), average(scores)],
      [null, tr("common.teacher_reports_data.sdali"), tr("common.teacher_reports_data.iz_2", { count: results.length, count2: students.length })],
      [null, tr("common.teacher_reports_data.vremya_vyshlo"), results.filter((r) => r.timedOut).length],
    ],
    scoreColumns: [2],
    warnCells: [],
    fileParts: [tr("common.teacher_reports_data.test"), test.group, subject, test.title],
  };
}
