/**
 * Проверка seed.sql: применяет миграции + seed к Postgres в памяти (PGlite)
 * и сверяет итоги, посчитанные базой, с тем, что считает приложение.
 * Плюс сценарии кабинетов под ролями (RLS): привязка учётных записей,
 * отметка преподавателя видна студенту, тесты, политики Storage.
 *
 *   npm run db:verify-seed
 *
 * PGlite — dev-зависимость только для этой проверки; настоящий Supabase не нужен.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";
import { supabaseLikePglite, SUPABASE_DIR } from "./support/pglite-supabase";
import { withoutNewSchema } from "./support/seed-blocks";
import { GRADE_TERM_CLOSED } from "../lib/data/api";
import {
  analyticsBase,
  analyticsKpis,
  attendanceCode,
  curriculumCopyPlan,
  NO_SPECIALTY,
  studentResults,
  studentSummaries,
  teacherActivity,
  weeklyAttendance,
  DEFAULT_INSTITUTION,
  editableTerms,
  GRADE_GRACE_DAYS,
  sameTerm,
  type Term,
  institutionError,
  groupCodeError,
  groupSpecialty,
  normalizeGroupCode,
  weightedFinal,
  attendancePercent,
  gradeFinal,
  gradeScale,
  studentGpa,
  addDays,
  isoDate,
  lessonConflictDetails,
  nextStudentId,
  nextTeacherId,
  slots,
  studentAttendance,
  weekdayIndex,
  type Lesson,
  type LessonInput,
  type Notification,
} from "../lib/data";
import { assignIds, codeError, normalizeCode } from "../lib/data/codes";
import { parseTable, validateStudents } from "../lib/data/import";
import {
  clearGroupPayload,
  planSchedule,
  scheduleExportRows,
  schedulePayload,
  type ScheduleImportPayload,
} from "../lib/data/schedule-import";
import { createSeed, SEED_TERM } from "../lib/data/seed";
import { buildWorkbook, readXlsx } from "../lib/xlsx";
import { demoUuid } from "../lib/data/seed-modules";
import {
  activityText,
  COLUMNS,
  mapActivity,
  mapCurriculum,
  mapGrade,
  mapDatabase,
  mapGroup,
  mapRoom,
  scheduleImportArgs,
  type AuditRow,
  type GradeRow,
  type Rows,
} from "../lib/data/supabase-map";

/** Учреждение №1 (миграция 20261025120000_institutions). */
const FIRST_INSTITUTION = "00000000-0000-4000-8000-000000000001";

/** Ключ Rows → таблица, где имена расходятся. */
const TABLE_OF: Partial<Record<keyof Rows, string>> = {
  teacherSubjects: "teacher_subjects",
  studentPrivate: "student_private",
  studentFunding: "student_funding",
  teacherPrivate: "teacher_private",
  testQuestions: "test_questions",
  testKeys: "test_question_keys",
  testResults: "test_results",
  deanRequests: "dean_requests",
  moduleVideos: "module_videos",
  institution: "institution_settings",
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase");
const results: string[] = [];
let failed = 0;
function check(name: string, ok: boolean, extra = "") {
  if (!ok) failed++;
  results.push(
    `${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  — ${extra}` : ""}`,
  );
}

/** Подменить «сегодня» семестров ведомости (public.term_today(), Алматы). */
function setTermToday(db: PGlite, date: string) {
  return db.exec(`create or replace function public.term_today()
    returns date language sql stable set search_path = ''
    as $$ select '${date}'::date $$`);
}

async function main() {
  const pg = await supabaseLikePglite();
  // Сессии проверок — как вход с пройденной 2FA (aal2): админу и
  // разработчику без неё база закрыта (mfa_ok())
  await pg.exec(
    `select set_config('request.jwt.claims', '{"aal": "aal2"}', false)`,
  );
  const seedSql = readFileSync(join(root, "seed.sql"), "utf8");
  await pg.exec(seedSql);
  check("seed.sql применяется к чистой базе после миграций", true);
  // «Сегодня» для семестров ведомости — внутри 1-го семестра демо-данных
  // (SEED_TERM): иначе после его окончания преподавателю закроется запись
  await setTermToday(pg, "2026-10-15");
  // Записи от postgres (как в SQL Editor) — в учреждение №1
  await pg.exec(
    `select set_config('blk.institution', '${FIRST_INSTITUTION}', false)`,
  );

  const app = createSeed();
  const one = async <T>(sql: string) => (await pg.query<T>(sql)).rows[0];

  /**
   * Строки базы колонками COLUMNS — как их читает Supabase-реализация DataApi
   * (под текущей ролью: от postgres — всё, под authenticated — что видно по RLS).
   */
  async function readRows(): Promise<Rows> {
    const out = {} as Record<string, unknown[]>;
    for (const k of Object.keys(COLUMNS) as (keyof Rows)[]) {
      if (k === "audit") continue;
      const table = TABLE_OF[k] ?? k;
      const res = await pg.query(`select ${COLUMNS[k]} from public.${table}`);
      // PGlite отдаёт date/timestamptz как Date, PostgREST — строками
      out[k] = res.rows.map((r) =>
        Object.fromEntries(
          Object.entries(r as object).map(([key, v]) => [
            key,
            v instanceof Date
              ? /^(date|semester[12]_(start|end))$/.test(key)
                ? v.toISOString().slice(0, 10)
                : v.toISOString()
              : v,
          ]),
        ),
      );
    }
    out.audit = [];
    return out as unknown as Rows;
  }

  /** Снимок, который видит пользователь uid (RLS), — как в кабинете. */
  async function rowsAs(uid: string): Promise<Rows> {
    await pg.exec(
      `select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`,
    );
    try {
      return await readRows();
    } finally {
      await pg.exec(
        "reset role; select set_config('request.jwt.claim.sub', '', false);",
      );
    }
  }

  // 1. Объёмы совпадают с приложением
  const counts = await one<Record<string, number>>(`
  select (select count(*) from public.groups)::int as groups,
         (select count(*) from public.teachers)::int as teachers,
         (select count(*) from public.students)::int as students,
         (select count(*) from public.lessons)::int as lessons,
         (select count(*) from public.grades)::int as grades,
         (select count(*) from public.attendance)::int as attendance`);
  check(
    "объёмы совпадают с приложением",
    counts.groups === app.groups.length &&
      counts.teachers === app.teachers.length &&
      counts.students === app.students.length &&
      counts.lessons === app.lessons.length &&
      counts.grades === app.grades.length &&
      counts.attendance === app.attendance.length,
    JSON.stringify(counts),
  );

  // 2. Итог по каждой оценке: generated column в БД = finalScore() в приложении
  const dbFinals = (
    await pg.query<{ student_id: string; subject_id: string; final: number }>(
      "select student_id, subject_id, final from public.grades",
    )
  ).rows;
  const mismatch = dbFinals.filter((r) => {
    const g = app.grades.find(
      (x) => x.studentId === r.student_id && x.subjectId === r.subject_id,
    )!;
    return gradeFinal(g) !== r.final;
  });
  check(
    `итоговые баллы БД = finalScore() (${dbFinals.length} оценок)`,
    mismatch.length === 0,
    mismatch
      .slice(0, 3)
      .map((m) => m.student_id + "×" + m.subject_id)
      .join(", "),
  );

  // 3. GPA Данияра, посчитанный SQL по той же шкале gradeScale()
  const scaleCase = `case ${gradeScale()
    .map((r) => `when g.final >= ${r.min} then ${r.points}`)
    .join(" ")} end`;
  const gpa = await one<{ gpa: string }>(`
  select round(sum((${scaleCase}) * s.credits) / sum(s.credits), 2)::text as gpa
  from public.grades g join public.subjects s on s.id = g.subject_id
  where g.student_id = 'ST-24002'`);
  const appGpa = studentGpa(app, "ST-24002", SEED_TERM)!.toFixed(2);
  check(
    "GPA Данияра в БД = в приложении",
    gpa.gpa === appGpa,
    `БД ${gpa.gpa}, приложение ${appGpa}`,
  );

  // 4. Посещаемость Данияра
  const att = await one<{ attended: number; total: number }>(`
  select count(*) filter (where present)::int as attended, count(*)::int as total
  from public.attendance where student_id = 'ST-24002'`);
  check(
    "посещаемость Данияра в БД = в приложении (92%)",
    attendancePercent(att.attended, att.total) === 92,
    `${att.attended}/${att.total}`,
  );

  // Аудит — до того, как тест сам начнёт менять данные
  const audit = await one<{ n: number }>(
    "select count(*)::int as n from public.audit_log where actor_id is null and table_name <> 'profiles'",
  );
  check("seed не оставляет записей в audit_log", audit.n === 0, `${audit.n}`);

  // 4б. Supabase-реализация DataApi читает базу теми же колонками (COLUMNS)
  // и должна получить то же, что приложение видит в localStorage
  const rows = await readRows();
  const mapped = mapDatabase(rows);
  const byId = <T extends { id: string }>(list: T[]) =>
    JSON.stringify([...list].sort((a, b) => a.id.localeCompare(b.id)));
  const diffStudents = app.students.filter((s) => {
    const m = mapped.students.find((x) => x.id === s.id);
    return JSON.stringify(m) !== JSON.stringify(s);
  });
  check(
    "настройки учреждения: значения по умолчанию в БД = DEFAULT_INSTITUTION (как прежние константы)",
    JSON.stringify({ ...mapped.institution, updatedAt: null }) ===
      JSON.stringify(DEFAULT_INSTITUTION),
    JSON.stringify(mapped.institution),
  );
  check(
    "маппинг: студенты из БД = студенты приложения",
    diffStudents.length === 0,
    diffStudents.map((s) => s.id).join(", "),
  );
  check(
    "маппинг: преподаватели, кафедры, специальности, группы, аудитории, дисциплины совпадают",
    byId(mapped.teachers) === byId(app.teachers) &&
      JSON.stringify(mapped.departments) === JSON.stringify(app.departments) &&
      JSON.stringify(mapped.specialties) === JSON.stringify(app.specialties) &&
      byId(mapped.groups) === byId(app.groups) &&
      byId(mapped.rooms) === byId(app.rooms) &&
      byId(mapped.subjects) === byId(app.subjects),
  );
  const lessonKey = (l: Omit<Lesson, "id">) =>
    [l.day, l.slot, l.group, l.subjectId, l.teacherId, l.roomId, l.type].join(
      "|",
    );
  check(
    "маппинг: расписание совпадает (кроме id → uuid)",
    JSON.stringify(mapped.lessons.map(lessonKey).sort()) ===
      JSON.stringify(app.lessons.map(lessonKey).sort()),
  );
  const mappedGpa = studentGpa(mapped, "ST-24002", SEED_TERM)!.toFixed(2);
  const mappedAtt = studentAttendance(mapped, "ST-24002");
  check(
    "маппинг: GPA и посещаемость Данияра по данным из БД",
    mappedGpa === appGpa && mappedAtt.attended === 63 && mappedAtt.total === 68,
    `GPA ${mappedGpa}, ${mappedAtt.attended}/${mappedAtt.total}`,
  );

  // Аналитика: те же итоги и посещаемость, что в кабинете студента
  {
    const today = mapped.attendance
      .map((r) => r.date)
      .sort()
      .at(-1)!;
    const filter = {
      semester: 1 as const,
      period: "semester" as const,
      group: "all",
      subjectId: "all",
    };
    const base = analyticsBase(mapped, filter, today);
    const own = base.pairs.filter((p) => p.studentId === "ST-24002");
    const results = studentResults(mapped, "ST-24002", SEED_TERM);
    const sameFinals = results.every(
      (r) => own.find((p) => p.subjectId === r.subjectId)?.final === r.final,
    );
    const summaries = studentSummaries(base, "final");
    const daniyar = summaries.find((s) => s.student.id === "ST-24002")!;
    const kpis = analyticsKpis(base, summaries, "current");
    const weekly = weeklyAttendance(mapped, base);
    const weeklyTotal = weekly.reduce((a, w) => a + w.total, 0);
    const summaryTotal = summaries.reduce((a, s) => a + s.total, 0);
    const teachers = teacherActivity(
      mapped,
      filter,
      base,
      new Date(`${today}T23:59:00+05:00`),
    );
    const pct = (v: number | null) => v === null || (v >= 0 && v <= 100);
    check(
      "аналитика: пары студента = дисциплины кабинета, итоги и посещаемость совпадают; недели = сумма отметок; проценты 0–100",
      own.length === results.length &&
        sameFinals &&
        daniyar.attended === mappedAtt.attended &&
        daniyar.total === mappedAtt.total &&
        weeklyTotal === summaryTotal &&
        summaryTotal > 0 &&
        [kpis.passRate, kpis.quality, kpis.attendance, kpis.average].every(
          pct,
        ) &&
        kpis.average !== null &&
        teachers.length > 0 &&
        teachers.every((t) => pct(t.fill) && t.qr + t.manual === t.marked),
      `${daniyar.attended}/${daniyar.total} · недели ${weeklyTotal} / ${summaryTotal} · ${JSON.stringify(kpis)}`,
    );

    // Фильтр по специальности: студенты — только её групп, по всем
    // специальностям вместе — все; «без специальности» — никого (у всех есть)
    const bySpecialty = mapped.specialties.map((s) => {
      const b = analyticsBase(mapped, { ...filter, specialty: s.id }, today);
      return {
        groups: [...new Set(b.students.map((x) => x.group))].sort(),
        expected: mapped.groups
          .filter((g) => g.specialtyId === s.id)
          .map((g) => g.id)
          .filter((g) => base.students.some((x) => x.group === g))
          .sort(),
        students: b.students.length,
        teachers: teacherActivity(
          mapped,
          { ...filter, specialty: s.id },
          b,
          new Date(`${today}T23:59:00+05:00`),
        ).length,
      };
    });
    const none = analyticsBase(
      mapped,
      { ...filter, specialty: NO_SPECIALTY },
      today,
    );
    check(
      "аналитика: фильтр по специальности — только её группы, вместе — все студенты, без специальности — никого",
      bySpecialty.every(
        (x) => JSON.stringify(x.groups) === JSON.stringify(x.expected),
      ) &&
        bySpecialty.reduce((a, x) => a + x.students, 0) ===
          base.students.length &&
        bySpecialty.some((x) => x.students > 0 && x.teachers > 0) &&
        none.students.length === 0,
      JSON.stringify(bySpecialty),
    );
  }
  const notifKey = (n: Notification) =>
    [n.title, n.type, n.recipient, n.status, Date.parse(n.createdAt)].join("|");
  check(
    "маппинг: история рассылок совпадает",
    JSON.stringify(mapped.notifications.map(notifKey).sort()) ===
      JSON.stringify(app.notifications.map(notifKey).sort()),
    `${mapped.notifications.length} рассылок`,
  );

  // 5. Один и тот же человек у преподавателя и в админке — проверяем через RLS
  const teacherUid = "00000000-0000-0000-0000-000000000001";
  await pg.exec(`
  insert into auth.users (id, email) values ('${teacherUid}', 'b.sarsenbaev@blk.edu');
  update public.profiles set role = 'teacher', institution_id = '${FIRST_INSTITUTION}' where id = '${teacherUid}';
  update public.teachers set profile_id = '${teacherUid}' where id = 'T-001';
  select set_config('request.jwt.claim.sub', '${teacherUid}', false);
  set role authenticated;
`);
  const visible = (
    await pg.query<{ id: string }>("select id from public.students order by id")
  ).rows.map((r) => r.id);
  await pg.exec("reset role");
  // Все студенты групп из общего списка, включая отчисленных: их карточки и оценки
  // остаются в истории группы (в журнал они не попадают — там только активные)
  const expected = app.students
    .filter((st) => st.group === "CS-2401" || st.group === "SE-2402")
    .map((st) => st.id)
    .sort();
  check(
    "преподаватель T-001 через RLS видит ровно студентов своих групп из общего списка",
    JSON.stringify(visible) === JSON.stringify(expected),
    `${visible.length} студентов`,
  );

  // 6. Служебное
  try {
    await pg.exec(seedSql);
    check("повторный запуск seed на непустой базе блокируется", false);
  } catch (e) {
    // seed.sql упал внутри своей транзакции — закрываем её
    await pg.exec("rollback");
    check(
      "повторный запуск seed на непустой базе блокируется",
      /пустую базу/.test(String(e)),
    );
  }

  // 7. Модули кабинетов: объёмы и маппинг
  const moduleCounts = async () =>
    one<Record<string, number>>(`
    select (select count(*) from public.materials)::int as materials,
           (select count(*) from public.assignments)::int as assignments,
           (select count(*) from public.submissions)::int as submissions,
           (select count(*) from public.tests)::int as tests,
           (select count(*) from public.test_questions)::int as "testQuestions",
           (select count(*) from public.test_results)::int as "testResults",
           (select count(*) from public.dean_requests)::int as "deanRequests",
           (select count(*) from public.notifications)::int as notifications`);
  const expectedModules = {
    materials: app.materials.length,
    assignments: app.assignments.length,
    submissions: app.submissions.length,
    tests: app.tests.length,
    testQuestions: app.testQuestions.length,
    testResults: app.testResults.length,
    deanRequests: app.deanRequests.length,
    notifications: app.notifications.length,
  };
  const seeded = await moduleCounts();
  check(
    "кабинеты: объёмы модулей совпадают с приложением",
    JSON.stringify(seeded) === JSON.stringify(expectedModules),
    JSON.stringify(seeded),
  );

  // Время — по моменту, ключи объектов — по алфавиту (jsonb их сортирует)
  const stable = (v: unknown): string =>
    JSON.stringify(v, (_, x) =>
      typeof x === "string" && /^\d{4}-\d\d-\d\dT/.test(x)
        ? Date.parse(x)
        : x && typeof x === "object" && !Array.isArray(x)
          ? Object.fromEntries(
              Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
            )
          : x,
    );
  const same = <T extends { id: string }>(a: T[], b: T[]) =>
    stable([...a].sort((x, y) => x.id.localeCompare(y.id))) ===
    stable([...b].sort((x, y) => x.id.localeCompare(y.id)));
  const keyOf = (k: { questionId: string }) => k.questionId;
  check(
    "маппинг: модули, видео, материалы, задания, сдачи, тесты, вопросы, результаты, справки",
    same(mapped.modules, app.modules) &&
      same(mapped.moduleVideos, app.moduleVideos) &&
      same(mapped.materials, app.materials) &&
      same(mapped.assignments, app.assignments) &&
      same(mapped.submissions, app.submissions) &&
      same(mapped.tests, app.tests) &&
      same(mapped.testQuestions, app.testQuestions) &&
      same(mapped.testResults, app.testResults) &&
      same(mapped.deanRequests, app.deanRequests) &&
      stable(mapped.testKeys.map(keyOf).sort()) ===
        stable(app.testKeys.map(keyOf).sort()),
  );

  // 8. seed_modules.sql — для базы, залитой прежним seed.sql (без модулей)
  await pg.exec(`
    delete from public.test_results; delete from public.test_question_keys;
    delete from public.test_questions; delete from public.tests;
    delete from public.submissions; delete from public.assignments;
    delete from public.materials; delete from public.dean_requests;
    delete from public.notifications; delete from public.modules;`);
  const modulesSql = readFileSync(join(root, "seed_modules.sql"), "utf8");
  await pg.exec(modulesSql);
  check(
    "seed_modules.sql дополняет базу со старым seed теми же данными",
    JSON.stringify(await moduleCounts()) === JSON.stringify(expectedModules),
  );
  try {
    await pg.exec(modulesSql);
    check("повторный seed_modules.sql блокируется", false);
  } catch (e) {
    await pg.exec("rollback");
    check(
      "повторный seed_modules.sql блокируется",
      /уже заполнены/.test(String(e)),
    );
  }

  // 9. Сценарии кабинетов под ролями
  async function asUser<T>(uid: string, sql: string) {
    await pg.exec(
      `select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`,
    );
    try {
      // exec — чтобы можно было передать несколько команд; строки последней
      const out = await pg.exec(sql);
      return (out.at(-1)?.rows ?? []) as T[];
    } finally {
      await pg.exec(
        "reset role; select set_config('request.jwt.claim.sub', '', false);",
      );
    }
  }
  async function denied(uid: string, sql: string) {
    try {
      await asUser(uid, sql);
      return false;
    } catch {
      return true;
    }
  }

  // Дальше — как сервис Auth (без пользователя), пока не задано asUser()
  await pg.exec("select set_config('request.jwt.claim.sub', '', false)");

  // Привязка по email: только после подтверждения
  const studentUid = "00000000-0000-0000-0000-000000000002";
  const bekovaUid = "00000000-0000-0000-0000-000000000003";
  await pg.exec(
    `insert into auth.users (id, email) values ('${studentUid}', 'D.Seitkazy@blk.edu')`,
  );
  const before = await one<{ profile_id: string | null }>(
    "select profile_id from public.students where id = 'ST-24002'",
  );
  await pg.exec(
    `update auth.users set email_confirmed_at = now() where id = '${studentUid}'`,
  );
  await pg.exec(
    `insert into auth.users (id, email, email_confirmed_at) values ('${bekovaUid}', 'a.bekova@blk.edu', now())`,
  );
  const linked = await one<{ s: string; t: string; sr: string; tr: string }>(`
    select (select profile_id::text from public.students where id = 'ST-24002') as s,
           (select profile_id::text from public.teachers where id = 'T-007') as t,
           (select role::text from public.profiles where id = '${studentUid}') as sr,
           (select role::text from public.profiles where id = '${bekovaUid}') as tr`);
  check(
    "учётная запись привязывается по email только после подтверждения",
    before.profile_id === null &&
      linked.s === studentUid &&
      linked.sr === "student" &&
      linked.t === bekovaUid &&
      linked.tr === "teacher",
    `студент ${linked.sr}, Бекова ${linked.tr}`,
  );
  check(
    "link_person нельзя вызвать как RPC",
    await denied(
      studentUid,
      `select public.link_person('${studentUid}', 'b.sarsenbaev@blk.edu')`,
    ),
  );

  // Отметка преподавателя сразу видна студенту (то же чтение, что у Realtime)
  const lessonT1 = app.lessons.filter(
    (l) => l.teacherId === "T-001" && l.group === "CS-2401",
  );
  let markDate = "";
  let markLesson = "";
  for (let back = 0; back < 7 && !markDate; back++) {
    const d = addDays(new Date(), -back);
    const l = lessonT1.find((x) => x.day === weekdayIndex(d));
    if (l) {
      markDate = isoDate(d);
      markLesson = l.id.startsWith("L-")
        ? `10000000-0000-4000-8000-${l.id.replace(/\D/g, "").padStart(12, "0")}`
        : l.id;
    }
  }
  await asUser(
    teacherUid,
    `delete from public.attendance where lesson_id = '${markLesson}' and date = '${markDate}';
     insert into public.attendance (lesson_id, date, student_id, present, score, marked_by)
     values ('${markLesson}', '${markDate}', 'ST-24002', true, 87, '${teacherUid}')`,
  );
  const seen = await asUser<{ present: boolean; score: number }>(
    studentUid,
    `select present, score from public.attendance
     where lesson_id = '${markLesson}' and date = '${markDate}' and student_id = 'ST-24002'`,
  );
  const foreign = await asUser<{ n: number }>(
    studentUid,
    "select count(*)::int as n from public.attendance where student_id <> 'ST-24002'",
  );
  check(
    "отметка и оценка преподавателя видны студенту, чужие отметки — нет",
    seen[0]?.present === true && seen[0]?.score === 87 && foreign[0].n === 0,
    `${markDate}: ${JSON.stringify(seen[0])}`,
  );

  // Проверка работы преподавателем → оценка у студента; подделать её нельзя
  const lab3 = demoUuid(3, 1);
  const reviewed = await asUser(
    teacherUid,
    `update public.submissions set status = 'graded', grade = 91, feedback = 'Хорошо',
       reviewed_by = '${teacherUid}', reviewed_at = now()
     where assignment_id = '${lab3}' and student_id = 'ST-24002' returning id`,
  );
  await asUser(
    studentUid,
    `update public.submissions set grade = 100
     where assignment_id = '${lab3}' and student_id = 'ST-24002'`,
  ).catch(() => {});
  const graded = await asUser<{ status: string; grade: number }>(
    studentUid,
    `select status, grade from public.submissions
     where assignment_id = '${lab3}' and student_id = 'ST-24002'`,
  );
  check(
    "оценка за работу видна студенту, изменить её студент не может",
    reviewed.length === 1 &&
      graded[0]?.status === "graded" &&
      graded[0]?.grade === 91,
    JSON.stringify(graded[0]),
  );

  // Тест: ключи скрыты до сдачи, балл считает сервер
  const philosophy = app.tests.find((t) => t.subjectId === "philosophy")!;
  const reviewBefore = await asUser(
    studentUid,
    `select * from public.test_review('${philosophy.id}')`,
  );
  const keysDirect = await asUser<{ n: number }>(
    studentUid,
    "select count(*)::int as n from public.test_question_keys",
  );
  const allRight = Object.fromEntries(
    app.testQuestions
      .filter((q) => q.testId === philosophy.id)
      .map((q) => [
        q.id,
        app.testKeys.find((k) => k.questionId === q.id)!.correct,
      ]),
  );
  const notStarted = await denied(
    studentUid,
    `select public.submit_test('${philosophy.id}', '${JSON.stringify(allRight)}'::jsonb, false)`,
  );
  const attemptBefore = await asUser<{ r: unknown }>(
    studentUid,
    `select public.test_attempt('${philosophy.id}') as r`,
  );
  const started = await asUser<{ r: { remaining_sec: number } }>(
    studentUid,
    `select public.start_test('${philosophy.id}') as r`,
  );
  await pg.exec(
    `update public.test_attempts set started_at = now() - interval '2 minutes'
      where test_id = '${philosophy.id}'`,
  );
  const attemptAfter = await asUser<{ r: { remaining_sec: number } | null }>(
    studentUid,
    `select public.test_attempt('${philosophy.id}') as r`,
  );
  const attemptOther = await asUser<{ r: unknown }>(
    teacherUid,
    `select public.test_attempt('${philosophy.id}') as r`,
  );
  check(
    "test_attempt: не начат — null; начат — остаток по часам сервера; не студенту — null",
    attemptBefore[0]?.r === null &&
      Math.abs(
        (attemptAfter[0]?.r?.remaining_sec ?? 0) -
          (philosophy.timeLimit * 60 - 120),
      ) <= 2 &&
      attemptOther[0]?.r === null,
    `до ${JSON.stringify(attemptBefore[0]?.r)}, после ${JSON.stringify(attemptAfter[0]?.r)}, преподаватель ${JSON.stringify(attemptOther[0]?.r)}`,
  );
  const submitted = await asUser<{ score: number; correct_count: number }>(
    studentUid,
    `select score, correct_count from public.submit_test('${philosophy.id}', '${JSON.stringify(allRight)}'::jsonb, false)`,
  );
  type ReviewRow = {
    question_id: string;
    question_text: string;
    question_options: string[];
    answer: number[] | null;
    correct_options: number[] | null;
  };
  const reviewActive = await asUser<ReviewRow>(
    studentUid,
    `select * from public.test_review('${philosophy.id}')`,
  );
  await pg.exec(
    `update public.tests set status = 'finished' where id = '${philosophy.id}'`,
  );
  const reviewAfter = await asUser<ReviewRow>(
    studentUid,
    `select * from public.test_review('${philosophy.id}')`,
  );
  // Напрямую вопросы завершённого теста студенту не видны — только через test_review
  const questionsDirect = await asUser<{ n: number }>(
    studentUid,
    `select count(*)::int as n from public.test_questions where test_id = '${philosophy.id}'`,
  );
  await pg.exec(
    `update public.tests set status = 'active' where id = '${philosophy.id}'`,
  );
  const total = Object.keys(allRight).length;
  const sameAnswers = (rows: ReviewRow[]) =>
    rows.every(
      (r) =>
        r.question_text.length > 0 &&
        r.question_options.length >= 2 &&
        JSON.stringify(r.answer) ===
          JSON.stringify([...allRight[r.question_id]].sort((a, b) => a - b)),
    );
  check(
    "тест: сдать — только после start_test; разбор — вопросы и ответ студента, ключи — после завершения теста; балл считает сервер",
    reviewBefore.length === 0 &&
      keysDirect[0].n === 0 &&
      notStarted &&
      started[0]?.r.remaining_sec === philosophy.timeLimit * 60 &&
      submitted[0]?.score === 100 &&
      reviewActive.length === total &&
      reviewActive.every((r) => r.correct_options === null) &&
      sameAnswers(reviewActive) &&
      reviewAfter.length === total &&
      reviewAfter.every((r) => r.correct_options?.length) &&
      sameAnswers(reviewAfter) &&
      questionsDirect[0].n === 0,
    `без старта запрещено ${notStarted}, осталось ${started[0]?.r.remaining_sec} с, до ${reviewBefore.length}, активен ${reviewActive.length} (ключей ${reviewActive.filter((r) => r.correct_options).length}), завершён ${reviewAfter.length} (ключей ${reviewAfter.filter((r) => r.correct_options).length}), вопросов напрямую после завершения ${questionsDirect[0].n}, балл ${submitted[0]?.score}`,
  );

  // Лимит времени: позже лимита + 30 с ответы не засчитываются
  {
    const late = await one<{ t: string; q: string }>(`
      with t as (
        insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
        values ('Лимит', '${philosophy.subjectId}', 'CS-2401', '${philosophy.teacherId}', 5, 'active', now())
        returning id
      ), q as (
        insert into public.test_questions (test_id, position, text, options)
        select id, 1, '2 + 2?', '["3", "4"]' from t
        returning id
      ), k as (
        insert into public.test_question_keys (question_id, correct_options)
        select id, '{1}' from q
      )
      select (select id::text from t) as t, (select id::text from q) as q`);
    await asUser(studentUid, `select public.start_test('${late.t}')`);
    await pg.exec(
      `update public.test_attempts
          set started_at = now() - interval '5 minutes 31 seconds'
        where test_id = '${late.t}'`,
    );
    const result = await asUser<{ score: number; timed_out: boolean }>(
      studentUid,
      `select score, timed_out from public.submit_test('${late.t}', '{"${late.q}": [1]}'::jsonb, false)`,
    );
    await pg.exec(`delete from public.tests where id = '${late.t}'`);
    check(
      "тест: сдача позже лимита + 30 с — балл 0, «время вышло»",
      result[0]?.score === 0 && result[0]?.timed_out === true,
      JSON.stringify(result[0]),
    );
  }
  check(
    "тест нельзя сдать повторно",
    await denied(
      studentUid,
      `select public.submit_test('${philosophy.id}', '{}'::jsonb, false)`,
    ),
  );

  const questionsJson = JSON.stringify([
    { text: "2 + 2?", options: ["3", "4"], correct: [1] },
  ]);
  const published = await asUser<{ id: string }>(
    teacherUid,
    `select public.publish_test('Квиз', 'algo', 'SE-2402', 10::smallint, '${questionsJson}'::jsonb) as id`,
  );
  const publishedRows = await one<{ status: string; q: number; k: number }>(`
    select t.status::text as status,
           (select count(*)::int from public.test_questions where test_id = t.id) as q,
           (select count(*)::int from public.test_question_keys k
              join public.test_questions q on q.id = k.question_id where q.test_id = t.id) as k
    from public.tests t where t.id = '${published[0].id}'`);
  check(
    "publish_test: тест, вопросы и ключи одной транзакцией",
    publishedRows.status === "active" &&
      publishedRows.q === 1 &&
      publishedRows.k === 1,
  );
  check(
    "publish_test: чужую дисциплину опубликовать нельзя",
    await denied(
      teacherUid,
      `select public.publish_test('X', 'philosophy', 'CS-2401', 10::smallint, '${questionsJson}'::jsonb)`,
    ),
  );

  // Черновики тестов: студент их не видит, публикует только автор
  {
    const draftSql = (id: string | null, questions: string) =>
      `select public.save_test_draft(${id ? `'${id}'` : "null"}, 'Черновик', 'algo', 'CS-2401', 15::smallint, '${questions}'::jsonb) as id`;
    const [{ id: draftId }] = await asUser<{ id: string }>(
      teacherUid,
      draftSql(null, questionsJson),
    );
    const two = JSON.stringify([
      { text: "1 + 1?", options: ["2", "3", "4"], correct: [0] },
      { text: "3 + 3?", options: ["5", "6"], correct: [1] },
    ]);
    await asUser(teacherUid, draftSql(draftId, two));
    const saved = await one<{ status: string; q: number; k: number }>(`
      select t.status::text as status,
             (select count(*)::int from public.test_questions where test_id = t.id) as q,
             (select count(*)::int from public.test_question_keys k
                join public.test_questions q on q.id = k.question_id where q.test_id = t.id) as k
      from public.tests t where t.id = '${draftId}'`);
    check(
      "save_test_draft: черновик, повторное сохранение заменяет вопросы и ключи",
      saved.status === "draft" && saved.q === 2 && saved.k === 2,
      JSON.stringify(saved),
    );
    const studentSees = async () =>
      (
        await asUser<{ t: number; q: number }>(
          studentUid,
          `select (select count(*)::int from public.tests where id = '${draftId}') as t,
                  (select count(*)::int from public.test_questions where test_id = '${draftId}') as q`,
        )
      )[0];
    const hidden = await studentSees();
    check(
      "черновик теста студенту не виден и не начинается",
      hidden.t === 0 &&
        hidden.q === 0 &&
        (await denied(studentUid, `select public.start_test('${draftId}')`)),
      JSON.stringify(hidden),
    );
    check(
      "save_test_draft: ключ вне вариантов и чужая дисциплина отклоняются, студенту — нельзя",
      (await denied(
        teacherUid,
        draftSql(
          null,
          JSON.stringify([{ text: "?", options: ["a", "b"], correct: [2] }]),
        ),
      )) &&
        (await denied(
          teacherUid,
          `select public.save_test_draft(null, 'X', 'philosophy', 'CS-2401', 10::smallint, '${questionsJson}'::jsonb)`,
        )) &&
        (await denied(studentUid, draftSql(null, questionsJson))),
    );
    await asUser(teacherUid, `select public.publish_test_draft('${draftId}')`);
    const live = await one<{ status: string; started: boolean }>(
      `select status::text as status, started_at is not null as started from public.tests where id = '${draftId}'`,
    );
    const visible = await studentSees();
    check(
      "publish_test_draft: черновик → активный, студент видит тест и вопросы",
      live.status === "active" &&
        live.started &&
        visible.t === 1 &&
        visible.q === 2,
      JSON.stringify({ live, visible }),
    );
    check(
      "опубликованный тест не переписать и не удалить как черновик",
      (await denied(teacherUid, draftSql(draftId, questionsJson))) &&
        (await denied(
          teacherUid,
          `select public.delete_test_draft('${draftId}')`,
        )) &&
        (await denied(
          teacherUid,
          `select public.publish_test_draft('${draftId}')`,
        )),
    );
    const [{ id: toDelete }] = await asUser<{ id: string }>(
      teacherUid,
      draftSql(null, questionsJson),
    );
    await asUser(teacherUid, `select public.delete_test_draft('${toDelete}')`);
    const left = await one<{ n: number }>(
      `select count(*)::int as n from public.tests where id = '${toDelete}'`,
    );
    check("delete_test_draft: свой черновик удаляется", left.n === 0);
    await pg.exec(`delete from public.tests where id = '${draftId}'`);
  }

  // Storage: папки по ролям
  await pg.exec(
    "insert into storage.buckets (id, name) values ('materials', 'materials'), ('submissions', 'submissions') on conflict do nothing",
  );
  const lab4 = demoUuid(3, 3);
  const recursion = demoUuid(3, 2);
  const ownPath = `${lab4}/ST-24002/solution.py`;
  const uploadOwn = !(await denied(
    studentUid,
    `insert into storage.objects (bucket_id, name) values ('submissions', '${ownPath}')`,
  ));
  const uploadForeign = await denied(
    studentUid,
    `insert into storage.objects (bucket_id, name) values ('submissions', '${lab4}/ST-24001/x.py')`,
  );
  const uploadOtherGroup = await denied(
    studentUid,
    `insert into storage.objects (bucket_id, name) values ('submissions', '${recursion}/ST-24002/x.py')`,
  );
  const teacherSees = async () =>
    (
      await asUser<{ n: number }>(
        teacherUid,
        `select count(*)::int as n from storage.objects where name = '${ownPath}'`,
      )
    )[0].n;
  const beforeSubmission = await teacherSees();
  await asUser(
    studentUid,
    `insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes)
     values ('${lab4}', 'ST-24002', 'solution.py', '${ownPath}', 120)`,
  );
  const afterSubmission = await teacherSees();
  check(
    "Storage: студент грузит только в свою папку своего задания; преподаватель видит файл после сдачи",
    uploadOwn &&
      uploadForeign &&
      uploadOtherGroup &&
      beforeSubmission === 0 &&
      afterSubmission === 1,
    `своя ${uploadOwn}, чужая запрещена ${uploadForeign}, другая группа запрещена ${uploadOtherGroup}, преподаватель ${beforeSubmission}→${afterSubmission}`,
  );

  const materialPath = `${FIRST_INSTITUTION}/T-001/lecture.pdf`;
  const materialOwn = !(await denied(
    teacherUid,
    `insert into storage.objects (bucket_id, name) values ('materials', '${materialPath}')`,
  ));
  const materialForeign = await denied(
    teacherUid,
    `insert into storage.objects (bucket_id, name) values ('materials', '${FIRST_INSTITUTION}/T-002/x.pdf')`,
  );
  const studentSees = async () =>
    (
      await asUser<{ n: number }>(
        studentUid,
        `select count(*)::int as n from storage.objects where name = '${materialPath}'`,
      )
    )[0].n;
  const hiddenBefore = await studentSees();
  await asUser(
    teacherUid,
    `insert into public.materials (teacher_id, group_id, category, name, storage_path, size_bytes)
     values ('T-001', 'CS-2401', 'lecture', 'Лекция.pdf', '${materialPath}', 1000)`,
  );
  check(
    "Storage: материалы — в папку преподавателя; студент видит файл своей группы",
    materialOwn &&
      materialForeign &&
      hiddenBefore === 0 &&
      (await studentSees()) === 1,
  );

  // Материал к заданию: группа и дисциплина — из задания, чужое задание нельзя
  const attached = await asUser<{ group_id: string; subject_id: string }>(
    teacherUid,
    `insert into public.materials (teacher_id, assignment_id, category, name, storage_path, size_bytes)
     values ('T-001', '${lab4}', 'lab', 'ТЗ_Лаб_04.pdf', 'T-001/tz4.pdf', 500)
     returning group_id, subject_id`,
  );
  const studentSeesTz = await asUser<{ n: number }>(
    studentUid,
    `select count(*)::int as n from public.materials where assignment_id = '${lab4}'`,
  );
  check(
    "материал к заданию: группа и дисциплина из задания, студент видит ТЗ, чужое задание — нельзя",
    attached[0]?.group_id === "CS-2401" &&
      attached[0]?.subject_id === "algo" &&
      studentSeesTz[0].n === 1 &&
      (await denied(
        teacherUid,
        `insert into public.materials (teacher_id, assignment_id, category, name, storage_path, size_bytes)
         values ('T-001', '${demoUuid(3, 4)}', 'lab', 'x.pdf', 'T-001/x.pdf', 1)`,
      )),
    JSON.stringify(attached[0]),
  );

  // Задания преподавателя: только свои группа × дисциплина, макс. балл
  const created = await asUser<{ id: string; max_score: number }>(
    teacherUid,
    `insert into public.assignments (subject_id, group_id, teacher_id, title, description, deadline, max_score)
     values ('algo', 'CS-2401', 'T-001', 'Лабораторная №5: графы', 'Условие', now() + interval '7 days', 10)
     returning id, max_score`,
  );
  const newTask = created[0]?.id;
  const studentSeesTask = await asUser<{ n: number }>(
    studentUid,
    `select count(*)::int as n from public.assignments where id = '${newTask}'`,
  );
  const foreignSubject = await denied(
    teacherUid,
    `insert into public.assignments (subject_id, group_id, teacher_id, title, deadline)
     values ('db', 'CS-2401', 'T-001', 'X', now() + interval '1 day')`,
  );
  const foreignTeacher = await denied(
    teacherUid,
    `insert into public.assignments (subject_id, group_id, teacher_id, title, deadline)
     values ('db', 'CS-2401', 'T-003', 'X', now() + interval '1 day')`,
  );
  const foreignEdit = await asUser<{ id: string }>(
    teacherUid,
    `update public.assignments set title = 'X' where id = '${demoUuid(3, 4)}' returning id`,
  );
  check(
    "задания: преподаватель создаёт по своей группе и дисциплине, студент группы сразу видит; чужую дисциплину/чужое — нельзя",
    created[0]?.max_score === 10 &&
      studentSeesTask[0].n === 1 &&
      foreignSubject &&
      foreignTeacher &&
      foreignEdit.length === 0,
    `видит ${studentSeesTask[0].n}, чужая дисциплина запрещена ${foreignSubject}, чужой преподаватель ${foreignTeacher}, чужое изменено ${foreignEdit.length}`,
  );

  const taskPath = `${newTask}/ST-24002/graph.py`;
  await asUser(
    studentUid,
    `insert into storage.objects (bucket_id, name) values ('submissions', '${taskPath}');
     insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes)
     values ('${newTask}', 'ST-24002', 'graph.py', '${taskPath}', 50)`,
  );
  const review = (grade: number) =>
    `update public.submissions set status = 'graded', grade = ${grade}, reviewed_by = '${teacherUid}', reviewed_at = now()
     where assignment_id = '${newTask}'`;
  const overMax = await denied(teacherUid, review(15));
  const inRange = !(await denied(teacherUid, review(8)));
  const lowerMax = await denied(
    teacherUid,
    `update public.assignments set max_score = 5 where id = '${newTask}'`,
  );
  const moveGroup = await denied(
    teacherUid,
    `update public.assignments set group_id = 'SE-2402' where id = '${newTask}'`,
  );
  const editDeadline = !(await denied(
    teacherUid,
    `update public.assignments set deadline = deadline + interval '1 day', max_score = 20 where id = '${newTask}'`,
  ));
  check(
    "задания: оценка не выше макс. балла; после сдачи группу не сменить и балл не опустить ниже оценок; срок менять можно",
    overMax && inRange && lowerMax && moveGroup && editDeadline,
    `15/10 запрещено ${overMax}, 8/10 ${inRange}, max→5 запрещено ${lowerMax}, смена группы запрещена ${moveGroup}, срок ${editDeadline}`,
  );

  // Удаление: файлы сдач — преподаватель задания (чужие — нет), строки — каскадом
  await asUser(
    studentUid,
    `insert into storage.objects (bucket_id, name) values ('submissions', '${lab4}/ST-24002/other.py')`,
  );
  await asUser(
    teacherUid,
    `delete from storage.objects where bucket_id = 'submissions' and name in ('${taskPath}')`,
  );
  const otherTeacherUid = "00000000-0000-0000-0000-0000000000a3";
  await pg.exec(
    `insert into auth.users (id, email, email_confirmed_at) values ('${otherTeacherUid}', 'g.akhmetova@blk.edu', now())`,
  );
  const otherTeacher = await one<{ id: string | null }>(
    `select id from public.teachers where profile_id = '${otherTeacherUid}'`,
  );
  if (otherTeacher?.id)
    await asUser(
      otherTeacherUid,
      `delete from storage.objects where bucket_id = 'submissions' and name = '${lab4}/ST-24002/other.py'`,
    );
  await asUser(
    teacherUid,
    `delete from public.assignments where id = '${newTask}'`,
  );
  const afterDelete = await one<{
    files: number;
    foreign: number;
    subs: number;
    audit: number;
  }>(`
    select (select count(*)::int from storage.objects where name = '${taskPath}') as files,
           (select count(*)::int from storage.objects where name = '${lab4}/ST-24002/other.py') as foreign,
           (select count(*)::int from public.submissions where assignment_id = '${newTask}') as subs,
           (select count(*)::int from public.audit_log
             where table_name = 'assignments' and record_id = '${newTask}') as audit`);
  check(
    "удаление задания: файлы сдач удаляет его преподаватель (другой — нет), сдачи — каскадом, всё в audit_log",
    afterDelete.files === 0 &&
      afterDelete.foreign === 1 &&
      afterDelete.subs === 0 &&
      afterDelete.audit >= 3,
    `${JSON.stringify(afterDelete)}, другой преподаватель ${otherTeacher?.id ?? "не привязан"}`,
  );

  // Деканат
  const request = !(await denied(
    studentUid,
    `insert into public.dean_requests (student_id, type, purpose, language, format)
     values ('ST-24002', 'transcript', 'Стажировка', 'en', 'electronic')`,
  ));
  const forgedReady = await denied(
    studentUid,
    `insert into public.dean_requests (student_id, type, purpose, language, format, status)
     values ('ST-24002', 'transcript', 'X', 'en', 'electronic', 'ready')`,
  );
  const nextId = await one<{ id: number }>(
    "select max(id)::int as id from public.dean_requests",
  );
  check(
    "деканат: студент подаёт заявку, но не может сам сделать её готовой",
    request && forgedReady && nextId.id === 1052,
    `новая заявка R-${nextId.id}`,
  );

  // Справочники админки: учебный план, старосты, кураторы
  const planRows = (
    await pg.query(`select ${COLUMNS.curriculum} from public.curriculum`)
  ).rows as Rows["curriculum"];
  check(
    "маппинг: учебный план из БД = учебный план приложения",
    same(planRows.map(mapCurriculum), app.curriculum),
    `${planRows.length} строк`,
  );
  let wrongHeadman = false;
  try {
    await pg.exec(
      "update public.groups set headman_id = 'ST-24004' where id = 'CS-2401'",
    );
  } catch {
    wrongHeadman = true;
  }
  await pg.exec(
    "update public.students set group_id = 'CS-2402' where id = 'ST-24001'",
  );
  const moved = await one<{ h: string | null }>(
    "select headman_id as h from public.groups where id = 'CS-2401'",
  );
  await pg.exec(`
    update public.students set group_id = 'CS-2401' where id = 'ST-24001';
    update public.groups set headman_id = 'ST-24001' where id = 'CS-2401';`);
  const teacherEdit = await asUser<{ id: string }>(
    teacherUid,
    "update public.groups set program = 'X' where id = 'CS-2401' returning id",
  );
  check(
    "группы: староста только из своей группы, перевод снимает старосту, преподаватель не правит группы",
    wrongHeadman && moved.h === null && teacherEdit.length === 0,
  );
  await pg.exec(`
    update public.groups set curator_id = null, headman_id = null;
    update public.rooms set building = 'Главный корпус', type = 'lecture';`);
  const directoriesSql = readFileSync(
    join(root, "seed_directories.sql"),
    "utf8",
  );
  await pg.exec(directoriesSql);
  await pg.exec(directoriesSql);
  const dirRows = {
    groups: (await pg.query(`select ${COLUMNS.groups} from public.groups`))
      .rows as Rows["groups"],
    rooms: (await pg.query(`select ${COLUMNS.rooms} from public.rooms`))
      .rows as Rows["rooms"],
  };
  check(
    "seed_directories.sql: кураторы, старосты, корпуса и типы как в приложении",
    byId(dirRows.groups.map(mapGroup)) === byId(app.groups) &&
      byId(dirRows.rooms.map(mapRoom)) === byId(app.rooms),
  );

  // Конфликты расписания: тот же текст в базе и в приложении, триггер
  // пропускает конфликт только с conflict_ack
  await pg.exec(
    "insert into public.rooms (id, name, capacity) values ('tiny', 'Переговорная', 5)",
  );
  const withTiny = {
    ...app,
    rooms: [
      ...app.rooms,
      {
        id: "tiny",
        name: "Переговорная",
        capacity: 5,
        building: "Главный корпус",
        type: "Лекционная" as const,
      },
    ],
  };
  const clash = app.lessons.find((l) => l.group === "CS-2401")!;
  const other = app.groups.find((g) => g.id !== clash.group)!.id;
  const cases: LessonInput[] = [
    // Преподаватель и аудитория заняты другой группой
    { ...clash, group: other },
    // У группы уже есть пара + аудитория мала
    { ...clash, teacherId: "T-012", roomId: "tiny" },
  ];
  let sameText = true;
  for (const input of cases) {
    const dbText = (
      await pg.query<{ c: string }>(
        "select c from public.lesson_conflicts($1, $2, $3, $4, $5, $6) as c",
        [
          FIRST_INSTITUTION,
          input.day,
          input.slot,
          input.group,
          input.teacherId,
          input.roomId,
        ],
      )
    ).rows
      .map((r) => r.c)
      .sort();
    const appText = lessonConflictDetails(withTiny, input)
      .map((c) => c.text)
      .sort();
    if (JSON.stringify(dbText) !== JSON.stringify(appText)) {
      sameText = false;
      console.log("  база:", dbText, "\n  приложение:", appText);
    }
  }
  check("конфликты расписания: база и приложение пишут одно и то же", sameText);
  const insertClash = (ack: boolean) =>
    `insert into public.lessons (day, slot, group_id, subject_id, teacher_id, room_id, type, conflict_ack)
     values (${clash.day}, ${clash.slot}, '${other}', '${clash.subjectId}', '${clash.teacherId}', '${clash.roomId}', 'lecture', ${ack})`;
  let blocked = "";
  try {
    await pg.exec(insertClash(false));
  } catch (e) {
    blocked = String(e);
  }
  await pg.exec(insertClash(true));
  let dayLocked = false;
  try {
    await pg.exec(
      "update public.lessons set day = (day + 1) % 6 where id in (select lesson_id from public.attendance limit 1)",
    );
  } catch (e) {
    dayLocked = /отметки посещаемости/.test(String(e));
  }
  check(
    "конфликты расписания: без подтверждения — ошибка, с conflict_ack — сохраняется; день пары с отметками не меняется",
    /Конфликт расписания/.test(blocked) && dayLocked,
    blocked.split("\n")[0].slice(0, 160),
  );
  await pg.exec(
    "delete from public.lessons where conflict_ack; delete from public.rooms where id = 'tiny';",
  );

  // Тестовые аккаунты: supabase/link-test-accounts.sql (дважды — повтор безопасен)
  const adminUid = "00000000-0000-0000-0000-000000000004";
  await pg.exec(
    `insert into auth.users (id, email, email_confirmed_at) values ('${adminUid}', 'admin@blk.edu', now())`,
  );
  // Разработчик платформы (вне учреждения): роль и флаг — только из SQL
  const developerUid = "00000000-0000-0000-0000-000000000005";
  await pg.exec(
    `insert into auth.users (id, email, email_confirmed_at) values ('${developerUid}', 'dev@blk.edu', now());
     select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
     update public.profiles set role = 'developer', is_developer = true where id = '${developerUid}';`,
  );
  const linkSql = readFileSync(join(root, "link-test-accounts.sql"), "utf8");
  await pg.exec(linkSql);
  const accounts = (await pg.exec(linkSql)).at(-1)?.rows as {
    email: string;
    role: string;
    linked_to: string;
    confirmed: boolean;
  }[];
  const account = (email: string) =>
    accounts.find((a) => a.email.toLowerCase() === email) ?? null;
  check(
    "link-test-accounts.sql: роли и привязка тестовых аккаунтов",
    accounts.length === 3 &&
      account("admin@blk.edu")?.role === "admin" &&
      account("b.sarsenbaev@blk.edu")?.role === "teacher" &&
      account("b.sarsenbaev@blk.edu")?.linked_to === "T-001" &&
      account("d.seitkazy@blk.edu")?.role === "student" &&
      account("d.seitkazy@blk.edu")?.linked_to === "ST-24002" &&
      accounts.every((a) => a.confirmed),
    accounts.map((a) => `${a.email}→${a.role}/${a.linked_to}`).join(", "),
  );

  // «Скопировать план из группы»: план приложения (curriculumCopyPlan) —
  // одним insert под админом (как createCurriculumItems); повтор дисциплины
  // — ни одной строки; преподавателю — нельзя
  {
    const { insert } = curriculumCopyPlan(
      { curriculum: planRows.map(mapCurriculum) },
      "CS-2401",
      ["IT-2205"],
    );
    const values = insert
      .map(
        (c) =>
          `('${c.group}', '${c.subjectId}', null, ${c.semester}, ${c.hours}, ${c.credits})`,
      )
      .join(", ");
    const cols = "(group_id, subject_id, teacher_id, semester, hours, credits)";
    const countOf = async () =>
      (
        await one<{ n: number }>(
          "select count(*)::int n from public.curriculum where group_id = 'IT-2205'",
        )
      ).n;
    const before = await countOf();
    const byTeacher = await denied(
      teacherUid,
      `insert into public.curriculum ${cols} values ${values}`,
    );
    await pg.exec("begin");
    let copied = 0;
    let repeat = false;
    try {
      await asUser(
        adminUid,
        `insert into public.curriculum ${cols} values ${values}`,
      );
      copied = (await countOf()) - before;
      // Ещё раз то же: уникальный ключ — ошибка всего insert
      repeat = await denied(
        adminUid,
        `insert into public.curriculum ${cols} values ${values}`,
      );
    } finally {
      await pg.exec("rollback");
    }
    check(
      "копирование плана: админ — одним insert, повтор — ни одной строки, преподаватель — нельзя",
      insert.length > 0 &&
        copied === insert.length &&
        repeat &&
        byTeacher &&
        (await countOf()) === before,
      `${insert.length} строк, добавлено ${copied}`,
    );
  }

  // Панель «ИИ»: кто ответил — по fallback_used (ai_usage_outcome), не по
  // status: старые строки ответа запасной — status ok + fallback_used
  {
    const inst = "00000000-0000-4000-8000-000000000001";
    type AiLast24 = Record<string, number>;
    type AiDays = { date: string; primary: number; fallback: number }[];
    const read = async (): Promise<Record<string, number>> => {
      const [row] = await asUser<{ r: { last24: AiLast24; days: AiDays } }>(
        developerUid,
        `select public.dev_ai_usage('${inst}') as r`,
      );
      const days = row.r.days;
      return {
        ...row.r.last24,
        days_primary: days.reduce((n, d) => n + d.primary, 0),
        days_fallback: days.reduce((n, d) => n + d.fallback, 0),
      };
    };
    const before = await read();
    await pg.exec(`
      insert into public.ai_usage
        (institution_id, role, feature, model, fallback_used, status, latency_ms, http_429, created_at)
      values
        -- старые строки (до 20261104120000_ai_fallback)
        ('${inst}', 'student', 'blink', 'gemini-3.5-flash-lite', true,  'ok',          18000, 0, now()),
        ('${inst}', 'student', 'blink', 'gemini-3.8-flash',      false, 'ok',           3000, 0, now()),
        ('${inst}', 'teacher', 'blink', 'gemini-3.5-flash-lite', true,  'overloaded',  25000, 0, now()),
        ('${inst}', 'student', 'blink', 'gemini-3.5-flash-lite', true,  'ok',          20000, 0, now() - interval '3 days'),
        -- новые
        ('${inst}', 'student', 'blink', 'gemini-3.5-flash-lite', true,  'fallback',     1500, 1, now()),
        ('${inst}', 'student', 'blink', 'gemini-3.8-flash',      false, 'ok',           2000, 0, now()),
        ('${inst}', 'student', 'blink', 'gemini-3.5-flash-lite', true,  'blocked',      1800, 0, now()),
        ('${inst}', 'student', 'blink', 'gemini-3.5-flash-lite', true,  'quota_429',     900, 2, now()),
        ('${inst}', 'student', 'blink', null,                    false, 'quota_429',       1, 0, now()),
        ('${inst}', 'teacher', 'generate-test', 'gemini-3.8-flash', false, 'bad_response', 9000, 0, now())`);
    const after = await read();
    const delta = (k: string) => (after[k] ?? 0) - (before[k] ?? 0);
    const got = {
      primary: delta("primary_answers"),
      fallback: delta("fallback_answers"),
      refused: delta("overloaded_refusals"),
      errors: delta("errors"),
      requests: delta("requests"),
      http429: delta("http_429"),
      daysPrimary: delta("days_primary"),
      daysFallback: delta("days_fallback"),
    };
    check(
      "панель ИИ: ответы основной / запасной — по fallback_used, старые строки (ok + fallback_used) — запасная",
      got.primary === 2 &&
        got.fallback === 3 &&
        got.refused === 3 &&
        got.errors === 4 &&
        got.requests === 9 &&
        got.http429 === 3 &&
        got.daysPrimary === 2 &&
        got.daysFallback === 4,
      JSON.stringify(got),
    );
    const outcome = await one<{ v: string }>(`
      select string_agg(public.ai_usage_outcome(s, f), ',' order by n) as v
        from (values (1, 'ok', false), (2, 'ok', true), (3, 'fallback', true),
                     (4, 'blocked', true), (5, 'blocked', false), (6, 'quota_429', false),
                     (7, 'overloaded', true), (8, 'limit', false), (9, 'network', true))
             t(n, s, f)`);
    check(
      "ai_usage_outcome: ok/blocked → по fallback_used, quota_429/overloaded → refused, прочее → error",
      outcome.v ===
        "primary,fallback,fallback,fallback,primary,refused,refused,error,error",
      outcome.v,
    );
    await pg.exec(
      `delete from public.ai_usage where institution_id = '${inst}' and latency_ms in (18000, 3000, 25000, 20000, 1500, 2000, 1800, 900, 1, 9000)`,
    );
  }

  // Архив и журнал массовых действий (под админом admin@blk.edu)
  const gradesBefore = await one<{ n: number }>(
    "select count(*)::int as n from public.grades where student_id = 'ST-24013'",
  );
  await asUser(
    adminUid,
    "update public.students set archived_at = now() where id in ('ST-24013', 'ST-24019')",
  );
  const archivedState = await one<{ archived: number; grades: number }>(`
    select (select count(*)::int from public.students where archived_at is not null) as archived,
           (select count(*)::int from public.grades where student_id = 'ST-24013') as grades`);
  const teacherWithLessons = await denied(
    adminUid,
    "update public.teachers set archived_at = now() where id = 'T-001'",
  );
  await asUser(
    adminUid,
    "update public.teachers set archived_at = now() where id = 'T-010'",
  );
  await asUser(
    adminUid,
    "select public.log_export('students', array['ST-24001', 'ST-24002'])",
  );
  const exportDenied = await denied(
    teacherUid,
    "select public.log_export('students', array['ST-24001'])",
  );
  const auditRows = (
    await pg.query(
      `select ${COLUMNS.audit} from public.audit_log where actor_id = '${adminUid}' order by id`,
    )
  ).rows as Rows["audit"];
  const feed = mapActivity(auditRows, app.subjects).map((a) => a.text);
  check(
    "архив: студент скрыт, оценки на месте; преподавателя с парами в архив нельзя",
    archivedState.archived === 2 &&
      archivedState.grades === gradesBefore.n &&
      gradesBefore.n > 0 &&
      teacherWithLessons,
    JSON.stringify(archivedState),
  );
  check(
    "журнал: архив и выгрузка в Excel пишутся в audit_log, выгрузку пишет только админ",
    feed.includes("Студент Айбек Жаксылыков перенесён в архив") &&
      feed.includes(
        "Преподаватель Литвинов Андрей Сергеевич перенесён в архив",
      ) &&
      feed.includes("Выгрузка в Excel: 2 студента") &&
      exportDenied,
    feed.join(" | "),
  );

  // Импорт: ИИН в базе, действия INVITE/IMPORT в журнале
  let badIin = false;
  try {
    await pg.exec(
      "insert into public.student_private (student_id, iin) values ('ST-24001', '12345')",
    );
  } catch {
    badIin = true;
  }
  await pg.exec(`
    insert into public.student_private (student_id, iin) values ('ST-24001', '040512345605');
    insert into public.audit_log (actor_id, action, table_name, record_id, new_data) values
      ('${adminUid}', 'INVITE', 'students', 'ST-24001',
       '{"email": "a.nurlanova@blk.edu", "full_name": "Алия Нурланова", "status": "sent"}'),
      ('${adminUid}', 'IMPORT', 'teachers', null, '{"added": 3, "skipped": 1}');`);
  const importFeed = mapActivity(
    (
      await pg.query(
        `select ${COLUMNS.audit} from public.audit_log where action in ('INVITE', 'IMPORT') order by id`,
      )
    ).rows as Rows["audit"],
    app.subjects,
  ).map((a) => a.text);
  check(
    "импорт: ИИН проверяется базой, INVITE и IMPORT пишутся в журнал",
    badIin &&
      importFeed.includes(
        "Приглашение отправлено: Алия Нурланова (a.nurlanova@blk.edu)",
      ) &&
      importFeed.includes(
        "Импорт из Excel: добавлено 3 преподавателя, пропущено 1",
      ),
    importFeed.join(" | "),
  );

  // Проверка строк импорта (та же функция — в браузере и на сервере)
  const parsed = parseTable(
    await readXlsx(
      buildWorkbook([
        {
          name: "Студенты",
          header: ["ФИО", "Email", "ИИН", "Группа"],
          rows: [
            ["Новый Студент", "new1@blk.edu", "40512345605", "CS-2401"],
            ["Второй Новый", "NEW1@blk.edu", "", "CS-2401"],
            ["Без Группы", "new3@blk.edu", "", "XX-0000"],
            ["Старый Email", "a.nurlanova@blk.edu", "", "CS-2401"],
            ["Плохой Иин", "new5@blk.edu", "040512345678", "CS-2401"],
            ["", "", "", ""],
          ],
        },
      ]),
    ),
    "students",
  );
  const rowsChecked = parsed.ok ? validateStudents(app, parsed.rows) : [];
  const errorsOf = (n: number) =>
    rowsChecked.find((r) => r.row === n)?.errors.join(" ") ?? "";
  check(
    "импорт: .xlsx читается, ИИН без ведущего нуля, дубли, группа и ИИН проверяются",
    rowsChecked.length === 5 &&
      rowsChecked[0].input?.iin === "040512345605" &&
      /повторяется \(строка 2\)/.test(errorsOf(3)) &&
      /Укажите курс новой группы «XX-0000»/.test(errorsOf(4)) &&
      /уже есть в базе: ST-24001/.test(errorsOf(5)) &&
      /контрольная цифра/.test(errorsOf(6)) &&
      assignIds(
        "students",
        app.students.map((s) => s.id),
        2,
      ).every((id) => !app.students.some((s) => s.id === id)),
    rowsChecked
      .map((r) => `${r.row}: ${r.errors.join("; ") || "OK"}`)
      .join(" | "),
  );

  // Массовое создание групп: import_students / import_groups под админом
  // (миграция 20261028120000_bulk_group_import). Всё — в транзакции и
  // откатывается: дальше проверки идут на исходных данных.
  {
    const lit = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'`;
    /** Запрос от пользователя в точке сохранения: строки или текст ошибки. */
    const attempt = async <T>(uid: string, sql: string) => {
      await pg.exec("savepoint import_check");
      try {
        const out = await pg.exec(
          `select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated; ${sql}`,
        );
        await pg.exec(
          "reset role; select set_config('request.jwt.claim.sub', '', true); release savepoint import_check",
        );
        return { rows: (out.at(-1)?.rows ?? []) as T[], error: null };
      } catch (e) {
        await pg.exec("rollback to savepoint import_check");
        return { rows: [] as T[], error: String(e) };
      }
    };
    type ImportResult = {
      r: {
        added: number[];
        failed: { row: number; code: string }[];
        groups: string[];
      };
    };
    const codes = ["ИС 1-26", "ИС 2-26", "Бух-101 (каз)", "ПО-26", "Мех-1"];
    await pg.exec("begin");
    try {
      // 100 студентов в 5 несуществующих групп — одной RPC
      const hundred = await attempt<ImportResult>(
        adminUid,
        `select public.import_students(${lit(
          codes.map((id, i) => ({ id, course: (i % 4) + 1, program: "" })),
        )}::jsonb, ${lit(
          Array.from({ length: 100 }, (_, i) => ({
            row: i + 2,
            id: `IMP-${i + 1}`,
            full_name: `Импорт Студент${i + 1}`,
            email: `imp${i + 1}@blk.test`,
            group_id: codes[i % 5],
            status: "active",
            iin: null,
          })),
        )}::jsonb) as r`,
      );
      const created = await pg.query<{
        id: string;
        course: number;
        students: number;
        own: boolean;
        audited: boolean;
      }>(
        `select g.id, g.course,
                (select count(*)::int from public.students s
                  where s.institution_id = g.institution_id and s.group_id = g.id) as students,
                g.institution_id = '${FIRST_INSTITUTION}' as own,
                exists (select 1 from public.audit_log a
                         where a.table_name = 'groups' and a.action = 'INSERT'
                           and a.record_id = g.id and a.actor_id = '${adminUid}') as audited
           from public.groups g
          where g.id in (${codes.map((c) => `'${c.replace(/'/g, "''")}'`).join(", ")})
          order by g.id`,
      );
      const r = hundred.rows[0]?.r;
      check(
        "импорт: 100 студентов в 5 новых групп — группы созданы в учреждении админа, в audit_log",
        !hundred.error &&
          r?.added.length === 100 &&
          r.groups.length === 5 &&
          created.rows.length === 5 &&
          created.rows.every((g) => g.students === 20 && g.own && g.audited),
        hundred.error ?? JSON.stringify(created.rows),
      );

      // База не приняла единственного студента группы — группа не остаётся
      const partial = await attempt<ImportResult>(
        adminUid,
        `select public.import_students(${lit([
          { id: "IMP-A", course: 1 },
          { id: "IMP-B", course: 2 },
        ])}::jsonb, ${lit([
          {
            row: 2,
            id: "IMP-A1",
            full_name: "Первый А",
            email: "imp.a1@blk.test",
            group_id: "IMP-A",
            status: "active",
          },
          {
            row: 3,
            id: "IMP-B1",
            full_name: "Дубль Б",
            email: "imp1@blk.test",
            group_id: "IMP-B",
            status: "active",
          },
        ])}::jsonb) as r`,
      );
      const left = await one<{ a: number; b: number }>(
        `select (select count(*)::int from public.groups where id = 'IMP-A') as a,
                (select count(*)::int from public.groups where id = 'IMP-B') as b`,
      );
      const p = partial.rows[0]?.r;
      check(
        "импорт: новая группа без принятых студентов удаляется в той же транзакции",
        !partial.error &&
          p?.added.join() === "2" &&
          p.failed[0]?.row === 3 &&
          p.failed[0]?.code === "23505" &&
          p.groups.join() === "IMP-A" &&
          left.a === 1 &&
          left.b === 0,
        partial.error ?? JSON.stringify({ p, left }),
      );

      // Сбой группы — ошибка всего импорта (ни групп, ни студентов)
      const failed = await attempt(
        adminUid,
        `select public.import_students(${lit([
          { id: "IMP-OK", course: 1 },
          { id: "IMP-BAD", course: 9 },
        ])}::jsonb, ${lit([
          {
            row: 2,
            id: "IMP-OK1",
            full_name: "Не Попадёт",
            email: "imp.ok1@blk.test",
            group_id: "IMP-OK",
            status: "active",
          },
        ])}::jsonb)`,
      );
      const none = await one<{ n: number }>(
        `select (select count(*) from public.groups where id in ('IMP-OK', 'IMP-BAD'))::int
              + (select count(*) from public.students where id = 'IMP-OK1')::int as n`,
      );
      check(
        "импорт: сбой создания группы откатывает весь импорт",
        /groups_course_check|check constraint/.test(failed.error ?? "") &&
          none.n === 0,
        failed.error ?? "ошибки нет",
      );

      // Импорт групп: куратор, все вместе или ни одной, только админ
      const withCurator = await attempt<{ ids: string[] }>(
        adminUid,
        `select public.import_groups(${lit([
          {
            id: "ИМП-К1",
            course: 2,
            program: "Программа",
            curator_id: "T-001",
          },
          { id: "ИМП-К2", course: 3, program: "", curator_id: null },
        ])}::jsonb) as ids`,
      );
      const curator = await one<{ curator: string | null; program: string }>(
        `select curator_id as curator, program from public.groups where id = 'ИМП-К1'`,
      );
      const badCurator = await attempt(
        adminUid,
        `select public.import_groups(${lit([
          { id: "ИМП-К3", course: 1, curator_id: null },
          { id: "ИМП-К4", course: 1, curator_id: "T-404" },
        ])}::jsonb)`,
      );
      const noneK = await one<{ n: number }>(
        `select count(*)::int as n from public.groups where id in ('ИМП-К3', 'ИМП-К4')`,
      );
      const byTeacher = await attempt(
        teacherUid,
        `select public.import_groups(${lit([{ id: "ИМП-Т", course: 1 }])}::jsonb)`,
      );
      const byStudent = await attempt(
        studentUid,
        `select public.import_students('[]'::jsonb, '[]'::jsonb)`,
      );
      check(
        "импорт групп: куратор сохраняется, неизвестный куратор — ни одной группы, не админу — нельзя",
        !withCurator.error &&
          withCurator.rows[0]?.ids.length === 2 &&
          curator?.curator === "T-001" &&
          curator.program === "Программа" &&
          /foreign key|23503/.test(badCurator.error ?? "") &&
          noneK.n === 0 &&
          /только администратор/.test(byTeacher.error ?? "") &&
          /только администратор/.test(byStudent.error ?? ""),
        JSON.stringify({
          withCurator,
          curator,
          badCurator: badCurator.error,
          byTeacher: byTeacher.error,
          byStudent: byStudent.error,
        }),
      );
    } finally {
      await pg.exec("rollback");
    }
  }

  // Импорт расписания: RPC import_schedule (миграция 20261029120000_schedule_import).
  // План — тот же planSchedule(), что в браузере, по снимку админа. Всё
  // откатывается.
  {
    const attempt = async <T>(uid: string, sql: string) => {
      await pg.exec("savepoint schedule_check");
      try {
        const out = await pg.exec(
          `select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated; ${sql}`,
        );
        await pg.exec(
          "reset role; select set_config('request.jwt.claim.sub', '', true); release savepoint schedule_check",
        );
        return { rows: (out.at(-1)?.rows ?? []) as T[], error: null };
      } catch (e) {
        await pg.exec("rollback to savepoint schedule_check");
        return { rows: [] as T[], error: String(e) };
      }
    };
    const call = (payload: ScheduleImportPayload) =>
      `select public.import_schedule('${JSON.stringify(
        scheduleImportArgs(payload).p,
      ).replace(/'/g, "''")}'::jsonb) as r`;
    type Report = { r: Record<string, number> };
    const snapshot = async () => mapDatabase(await rowsAs(adminUid));
    const lessonCount = async () =>
      (
        await one<{ n: number }>(
          "select count(*)::int as n from public.lessons",
        )
      ).n;

    await pg.exec("begin");
    try {
      // 7 новых групп, у каждой свой преподаватель — 100 пар без конфликтов
      await pg.exec(
        Array.from(
          { length: 7 },
          (_, i) => `
          insert into public.groups (id, course, program) values ('ИС ${i + 1}-26', 1, '');
          insert into public.teachers (id, full_name, email, department, position)
          values ('T-IMP-${i + 1}', 'Импортов Преподаватель ${"АБВГДЕЖ"[i]}',
                  'imp.teacher${i + 1}@blk.test', null, 'rls-test');`,
        ).join(""),
      );
      const before = await snapshot();
      const subjects = before.subjects.map((s) => s.name);
      const rows = Array.from({ length: 100 }, (_, k) => {
        const g = k % 7;
        const n = Math.floor(k / 7);
        return {
          row: k + 2,
          values: {
            Группа: `ИС ${g + 1}-26`,
            "День недели": ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб"][n % 6],
            "Пара №": String(Math.floor(n / 6) + 1),
            Дисциплина: n === 0 ? "Новая дисциплина" : subjects[n % 5],
            Преподаватель: `T-IMP-${g + 1}`,
            Аудитория: `Каб. ${g + 1}`,
            "Тип занятия": ["лекция", "практика", "лаб"][k % 3],
          },
        };
      });
      const plan = planSchedule(before, rows, { mode: "add" });
      const countBefore = await lessonCount();
      const hundred = await attempt<Report>(
        adminUid,
        call(schedulePayload(plan)),
      );
      const written = await one<{
        lessons: number;
        own: number;
        competences: number;
        audit: string | null;
      }>(
        `select (select count(*)::int from public.lessons where group_id like 'ИС %-26') as lessons,
                (select count(*)::int from public.lessons
                  where group_id like 'ИС %-26' and institution_id = '${FIRST_INSTITUTION}') as own,
                (select count(*)::int from public.teacher_subjects where teacher_id like 'T-IMP-%') as competences,
                (select new_data::text from public.audit_log
                  where action = 'IMPORT' and table_name = 'lessons' and actor_id = '${adminUid}'
                  order by id desc limit 1) as audit`,
      );
      check(
        "расписание: 100 пар в 7 групп одной RPC — новые дисциплина и аудитории, компетенции, audit_log",
        !hundred.error &&
          plan.insert.length === 100 &&
          hundred.rows[0]?.r.inserted === 100 &&
          hundred.rows[0]?.r.subjects === 1 &&
          hundred.rows[0]?.r.rooms === 7 &&
          (await lessonCount()) === countBefore + 100 &&
          written.lessons === 100 &&
          written.own === 100 &&
          written.competences >= 7 &&
          /"inserted": 100/.test(written.audit ?? ""),
        hundred.error ?? JSON.stringify({ r: hundred.rows[0]?.r, written }),
      );

      // Выгрузка → загрузка в режиме «Заменить» — без изменений
      const after = await snapshot();
      const round = planSchedule(
        after,
        scheduleExportRows(after).map((values, i) => ({ row: i + 2, values })),
        { mode: "replace" },
      );
      check(
        "расписание: выгрузка → загрузка (замена) — без изменений",
        round.insert.length === 0 &&
          round.update.length === 0 &&
          round.remove.length === 0 &&
          round.same === after.lessons.length,
        JSON.stringify({
          insert: round.insert.length,
          update: round.update.length,
          remove: round.remove.length,
          same: round.same,
          total: after.lessons.length,
        }),
      );

      // Конфликт без подтверждения — база откатывает весь импорт
      const busy = after.lessons.find((l) => l.group === "ИС 1-26")!;
      const conflictRows = [
        {
          row: 2,
          values: {
            Группа: "ИС 2-26",
            "День недели": "Сб",
            "Пара №": "6",
            Дисциплина: subjects[0],
            Преподаватель: "T-IMP-2",
            Аудитория: "Каб. 2",
          },
        },
      ];
      const ok = schedulePayload(
        planSchedule(after, conflictRows, { mode: "add" }),
      );
      // Подменяем вторую пару так, чтобы преподаватель был занят (как гонка)
      const raced: ScheduleImportPayload = {
        ...ok,
        insert: [
          ...ok.insert,
          {
            day: busy.day,
            slot: busy.slot,
            group: "ИС 3-26",
            subjectId: busy.subjectId,
            teacherId: busy.teacherId,
            roomId: busy.roomId,
            type: "Лекция",
            ack: false,
          },
        ],
      };
      const beforeRace = await lessonCount();
      const race = await attempt(adminUid, call(raced));
      check(
        "расписание: конфликт, не подтверждённый в предпросмотре, откатывает весь импорт",
        /Конфликт расписания/.test(race.error ?? "") &&
          (await lessonCount()) === beforeRace,
        race.error ?? "ошибки нет",
      );

      // Обмен преподавателями двух групп в одну пару — промежуточно конфликт,
      // в итоге нет; отметки изменённой пары сохраняются
      const a = after.lessons.find(
        (l) => l.group === "ИС 1-26" && l.day === 0 && l.slot === 0,
      )!;
      const b = after.lessons.find(
        (l) => l.group === "ИС 2-26" && l.day === 0 && l.slot === 0,
      )!;
      const student = await one<{ id: string }>(
        "select id from public.students order by id limit 1",
      );
      await pg.exec(`
        insert into public.attendance (lesson_id, date, student_id, status)
        values ('${a.id}', current_date - ((extract(isodow from current_date)::int + 6) % 7), '${student.id}', 'present')`);
      const swap = planSchedule(
        after,
        scheduleExportRows(after, ["ИС 1-26", "ИС 2-26"]).map((values, i) => ({
          row: i + 2,
          values:
            values.Группа === a.group &&
            values["Пара №"] === "1" &&
            values["День недели"] === "Пн"
              ? { ...values, Преподаватель: b.teacherId }
              : values.Группа === b.group &&
                  values["Пара №"] === "1" &&
                  values["День недели"] === "Пн"
                ? { ...values, Преподаватель: a.teacherId }
                : values,
        })),
        { mode: "replace" },
      );
      const swapped = await attempt<Report>(
        adminUid,
        call(schedulePayload(swap)),
      );
      const kept = await one<{ teacher: string; marks: number }>(
        `select teacher_id as teacher,
                (select count(*)::int from public.attendance where lesson_id = '${a.id}') as marks
           from public.lessons where id = '${a.id}'`,
      );
      check(
        "расписание: замена — изменение на месте (обмен преподавателями) без конфликта, отметки сохраняются",
        !swapped.error &&
          swap.update.length === 2 &&
          swap.remove.length === 0 &&
          swapped.rows[0]?.r.updated === 2 &&
          kept.teacher === b.teacherId &&
          kept.marks === 1,
        swapped.error ?? JSON.stringify({ r: swapped.rows[0]?.r, kept }),
      );

      // Очистка группы; не админу — нельзя
      const cleared = await attempt<Report>(
        adminUid,
        call(clearGroupPayload(await snapshot(), "ИС 7-26")),
      );
      const left = await one<{ n: number }>(
        "select count(*)::int as n from public.lessons where group_id = 'ИС 7-26'",
      );
      const byTeacher = await attempt(
        teacherUid,
        call(clearGroupPayload(await snapshot(), "ИС 6-26")),
      );
      check(
        "расписание: очистка группы удаляет только её пары, преподавателю — нельзя",
        !cleared.error &&
          (cleared.rows[0]?.r.deleted ?? 0) > 0 &&
          left.n === 0 &&
          /только администратор/.test(byTeacher.error ?? ""),
        JSON.stringify({ cleared, left, byTeacher: byTeacher.error }),
      );
    } finally {
      await pg.exec("rollback");
    }
  }

  // 12. Посещаемость по QR: сессия, подписанный токен, отметка только через RPC
  {
    // Часы подменяются (attendance_now), поэтому день любой; в воскресенье — суббота
    // (не будущий день: validate_attendance_date сверяет с настоящим now())
    const today = await one<{ d: string; dow: number }>(
      `select d::text as d, extract(isodow from d)::int - 1 as dow
         from (select (now() at time zone 'Asia/Almaty')::date
                      + case when extract(isodow from now() at time zone 'Asia/Almaty') = 7
                             then -1 else 0 end as d) x`,
    );
    {
      // Пара T-001 у CS-2401 сегодня (служебно, в свободный слот)
      const subjectId = lessonT1[0].subjectId;
      const free = await one<{ slot: number; room: string }>(`
        select s as slot,
               (select id from public.rooms r where not exists (
                  select 1 from public.lessons l
                   where l.day = ${today.dow} and l.slot = s and l.room_id = r.id)
                order by capacity desc limit 1) as room
          from generate_series(0, 5) s
         where not exists (select 1 from public.lessons l where l.day = ${today.dow} and l.slot = s
                             and (l.group_id = 'CS-2401' or l.teacher_id = 'T-001'))
         order by s limit 1`);
      const lessonId = (
        await one<{ id: string }>(`
        insert into public.lessons (day, slot, group_id, subject_id, teacher_id, room_id, type, conflict_ack)
        values (${today.dow}, ${free.slot}, 'CS-2401', '${subjectId}', 'T-001', '${free.room}', 'lecture', true)
        returning id`)
      ).id;

      // Часы для правил по времени: attendance_now() подменяется (Алматы, UTC+5)
      const setClock = (iso: string | null) =>
        pg.exec(`create or replace function public.attendance_now()
          returns timestamptz language sql stable set search_path = ''
          as $$ select ${iso ? `'${iso}'::timestamptz` : "now()"} $$`);
      const at = (time: string, shiftMin: number) =>
        new Date(
          Date.parse(`${today.d}T${time}:00+05:00`) + shiftMin * 60_000,
        ).toISOString();
      const lessonStart = slots()[free.slot].start;
      const lessonEnd = slots()[free.slot].end;
      const openErr = async () => {
        try {
          await asUser(
            teacherUid,
            `select public.open_attendance_session('${lessonId}')`,
          );
          return "";
        } catch (e) {
          return String((e as Error).message);
        }
      };
      await setClock(at(lessonStart, -15));
      const tooEarly = await openErr();
      await setClock(at(lessonEnd, 0));
      const tooLate = await openErr();
      check(
        "QR: сессию можно открыть только с −10 мин до конца пары (Алматы)",
        /Пара ещё не началась/.test(tooEarly) &&
          /Пара уже закончилась/.test(tooLate),
        `${tooEarly} | ${tooLate}`,
      );
      // Дальше — за 5 минут до начала: открыть можно, отметка — «Присутствовал»
      const clockNow = at(lessonStart, -5);
      await setClock(clockNow);

      check(
        "QR: студент не может вставить отметку напрямую",
        await denied(
          studentUid,
          `insert into public.attendance (lesson_id, date, student_id, status, method)
           values ('${lessonId}', '${today.d}', 'ST-24002', 'present', 'qr')`,
        ),
      );
      check(
        "QR: студент не может открыть сессию и получить токен",
        await denied(
          studentUid,
          `select public.open_attendance_session('${lessonId}')`,
        ),
      );

      const session = (
        await asUser<{ s: { id: string } }>(
          teacherUid,
          `select public.open_attendance_session('${lessonId}') as s`,
        )
      )[0].s;
      const again = (
        await asUser<{ s: { id: string } }>(
          teacherUid,
          `select public.open_attendance_session('${lessonId}') as s`,
        )
      )[0].s;
      const token = (
        await asUser<{ t: { token: string } }>(
          teacherUid,
          `select public.attendance_token('${session.id}') as t`,
        )
      )[0].t.token;
      check(
        "QR: преподаватель открывает сессию (повторно — ту же) и получает токен (окно 5 с)",
        again.id === session.id &&
          new RegExp(`^${session.id}\\.\\d+\\.[0-9a-f]{24}$`).test(token) &&
          Number(token.split(".")[1]) ===
            Math.floor(Date.parse(clockNow) / 1000 / 5),
        token,
      );

      const mark = async (uid: string, t: string, claim?: string) => {
        try {
          const rows = await asUser<{
            r: { status: string; subject: string; already: boolean };
          }>(
            uid,
            `select public.mark_attendance_qr('${t.replace(/'/g, "''")}', ${claim ? `'${claim}'` : "null"}) as r`,
          );
          return rows[0].r;
        } catch (e) {
          return String((e as Error).message);
        }
      };
      const [sid, win] = token.split(".");
      const forged = `${sid}.${win}.${"0".repeat(24)}`;
      const stale = (
        await one<{ t: string }>(`
        select '${sid}.' || (${win} - 2) || '.' ||
               public.attendance_sign(secret, id, ${win} - 2) as t
          from public.attendance_sessions where id = '${sid}'`)
      ).t;
      const badForged = await mark(studentUid, forged);
      const badStale = await mark(studentUid, stale);
      const badText = await mark(studentUid, "ST-24002");

      // Студент другой группы
      const otherUid = "00000000-0000-0000-0000-000000000009";
      const other = await one<{ id: string; email: string }>(
        `select id, email from public.students
          where group_id <> 'CS-2401' and status = 'active' and profile_id is null
          order by id limit 1`,
      );
      await pg.exec(
        `insert into auth.users (id, email, email_confirmed_at) values ('${otherUid}', '${other.email}', now())`,
      );
      const badGroup = await mark(otherUid, token);

      const ok = await mark(studentUid, token);
      const twice = await mark(studentUid, token);
      const expected = "present";
      check(
        "QR: подпись, срок токена, «не QR» и чужая группа отклоняются по-русски",
        /Неверный QR-код/.test(String(badForged)) &&
          /QR устарел/.test(String(badStale)) &&
          /не QR посещаемости/.test(String(badText)) &&
          /не ваша группа/.test(String(badGroup)),
        [badForged, badStale, badText, badGroup].map(String).join(" | "),
      );
      check(
        "QR: студент отмечается (до начала + 15 мин — present), повторный скан — та же отметка (already)",
        typeof ok === "object" &&
          ok.status === expected &&
          ok.already === false &&
          typeof twice === "object" &&
          twice.already === true,
        `${JSON.stringify(ok)} · ${twice}`,
      );

      // Запасной код: тот же, что attendanceCode() в браузере, отмечает
      // одногруппника; неверный — { error } и попытка; 10 неверных — блок
      const tokenRow = (
        await asUser<{ t: { token: string; code: string } }>(
          teacherUid,
          `select public.attendance_token('${session.id}') as t`,
        )
      )[0].t;
      const { secret } = await one<{ secret: string }>(
        `select secret from public.attendance_sessions where id = '${sid}'`,
      );
      const jsCode = await attendanceCode(
        secret,
        sid,
        Number(tokenRow.token.split(".")[1]),
      );
      const markCode = async (uid: string, code: string) => {
        try {
          const rows = await asUser<{
            r: { status?: string; already?: boolean; error?: string };
          }>(uid, `select public.mark_attendance_code('${code}') as r`);
          return rows[0].r;
        } catch (e) {
          return String((e as Error).message);
        }
      };
      const codeUid = "00000000-0000-0000-0000-00000000000b";
      const codeMate = await one<{ id: string; email: string }>(
        `select id, email from public.students
          where group_id = 'CS-2401' and status = 'active' and archived_at is null
            and profile_id is null and id <> 'ST-24002'
          order by id desc limit 1`,
      );
      await pg.exec(
        `insert into auth.users (id, email, email_confirmed_at) values ('${codeUid}', '${codeMate.email}', now())`,
      );
      const wrongCode = String(
        (Number(tokenRow.code) + 1) % 1_000_000,
      ).padStart(6, "0");
      const codeWrong = await markCode(codeUid, wrongCode);
      const codeFormat = await markCode(codeUid, "12ab");
      const codeOtherGroup = await markCode(otherUid, tokenRow.code);
      const codeOk = await markCode(
        codeUid,
        `${tokenRow.code.slice(0, 3)} ${tokenRow.code.slice(3)}`,
      );
      const codeTwice = await markCode(codeUid, tokenRow.code);
      const attempts = await one<{ n: number }>(
        `select count(*)::int as n from public.attendance_code_attempts where student_id = '${codeMate.id}'`,
      );
      await pg.exec(
        `insert into public.attendance_code_attempts (student_id, created_at)
         select '${codeMate.id}', '${clockNow}'::timestamptz from generate_series(1, 9)`,
      );
      const codeBlocked = await markCode(codeUid, tokenRow.code);
      await pg.exec(
        `delete from public.attendance_code_attempts where student_id = '${codeMate.id}'`,
      );
      check(
        "QR-код: 6 цифр как в браузере, отмечает (повторно — already), неверный — { error } и попытка, 10 неверных — блок, чужая группа — нет отметки",
        /^\d{6}$/.test(tokenRow.code) &&
          jsCode === tokenRow.code &&
          typeof codeWrong === "object" &&
          /Неверный код/.test(String(codeWrong.error)) &&
          /6 цифр/.test(String(codeFormat)) &&
          /нет открытой отметки/.test(String(codeOtherGroup)) &&
          typeof codeOk === "object" &&
          codeOk.status === expected &&
          codeOk.already === false &&
          typeof codeTwice === "object" &&
          codeTwice.already === true &&
          attempts.n === 1 &&
          /Слишком много неверных кодов/.test(String(codeBlocked)),
        [
          codeWrong,
          codeFormat,
          codeOtherGroup,
          codeOk,
          codeTwice,
          attempts.n,
          codeBlocked,
        ]
          .map((v) => JSON.stringify(v))
          .join(" | "),
      );

      // Обычная камера без входа: proxy (anon) меняет свежий токен на пропуск,
      // после входа отметка по пропуску — даже когда токен уже истёк
      const anon = async <T>(sql: string) => {
        await pg.exec(
          "select set_config('request.jwt.claim.sub', '', false); set role anon;",
        );
        try {
          return ((await pg.exec(sql)).at(-1)?.rows ?? []) as T[];
        } finally {
          await pg.exec("reset role;");
        }
      };
      const claim = (
        await anon<{ c: string }>(
          `select public.claim_attendance_token('${token}') as c`,
        )
      )[0].c;
      let forgedClaim = "";
      try {
        await anon(`select public.claim_attendance_token('${forged}')`);
      } catch (e) {
        forgedClaim = String((e as Error).message);
      }
      const mateUid = "00000000-0000-0000-0000-00000000000a";
      const mate = await one<{ id: string; email: string }>(
        `select id, email from public.students
          where group_id = 'CS-2401' and status = 'active' and archived_at is null
            and profile_id is null and id <> 'ST-24002'
          order by id limit 1`,
      );
      await pg.exec(
        `insert into auth.users (id, email, email_confirmed_at) values ('${mateUid}', '${mate.email}', now())`,
      );
      const viaClaim = await mark(mateUid, stale, claim);
      const reused = await mark(studentUid, stale, claim);
      check(
        "QR через камеру со входом: пропуск выдаётся только на свежий токен, отмечает по истёкшему, чужим не переиспользуется",
        /^[0-9a-f-]{36}$/.test(claim) &&
          /Неверный QR-код/.test(forgedClaim) &&
          typeof viaClaim === "object" &&
          viaClaim.status === expected &&
          viaClaim.already === false &&
          /QR устарел/.test(String(reused)),
        `${JSON.stringify(viaClaim)} · ${JSON.stringify(reused)}`,
      );

      await asUser(
        teacherUid,
        `update public.attendance set status = 'excused', method = 'manual', marked_by = '${teacherUid}'
          where lesson_id = '${lessonId}' and date = '${today.d}' and student_id = 'ST-24002'`,
      );
      const summary = (
        await asUser<{ s: Record<string, number> }>(
          teacherUid,
          `select public.close_attendance_session('${session.id}') as s`,
        )
      )[0].s;
      const roster = await one<{ n: number }>(
        "select count(*)::int as n from public.students where group_id = 'CS-2401' and status = 'active' and archived_at is null",
      );
      const afterClose = await mark(studentUid, token);
      check(
        "QR: «Завершить» ставит остальным absent и закрывает сессию",
        summary.excused === 1 &&
          summary[expected] === 2 &&
          summary.absent === roster.n - 3 &&
          summary.auto_absent === roster.n - 3 &&
          /уже закрыта/.test(String(afterClose)),
        `${JSON.stringify(summary)} из ${roster.n} · ${afterClose}`,
      );

      // Автозакрытие: вторая сессия на ту же пару, преподаватель «забыл» завершить.
      // У одного студента отметки нет — по окончании пары он получит absent.
      await setClock(at(lessonStart, 30));
      await pg.exec(
        `delete from public.attendance where lesson_id = '${lessonId}' and date = '${today.d}' and student_id = '${mate.id}'`,
      );
      const session2 = (
        await asUser<{ s: { id: string; ends_at: string } }>(
          teacherUid,
          `select public.open_attendance_session('${lessonId}') as s`,
        )
      )[0].s;
      const token2 = (
        await asUser<{ t: { token: string } }>(
          teacherUid,
          `select public.attendance_token('${session2.id}') as t`,
        )
      )[0].t.token;
      const claim2 = (
        await anon<{ c: string }>(
          `select public.claim_attendance_token('${token2}') as c`,
        )
      )[0].c;
      await setClock(at(lessonEnd, 1));
      const afterEnd = await mark(mateUid, token2);
      const afterEndClaim = await mark(mateUid, token2, claim2);
      // Никто ничего не вызывал — закрывает cron/любая RPC; здесь — явно
      await one(`select public.close_expired_attendance_sessions()`);
      const closed2 = await one<{
        closed_at: string;
        auto_closed: boolean;
      }>(
        `select closed_at::text, auto_closed from public.attendance_sessions where id = '${session2.id}'`,
      );
      const mateRow = await one<{
        status: string;
        method: string;
        marked_by: string | null;
      }>(
        `select status::text, method::text, marked_by::text from public.attendance
          where lesson_id = '${lessonId}' and date = '${today.d}' and student_id = '${mate.id}'`,
      );
      const summary2 = (
        await asUser<{ s: Record<string, number | boolean> }>(
          teacherUid,
          `select public.close_attendance_session('${session2.id}') as s`,
        )
      )[0].s;
      let tokenAfterEnd = "";
      try {
        await asUser(
          teacherUid,
          `select public.attendance_token('${session2.id}')`,
        );
      } catch (e) {
        tokenAfterEnd = String((e as Error).message);
      }
      check(
        "QR: в конце пары сессия закрывается сама (не отметившимся — absent), отметка после конца — «Пара уже закончилась»",
        Date.parse(session2.ends_at) === Date.parse(at(lessonEnd, 0)) &&
          /Пара уже закончилась — обратитесь к преподавателю/.test(
            String(afterEnd),
          ) &&
          /Пара уже закончилась — обратитесь к преподавателю/.test(
            String(afterEndClaim),
          ) &&
          closed2.auto_closed === true &&
          Date.parse(closed2.closed_at) === Date.parse(at(lessonEnd, 0)) &&
          mateRow.status === "absent" &&
          mateRow.method === "qr" &&
          mateRow.marked_by === null &&
          summary2.auto_closed === true &&
          /завершена автоматически/.test(tokenAfterEnd),
        `${afterEnd} | ${JSON.stringify(afterEndClaim)} | ${JSON.stringify(closed2)} | ${JSON.stringify(mateRow)} | ${JSON.stringify(summary2)} | ${tokenAfterEnd}`,
      );
      await setClock(null);

      const audit = await pg.query<AuditRow>(
        `select id, action, table_name, record_id, old_data, new_data, created_at
           from public.audit_log
          where table_name in ('attendance_sessions', 'attendance') order by id`,
      );
      const texts = audit.rows.map((r) => activityText(r, mapped.subjects));
      check(
        "QR: открытие, ручная правка и завершение — в audit_log (без секрета)",
        audit.rows.every(
          (r) => !JSON.stringify(r.new_data).includes("secret"),
        ) &&
          texts.some((t) => t?.startsWith("Открыта отметка по QR: CS-2401")) &&
          texts.some((t) => t?.includes("изменена вручную: Уваж. причина")) &&
          texts.some((t) =>
            t?.startsWith("Отметка по QR завершена: CS-2401"),
          ) &&
          texts.some((t) =>
            t?.startsWith("Отметка по QR завершена автоматически: CS-2401"),
          ),
        texts.filter(Boolean).join(" | "),
      );
    }
  }

  // 13. Ведомость: преподаватель выставляет РК по своей дисциплине, итог — только с экзаменом
  {
    const own = lessonT1[0].subjectId;
    const foreign = app.lessons.find(
      (l) =>
        l.group === "CS-2401" &&
        !app.lessons.some(
          (x) => x.teacherId === "T-001" && x.subjectId === l.subjectId,
        ),
    )?.subjectId;
    await asUser(
      teacherUid,
      `insert into public.grades (student_id, subject_id, semester, rk1, rk2, exam, updated_by)
       values ('ST-24002', '${own}', 1, 81, null, null, '${teacherUid}')
       on conflict (institution_id, student_id, subject_id, academic_year, semester)
       do update set rk1 = excluded.rk1, rk2 = excluded.rk2, exam = excluded.exam`,
    );
    const row = await one<GradeRow & { final: number | null }>(
      `select student_id, subject_id, rk1, rk2, exam, final from public.grades
        where student_id = 'ST-24002' and subject_id = '${own}' and semester = 1`,
    );
    const g = mapGrade(row);
    check(
      "ведомость: преподаватель ставит РК1 без экзамена — итога нет ни в БД, ни в приложении",
      row.rk1 === 81 && row.final === null && gradeFinal(g) === null,
      JSON.stringify(row),
    );
    check(
      "ведомость: оценку по чужой дисциплине поставить нельзя",
      !foreign ||
        (await denied(
          teacherUid,
          `insert into public.grades (student_id, subject_id, semester, rk1, updated_by)
           values ('ST-24002', '${foreign}', 1, 90, '${teacherUid}')`,
        )),
      foreign ?? "нет чужих дисциплин",
    );

    // Семестры (миграция 20261106120000_grade_terms): учебный год — 2026 из
    // настроек; преподаватель пишет в текущий семестр, в прошлый — первые
    // grade_grace_days() дней нового; админ — в любой. Всё — в транзакции
    // с откатом (подмена даты тоже откатится).
    const attempt = async (uid: string, sql: string) => {
      await pg.exec(
        `savepoint term_check;
         select set_config('request.jwt.claim.sub', '${uid}', true);
         set local role authenticated;`,
      );
      try {
        await pg.exec(sql);
        await pg.exec("release savepoint term_check");
        return "";
      } catch (e) {
        const message = String((e as Error).message);
        await pg.exec("rollback to savepoint term_check");
        return message;
      } finally {
        await pg.exec(
          "reset role; select set_config('request.jwt.claim.sub', '', false)",
        );
      }
    };
    const write = (uid: string, year: number, semester: number, rk1: number) =>
      attempt(
        uid,
        `insert into public.grades
           (student_id, subject_id, academic_year, semester, rk1, updated_by)
         values ('ST-24002', '${own}', ${year}, ${semester}, ${rk1}, '${uid}')
         on conflict (institution_id, student_id, subject_id, academic_year, semester)
         do update set rk1 = excluded.rk1`,
      );
    const closed = (r: string) => r.includes(GRADE_TERM_CLOSED());
    const has = (terms: Term[], year: number, semester: number) =>
      terms.some((t) => sameTerm(t, { year, semester }));
    await pg.exec("begin");
    try {
      const grace = await one<{ n: number }>(
        "select public.grade_grace_days() as n",
      );
      check(
        "семестры: льготный срок в базе = GRADE_GRACE_DAYS",
        grace.n === GRADE_GRACE_DAYS,
        `${grace.n} / ${GRADE_GRACE_DAYS}`,
      );
      const years = await one<{ years: string }>(
        "select string_agg(distinct academic_year::text, ',') as years from public.grades",
      );
      check(
        "семестры: ведомость seed — учебный год из настроек (SEED_TERM)",
        years.years === String(SEED_TERM.year),
        years.years,
      );

      await setTermToday(pg, "2026-10-15");
      const own2026 = await write(teacherUid, 2026, 1, 77);
      const key = await one<{ n: number }>(
        `select count(*)::int as n from public.inbox
          where key = 'grade:${own}:2026:1:rk1'`,
      );
      const future = await write(teacherUid, 2026, 2, 70);
      const lastYear = await write(teacherUid, 2025, 2, 70);
      check(
        "семестры: 15.10.2026 преподаватель пишет 1-й семестр 2026, но не 2-й и не прошлый год",
        own2026 === "" && closed(future) && closed(lastYear),
        [own2026, future, lastYear].map((r) => r || "ok").join(" | "),
      );
      check(
        "семестры: уведомление об оценке — ключ с учебным годом (grade:дисциплина:год:семестр:точка)",
        key.n === 1,
        String(key.n),
      );

      // 1-й семестр 2026 начался 31.08: прошлый (2-й 2025) открыт по 29.09
      await setTermToday(pg, "2026-09-29");
      const graceLast = await write(teacherUid, 2025, 2, 70);
      await setTermToday(pg, "2026-09-30");
      const graceOver = await write(teacherUid, 2025, 2, 71);
      check(
        "семестры: прошлый семестр открыт ровно 30 дней (29.09 — да, 30.09 — нет)",
        graceLast === "" && closed(graceOver),
        [graceLast, graceOver].map((r) => r || "ok").join(" | "),
      );

      // 2-й семестр начался 18.01.2027: экзамены 1-го — по 16.02
      await setTermToday(pg, "2027-02-16");
      const exam = await write(teacherUid, 2026, 1, 78);
      const spring = await write(teacherUid, 2026, 2, 79);
      await setTermToday(pg, "2027-02-17");
      const late = await write(teacherUid, 2026, 1, 80);
      const lateUpdate = await attempt(
        teacherUid,
        `update public.grades set rk1 = 81
          where student_id = 'ST-24002' and subject_id = '${own}'
            and academic_year = 2026 and semester = 1`,
      );
      const moved = await attempt(
        teacherUid,
        // В открытый 2-й из закрытого 1-го — тоже нельзя (проверяется и old)
        `update public.grades set semester = 2
          where student_id = 'ST-24002' and subject_id = '${own}'
            and academic_year = 2026 and semester = 1`,
      );
      const admin = await write(adminUid, 2026, 1, 82);
      check(
        "семестры: 2-й семестр — экзамены 1-го до 16.02.2027, 17.02 закрыто (и правка, и перенос строки), админу — всегда",
        exam === "" &&
          spring === "" &&
          closed(late) &&
          closed(lateUpdate) &&
          closed(moved) &&
          admin === "",
        [exam, spring, late, lateUpdate, moved, admin]
          .map((r) => r || "ok")
          .join(" | "),
      );
      const fn = await attempt(
        teacherUid,
        `select public.current_term('${FIRST_INSTITUTION}')`,
      );
      check(
        "семестры: current_term() / grade_term_open() клиенту закрыты",
        /permission denied/.test(fn),
        fn,
      );
    } finally {
      await pg.exec("rollback");
    }
    // Приложение — те же границы (editableTerms по настройкам по умолчанию)
    check(
      "семестры: editableTerms() в приложении = grade_term_open() в базе",
      !has(editableTerms(new Date(2026, 9, 15)), 2025, 2) &&
        has(editableTerms(new Date(2026, 8, 29)), 2025, 2) &&
        !has(editableTerms(new Date(2026, 8, 30)), 2025, 2) &&
        has(editableTerms(new Date(2027, 1, 16)), 2026, 1) &&
        !has(editableTerms(new Date(2027, 1, 17)), 2026, 1) &&
        has(editableTerms(new Date(2027, 1, 17)), 2026, 2),
    );
  }

  // 14. Профиль студента: настройки, аватар (бакет avatars). Ник в интерфейсе
  // больше не используется, но колонка и параметр RPC остались — их правила
  // по-прежнему проверяются здесь
  {
    const rpcError = async (uid: string, sql: string) => {
      try {
        await asUser(uid, sql);
        return "";
      } catch (e) {
        return String((e as Error).message);
      }
    };
    const saved = await asUser<{
      r: { nickname: string; settings: { notify: { grades: boolean } } };
    }>(
      studentUid,
      `select public.update_my_profile('Даник', '{"notify":{"grades":false}}') as r`,
    );
    const link = await rpcError(
      studentUid,
      "select public.update_my_profile('мой сайт blk.kz', null)",
    );
    const short = await rpcError(
      studentUid,
      "select public.update_my_profile('Д', null)",
    );
    const kept = await one<{
      nickname: string;
      grades: string;
      full_name: string;
    }>(
      `select p.nickname, p.settings#>>'{notify,grades}' as grades, s.full_name
         from public.profiles p join public.students s on s.profile_id = p.id
        where p.id = '${studentUid}'`,
    );
    check(
      "профиль: ник и настройки через RPC; ссылки и 1 символ отклоняются; ФИО не меняется",
      saved[0].r.nickname === "Даник" &&
        saved[0].r.settings.notify.grades === false &&
        kept.grades === "false" &&
        /без ссылок/.test(link) &&
        /от 2 до 20/.test(short) &&
        kept.nickname === "Даник" &&
        kept.full_name === "Данияр Сейтказы",
      `${link} · ${short}`,
    );

    const own = `${studentUid}/11111111-2222-4333-8444-555555555555.jpg`;
    const foreignPath = `${teacherUid}/11111111-2222-4333-8444-555555555555.jpg`;
    const uploadOwn = !(await denied(
      studentUid,
      `insert into storage.objects (bucket_id, name, owner) values ('avatars', '${own}', '${studentUid}')`,
    ));
    const uploadForeign = await denied(
      studentUid,
      `insert into storage.objects (bucket_id, name, owner) values ('avatars', '${foreignPath}', '${studentUid}')`,
    );
    const badPath = await rpcError(
      studentUid,
      `select public.set_my_avatar('${foreignPath}')`,
    );
    await asUser(studentUid, `select public.set_my_avatar('${own}')`);
    const teacherSees = await asUser<{ avatar_path: string; n: number }>(
      teacherUid,
      `select avatar_path, (select count(*)::int from storage.objects where bucket_id = 'avatars') as n
         from public.students where id = 'ST-24002'`,
    );
    const teacherSets = await rpcError(
      teacherUid,
      `select public.set_my_avatar(null)`,
    );
    const removed = await asUser<{ old: string }>(
      studentUid,
      "select public.set_my_avatar(null) as old",
    );
    check(
      "аватар: загрузка только в свою папку, путь — только свой, преподаватель видит фото, удаление возвращает старый путь",
      uploadOwn &&
        uploadForeign &&
        /Недопустимый путь/.test(badPath) &&
        teacherSees[0]?.avatar_path === own &&
        teacherSees[0]?.n === 1 &&
        /только студент/.test(teacherSets) &&
        removed[0].old === own,
      JSON.stringify({
        uploadOwn,
        uploadForeign,
        badPath,
        teacherSees,
        teacherSets,
      }),
    );
  }

  // 14а. Фото преподавателя (миграция 20261109120000_teacher_avatar)
  {
    const fails = async (uid: string, sql: string) => {
      try {
        await asUser(uid, sql);
        return "";
      } catch (e) {
        return String((e as Error).message);
      }
    };
    const own = `${teacherUid}/aaaaaaaa-2222-4333-8444-555555555555.jpg`;
    const inStudentFolder = `${studentUid}/aaaaaaaa-2222-4333-8444-555555555555.jpg`;
    const uploadOwn = !(await denied(
      teacherUid,
      `insert into storage.objects (bucket_id, name, owner) values ('avatars', '${own}', '${teacherUid}')`,
    ));
    const uploadStudent = await denied(
      teacherUid,
      `insert into storage.objects (bucket_id, name, owner) values ('avatars', '${inStudentFolder}', '${teacherUid}')`,
    );
    const badPath = await fails(
      teacherUid,
      `select public.set_my_teacher_avatar('${inStudentFolder}')`,
    );
    const byStudent = await fails(
      studentUid,
      `select public.set_my_teacher_avatar('${studentUid}/aaaaaaaa-2222-4333-8444-555555555555.jpg')`,
    );
    await asUser(teacherUid, `select public.set_my_teacher_avatar('${own}')`);
    const seen = await asUser<{ avatar_path: string | null }>(
      teacherUid,
      "select avatar_path from public.teachers where profile_id = auth.uid()",
    );
    const others = await one<{ n: number }>(
      `select count(*)::int as n from public.teachers
        where avatar_path is not null and profile_id is distinct from '${teacherUid}'`,
    );
    const removed = await asUser<{ old: string }>(
      teacherUid,
      "select public.set_my_teacher_avatar(null) as old",
    );
    check(
      "фото преподавателя: только в свою папку и свою запись, студент не может, остальные не затронуты, удаление возвращает старый путь",
      uploadOwn &&
        uploadStudent &&
        /Недопустимый путь/.test(badPath) &&
        /только преподаватель/.test(byStudent) &&
        seen[0]?.avatar_path === own &&
        others.n === 0 &&
        removed[0].old === own,
      JSON.stringify({
        uploadOwn,
        uploadStudent,
        badPath,
        byStudent,
        seen,
        others,
      }),
    );
  }

  // Настройки учреждения: читают все, меняет админ; доли → пересчёт итогов
  // без «новых оценок»; время пар → slot_start/slot_end (QR)
  {
    const settingsError = async (uid: string, sql: string) => {
      try {
        await asUser(uid, sql);
        return "";
      } catch (e) {
        return String((e as Error).message);
      }
    };
    const studentReads = await asUser<{ n: number }>(
      studentUid,
      "select count(*)::int as n from public.institution_settings",
    );
    const teacherUpdated = await asUser<{ id: boolean }>(
      teacherUid,
      "update public.institution_settings set name = 'X' returning institution_id",
    );
    const before = await one<{ updated: string; audit: number }>(
      `select max(updated_at)::text as updated,
              (select count(*)::int from public.audit_log where table_name = 'grades') as audit
         from public.grades`,
    );
    await asUser(
      adminUid,
      "update public.institution_settings set weight_rk1 = 20, weight_rk2 = 20, weight_exam = 60, name = 'Колледж связи', short_name = 'КС'",
    );
    const grades = (
      await pg.query<GradeRow & { final: number | null }>(
        "select student_id, subject_id, rk1, rk2, exam, final from public.grades",
      )
    ).rows;
    const complete = grades.filter(
      (g) => g.rk1 !== null && g.rk2 !== null && g.exam !== null,
    );
    const wrongFinal = complete.filter(
      (g) =>
        g.final !==
        weightedFinal(
          { rk1: g.rk1!, rk2: g.rk2!, exam: g.exam! },
          { rk1: 20, rk2: 20, exam: 60 },
        ),
    );
    const after = await one<{ updated: string; audit: number }>(
      `select max(updated_at)::text as updated,
              (select count(*)::int from public.audit_log where table_name = 'grades') as audit
         from public.grades`,
    );
    const settingsAudit = (
      await pg.query<AuditRow>(
        `select ${COLUMNS.audit} from public.audit_log
          where table_name = 'institution_settings' order by id`,
      )
    ).rows;
    const auditText = activityText(settingsAudit.at(-1)!, mapped.subjects);
    check(
      "настройки учреждения: читают все, меняет только админ; новые доли пересчитывают итоги (без «новых оценок» и строк аудита оценок), в журнале — одна запись",
      studentReads[0]?.n === 1 &&
        teacherUpdated.length === 0 &&
        complete.length > 0 &&
        wrongFinal.length === 0 &&
        before.updated === after.updated &&
        before.audit === after.audit &&
        settingsAudit.length === 1 &&
        auditText ===
          `Настройки учреждения изменены: название и оформление, формула итога (пересчитано итогов: ${Number(
            settingsAudit[0].new_data?.recalculated,
          )})` &&
        Number(settingsAudit[0].new_data?.recalculated) > 0,
      `${auditText} · неверных итогов ${wrongFinal.length} из ${complete.length}`,
    );

    const badSum = await settingsError(
      adminUid,
      "update public.institution_settings set weight_exam = 50",
    );
    const badSlots = await settingsError(
      adminUid,
      `update public.institution_settings set slots = '[{"start": "08:30", "end": "09:50"}]'`,
    );
    const badScale = await settingsError(
      adminUid,
      `update public.institution_settings set grade_scale = '[{"letter": "A", "min": 50, "points": 4}, {"letter": "B", "min": 60, "points": 3}, {"letter": "F", "min": 0, "points": 0}]'`,
    );
    const badAdmission = await settingsError(
      adminUid,
      "update public.institution_settings set final_formula = 'admission', weight_rk1 = 25, weight_rk2 = 15",
    );
    const okInput = { ...DEFAULT_INSTITUTION };
    const badQuality = await settingsError(
      adminUid,
      "update public.institution_settings set quality_score = 0",
    );
    const badAttendance = await settingsError(
      adminUid,
      "update public.institution_settings set attendance_min = 101",
    );
    await asUser(
      adminUid,
      "update public.institution_settings set quality_score = 80, attendance_min = 60",
    );
    const thresholds = await one<{ q: number; a: number }>(
      "select quality_score as q, attendance_min as a from public.institution_settings",
    );
    const thresholdsAudit = (
      await pg.query<AuditRow>(
        `select ${COLUMNS.audit} from public.audit_log
          where table_name = 'institution_settings' order by id desc limit 1`,
      )
    ).rows[0];
    await asUser(
      adminUid,
      "update public.institution_settings set quality_score = 75, attendance_min = 70",
    );
    await asUser(
      adminUid,
      "select public.log_export('analytics', array['ST-24001', 'ST-24002', 'ST-24003'])",
    );
    const analyticsExport = (
      await pg.query<AuditRow>(
        `select ${COLUMNS.audit} from public.audit_log
          where action = 'EXPORT' and table_name = 'analytics' order by id desc limit 1`,
      )
    ).rows[0];
    const exportText = analyticsExport
      ? activityText(analyticsExport, mapped.subjects)
      : null;
    check(
      "пороги аналитики: проверяются базой теми же текстами, пишутся в журнал; выгрузка аналитики — EXPORT analytics",
      badQuality === "Порог качества — целое от 1 до 100" &&
        badAttendance === "Порог посещаемости — целое от 0 до 100%" &&
        institutionError({ ...DEFAULT_INSTITUTION, qualityScore: 0 }) ===
          badQuality &&
        institutionError({ ...DEFAULT_INSTITUTION, attendanceMin: 101 }) ===
          badAttendance &&
        thresholds.q === 80 &&
        thresholds.a === 60 &&
        activityText(thresholdsAudit, mapped.subjects) ===
          "Настройки учреждения изменены: пороги аналитики" &&
        exportText === "Выгрузка аналитики в Excel: в группе риска 3 студента",
      [badQuality, badAttendance, exportText].join(" | "),
    );
    check(
      "настройки учреждения: сумма долей, занятые пары, порядок шкалы и формула допуска проверяются базой теми же текстами",
      badSum === "Сумма долей — 100% (сейчас 90%)" &&
        /есть занятия на \d+-й паре/.test(badSlots) &&
        badScale === "Баллы «от» идут по убыванию без повторов" &&
        badAdmission === "В формуле допуска РК1 и РК2 весят одинаково" &&
        institutionError({
          ...okInput,
          weights: { rk1: 30, rk2: 30, exam: 50 },
        }) === "Сумма долей — 100% (сейчас 110%)" &&
        institutionError(okInput) === null,
      [badSum, badSlots, badScale, badAdmission].join(" | "),
    );

    // Сдвиг расписания звонков: QR-окна и «опоздал» считаются от новых пар
    await asUser(
      adminUid,
      `update public.institution_settings
          set slots = jsonb_set(slots, '{0}', '{"start": "08:00", "end": "09:20"}')`,
    );
    const shifted = await one<{ start: string; ends: string }>(
      `select public.slot_start('${FIRST_INSTITUTION}', 0::smallint)::text as start, public.lesson_ends_at('${FIRST_INSTITUTION}', '2026-10-05', 0::smallint)::text as ends`,
    );
    const lessonSlotError = await settingsError(
      adminUid,
      `insert into public.lessons (day, slot, group_id, subject_id, teacher_id, room_id, type, conflict_ack)
       select 5, 9, 'CS-2401', subject_id, teacher_id, room_id, type, true from public.lessons limit 1`,
    );
    check(
      "настройки учреждения: время пар для QR (slot_start/lesson_ends_at) берётся из настроек; пары вне расписания звонков нет",
      shifted.start === "08:00:00" &&
        Date.parse(shifted.ends) === Date.parse("2026-10-05T09:20:00+05:00") &&
        /Такой пары нет в расписании звонков \(пар: 6\)/.test(lessonSlotError),
      `${JSON.stringify(shifted)} · ${lessonSlotError}`,
    );

    // Вернуть значения по умолчанию (итоги пересчитаются обратно)
    await asUser(
      adminUid,
      `update public.institution_settings
          set weight_rk1 = 30, weight_rk2 = 30, weight_exam = 40, name = '', short_name = '',
              slots = jsonb_set(slots, '{0}', '{"start": "08:30", "end": "09:50"}')`,
    );
    const restored = await one<{ n: number }>(
      "select count(*)::int as n from public.grades where final is distinct from round(0.3 * rk1 + 0.3 * rk2 + 0.4 * exam)",
    );
    check(
      "настройки учреждения: возврат к 30/30/40 возвращает прежние итоги",
      restored.n === 0,
      `расходится ${restored.n}`,
    );
  }

  // 15. Код группы — свободное название: «ИС 2-23 (каз)». Создание,
  // переименование (каскад ссылок), оценки и QR в такой группе. В конце —
  // всё как было (дальше учреждение копируется целиком).
  {
    const FREE = "ИС 2-23";
    const RENAMED = "ИС 2-23 (каз)";
    const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;
    const tryExec = async (sql: string) => {
      try {
        await pg.exec(sql);
        return "";
      } catch (e) {
        return String((e as Error).message);
      }
    };

    // Правила кода: база = groupCodeError() приложения
    const samples = [
      "ПО-21",
      "Бух-101 (каз)",
      "П-22к",
      "  ИС  3-23  ",
      "cs-2402",
      "",
      "   ",
      "Я".repeat(31),
    ];
    const parity = [];
    for (const s of samples) {
      const appOk = groupCodeError(app.groups, s) === null;
      const dbErr = await tryExec(
        `insert into public.groups (id, course, program) values (${sqlText(normalizeGroupCode(s))}, 1, 'Проверка')`,
      );
      if (!dbErr)
        await pg.exec(
          `delete from public.groups where id = ${sqlText(normalizeGroupCode(s))}`,
        );
      if (appOk !== !dbErr) parity.push(`${JSON.stringify(s)}: ${dbErr}`);
    }
    const rawSpaces = await tryExec(
      "insert into public.groups (id, course, program) values ('ИС  3-23', 1, 'Проверка')",
    );
    check(
      "код группы: кириллица, пробелы, скобки — можно; пусто, > 30, дубль без учёта регистра — нет (база = приложение)",
      parity.length === 0 && /groups_id_format/.test(rawSpaces),
      parity.join(" | "),
    );

    // Создание (админ) и группа с парой T-001 сегодня
    const today = await one<{ d: string; dow: number }>(
      `select d::text as d, extract(isodow from d)::int - 1 as dow
         from (select (now() at time zone 'Asia/Almaty')::date
                      + case when extract(isodow from now() at time zone 'Asia/Almaty') = 7
                             then -1 else 0 end as d) x`,
    );
    const subjectId = lessonT1[0].subjectId;
    await asUser(
      adminUid,
      `insert into public.groups (id, course, program) values (${sqlText(FREE)}, 2, 'Информационные системы');
       update public.students set group_id = ${sqlText(FREE)} where id = 'ST-24002';`,
    );
    const free = await one<{ slot: number; room: string }>(`
      select s as slot,
             (select id from public.rooms r where not exists (
                select 1 from public.lessons l
                 where l.day = ${today.dow} and l.slot = s and l.room_id = r.id)
              order by capacity desc limit 1) as room
        from generate_series(0, ${slots().length - 1}) s
       where not exists (select 1 from public.lessons l
                          where l.day = ${today.dow} and l.slot = s and l.teacher_id = 'T-001')
       order by s limit 1`);
    const lessonId = (
      await one<{ id: string }>(`
      insert into public.lessons (day, slot, group_id, subject_id, teacher_id, room_id, type)
      values (${today.dow}, ${free.slot}, ${sqlText(FREE)}, '${subjectId}', 'T-001', '${free.room}', 'lecture')
      returning id`)
    ).id;
    const lab = await one<{ id: string }>(`
      insert into public.assignments (group_id, subject_id, teacher_id, title, deadline)
      values (${sqlText(FREE)}, '${subjectId}', 'T-001', 'Лаба в группе со свободным кодом', now() + interval '3 days')
      returning id`);
    await pg.exec(`
      insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes, status)
      values ('${lab.id}', 'ST-24002', 'lab.pdf', '${lab.id}/ST-24002/lab.pdf', 1024, 'submitted')`);
    const created = await asUser<{ id: string }>(
      studentUid,
      "select group_id as id from public.students where id = 'ST-24002'",
    );

    // Переименование: одна строка админа, ссылки — каскадом; староста — в том
    // же запросе (студенты ещё под старым кодом); сданная работа не мешает
    const auditFrom = (
      await one<{ id: number }>(
        "select coalesce(max(id), 0)::int as id from public.audit_log",
      )
    ).id;
    const renameErr = await asUser(
      adminUid,
      `update public.groups set id = ${sqlText(RENAMED)}, headman_id = 'ST-24002'
        where id = ${sqlText(FREE)}`,
    ).then(
      () => "",
      (e) => String((e as Error).message),
    );
    const after = await one<{
      student: string;
      lesson: string;
      assignment: string;
      headman: string;
      old: number;
    }>(`
      select (select group_id from public.students where id = 'ST-24002') as student,
             (select group_id from public.lessons where id = '${lessonId}') as lesson,
             (select group_id from public.assignments where id = '${lab.id}') as assignment,
             (select headman_id from public.groups where id = ${sqlText(RENAMED)}) as headman,
             (select count(*)::int from public.groups where id = ${sqlText(FREE)}) as old`);
    const renameAudit = (
      await pg.query(
        `select ${COLUMNS.audit} from public.audit_log where id > ${auditFrom} order by id`,
      )
    ).rows as Rows["audit"];
    const renameFeed = mapActivity(renameAudit, app.subjects).map(
      (a) => a.text,
    );
    const dupRenamed = await asUser(
      adminUid,
      "insert into public.groups (id, course, program) values ('ис 2-23 (КАЗ)', 2, 'Дубль')",
    ).then(
      () => false,
      () => true,
    );
    check(
      "группа «ИС 2-23 (каз)»: создание, переименование каскадом (студент, пара, задание со сдачей, староста), дубль в другом регистре — нет",
      created[0]?.id === FREE &&
        renameErr === "" &&
        after.student === RENAMED &&
        after.lesson === RENAMED &&
        after.assignment === RENAMED &&
        after.headman === "ST-24002" &&
        after.old === 0 &&
        dupRenamed,
      renameErr || JSON.stringify(after),
    );
    check(
      "журнал: переименование — одна запись «Группа … переименована в …», без «переведён» и правок пар",
      renameFeed.join(" | ") === `Группа ${FREE} переименована в ${RENAMED}`,
      renameFeed.join(" | "),
    );

    // Оценки: преподаватель ставит по своей дисциплине в переименованной
    // группе, студент видит итог (как в приложении)
    const prevGrade = await one<Record<string, number | null> | undefined>(
      `select rk1, rk2, exam from public.grades
        where student_id = 'ST-24002' and subject_id = '${subjectId}' and semester = 1`,
    );
    await asUser(
      teacherUid,
      `insert into public.grades (student_id, subject_id, semester, rk1, rk2, exam, updated_by)
       values ('ST-24002', '${subjectId}', 1, 88, 92, 95, '${teacherUid}')
       on conflict (institution_id, student_id, subject_id, academic_year, semester)
       do update set rk1 = excluded.rk1, rk2 = excluded.rk2, exam = excluded.exam`,
    );
    const studentView = mapDatabase(await rowsAs(studentUid));
    const result = studentResults(studentView, "ST-24002", SEED_TERM).find(
      (r) => r.subjectId === subjectId,
    );
    const expectedFinal = gradeFinal({ rk1: 88, rk2: 92, exam: 95 });
    check(
      "группа «ИС 2-23 (каз)»: оценки преподавателя видны студенту, итог как в приложении",
      studentView.students.find((s) => s.id === "ST-24002")?.group ===
        RENAMED &&
        result?.final === expectedFinal &&
        expectedFinal !== null,
      JSON.stringify(result && { final: result.final, expectedFinal }),
    );

    // QR: пара переименованной группы — студент отмечается
    const setClock = (iso: string | null) =>
      pg.exec(`create or replace function public.attendance_now()
        returns timestamptz language sql stable set search_path = ''
        as $$ select ${iso ? `'${iso}'::timestamptz` : "now()"} $$`);
    await setClock(
      new Date(
        Date.parse(`${today.d}T${slots()[free.slot].start}:00+05:00`) -
          5 * 60_000,
      ).toISOString(),
    );
    let qr: { status: string; group: string } | string;
    try {
      const session = (
        await asUser<{ s: { id: string } }>(
          teacherUid,
          `select public.open_attendance_session('${lessonId}') as s`,
        )
      )[0].s;
      const token = (
        await asUser<{ t: { token: string } }>(
          teacherUid,
          `select public.attendance_token('${session.id}') as t`,
        )
      )[0].t.token;
      qr = (
        await asUser<{ r: { status: string; group: string } }>(
          studentUid,
          `select public.mark_attendance_qr('${token}', null) as r`,
        )
      )[0].r;
    } catch (e) {
      qr = String((e as Error).message);
    }
    await setClock(null);
    check(
      "группа «ИС 2-23 (каз)»: QR — преподаватель открывает сессию, студент отмечается",
      typeof qr === "object" && qr.status === "present" && qr.group === RENAMED,
      JSON.stringify(qr),
    );

    // Как было
    await pg.exec(`
      delete from public.attendance_sessions where lesson_id = '${lessonId}';
      delete from public.attendance where lesson_id = '${lessonId}';
      delete from public.lessons where id = '${lessonId}';
      delete from public.assignments where id = '${lab.id}';
      update public.groups set headman_id = null where id = ${sqlText(RENAMED)};
      update public.students set group_id = 'CS-2401' where id = 'ST-24002';
      delete from public.groups where id = ${sqlText(RENAMED)};
      ${
        prevGrade
          ? `update public.grades set rk1 = ${prevGrade.rk1 ?? "null"}, rk2 = ${prevGrade.rk2 ?? "null"}, exam = ${prevGrade.exam ?? "null"}
              where student_id = 'ST-24002' and subject_id = '${subjectId}' and semester = 1;`
          : `delete from public.grades where student_id = 'ST-24002' and subject_id = '${subjectId}' and semester = 1;`
      }`);
  }

  // 16. Коды студентов и преподавателей: любой код (как у группы), автокоды
  // без предела 999 — 1000-й студент и преподаватель. В конце — как было.
  {
    const year = String(new Date().getFullYear()).slice(-2);
    const tryAs = (uid: string, sql: string) =>
      asUser(uid, sql).then(
        () => "",
        (e) => String((e as Error).message),
      );
    const studentSql = (id: string, n: number) =>
      `insert into public.students (id, full_name, email, group_id)
       values ('${id.replace(/'/g, "''")}', 'Код Проверка', 'code${n}@blk.test', 'CS-2402')`;
    const teacherSql = (id: string, n: number) =>
      `insert into public.teachers (id, full_name, email, department, position)
       values ('${id.replace(/'/g, "''")}', 'Код Проверка', 'tcode${n}@blk.test', 'Математика', 'Ассистент')`;

    // 999 студентов (ST-25001…ST-25999) и преподаватели до T-999
    await pg.exec(`
      insert into public.students (id, full_name, email, group_id)
      select 'ST-25' || lpad(n::text, 3, '0'), 'Массовый Студент', 'bulk' || n || '@blk.test', 'CS-2402'
        from generate_series(1, 999) n;
      insert into public.teachers (id, full_name, email, department, position)
      select 'T-' || lpad(n::text, 3, '0'), 'Массовый Преподаватель', 'tbulk' || n || '@blk.test', 'Математика', 'Ассистент'
        from generate_series(1, 999) n
       where not exists (select 1 from public.teachers t where t.id = 'T-' || lpad(n::text, 3, '0'));`);
    const ids = async (table: string) =>
      (await pg.query<{ id: string }>(`select id from public.${table}`)).rows;
    const nextStudent = nextStudentId({
      students: await ids("students"),
    } as unknown as Parameters<typeof nextStudentId>[0]);
    const nextTeacher = nextTeacherId(
      (await ids("teachers")) as Parameters<typeof nextTeacherId>[0],
    );
    const studentErr = await tryAs(adminUid, studentSql(nextStudent, 1));
    const teacherErr = await tryAs(adminUid, teacherSql(nextTeacher, 1));
    check(
      "автокоды: 1000-й студент — ST-{год}1000, 1000-й преподаватель — T-1000, база принимает",
      nextStudent === `ST-${year}1000` &&
        nextTeacher === "T-1000" &&
        studentErr === "" &&
        teacherErr === "",
      `${nextStudent} ${studentErr} · ${nextTeacher} ${teacherErr}`,
    );

    // Свободные коды: база = codeError() приложения
    const taken = {
      students: await ids("students"),
      teachers: await ids("teachers"),
    };
    const samples = [
      "2024/017",
      "Студент 17 (каз)",
      "st-24002",
      "t-001",
      "Я".repeat(31),
    ];
    const parity: string[] = [];
    let n = 10;
    for (const kind of ["students", "teachers"] as const)
      for (const s of samples) {
        const appOk = codeError("ID", taken[kind], s) === null;
        const code = normalizeCode(s);
        const err = await tryAs(
          adminUid,
          (kind === "students" ? studentSql : teacherSql)(code, n++),
        );
        if (!err)
          await pg.exec(
            `delete from public.${kind} where id = '${code.replace(/'/g, "''")}'`,
          );
        if (appOk !== !err) parity.push(`${kind} ${JSON.stringify(s)}: ${err}`);
      }
    const rawSpaces = await tryAs(adminUid, studentSql(" ST  1", 99));
    check(
      "коды студентов и преподавателей: любой до 30 символов, дубль без учёта регистра — нет (база = приложение)",
      parity.length === 0 && /students_id_format/.test(rawSpaces),
      parity.join(" | ") || rawSpaces.slice(0, 120),
    );

    await pg.exec(`
      delete from public.students where email like '%@blk.test';
      delete from public.teachers where email like '%@blk.test';`);
  }

  // Realtime
  const published_tables = (
    await pg.query<{ tablename: string }>(
      "select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1",
    )
  ).rows.map((r) => r.tablename);
  check(
    "Realtime: оценки, посещаемость, сдачи, тесты, справки, лента уведомлений в публикации",
    [
      "inbox",
      "attendance",
      "grades",
      "submissions",
      "test_results",
      "tests",
      "dean_requests",
    ].every((t) => published_tables.includes(t)),
    published_tables.join(", "),
  );

  // Мультиарендность: второе учреждение — копия первого с теми же кодами
  // (группы, люди, расписание, оценки…), свои аккаунты. Первое учреждение
  // видит ровно то же, что до копии; второе — то же самое у себя. Дальше
  // rls-test.sql идёт уже на двух учреждениях (и создаёт третье сам).
  {
    const SECOND = "00000000-0000-4000-8000-000000000002";
    const admin2Uid = "00000000-0000-0000-0000-000000000012";
    const teacher2Uid = "00000000-0000-0000-0000-000000000011";
    const student2Uid = "00000000-0000-0000-0000-000000000013";
    await pg.exec(
      "reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{\"aal\": \"aal2\"}', false);",
    );
    const inboxBefore = await one<{ n: number }>(
      `select count(*)::int as n from public.inbox i join public.profiles p on p.id = i.profile_id
        where p.institution_id = '${FIRST_INSTITUTION}'`,
    );
    const before = {
      admin: await rowsAs(adminUid),
      teacher: await rowsAs(teacherUid),
      student: await rowsAs(studentUid),
    };

    // Ссылки на аккаунты не копируются; uuid событий — новые (детерминированно)
    const PROFILE_REFS = new Set([
      "profile_id",
      "marked_by",
      "updated_by",
      "reviewed_by",
      "author_id",
      "processed_by",
      "opened_by",
    ]);
    const columns = async (table: string) =>
      (
        await pg.query<{ name: string; type: string }>(
          `select column_name as name, data_type as type from information_schema.columns
            where table_schema = 'public' and table_name = '${table}'
              and is_generated = 'NEVER'
              and coalesce(identity_generation, '') <> 'ALWAYS'
            order by ordinal_position`,
        )
      ).rows;
    async function copy(table: string, override: Record<string, string> = {}) {
      const cols = await columns(table);
      const exprs = cols.map(({ name, type }) =>
        name in override
          ? override[name]
          : name === "institution_id"
            ? `'${SECOND}'::uuid`
            : type === "uuid"
              ? PROFILE_REFS.has(name)
                ? "null"
                : `md5('${SECOND}:' || ${name}::text)::uuid`
              : name,
      );
      await pg.exec(
        `insert into public.${table} (${cols.map((c) => c.name).join(", ")})
         select ${exprs.join(", ")} from public.${table}
          where institution_id = '${FIRST_INSTITUTION}'`,
      );
    }
    await pg.exec(
      `insert into public.institutions (id, name) values ('${SECOND}', 'Учреждение №2')`,
    );
    await copy("institution_settings");
    await copy("departments");
    await copy("specialties");
    await copy("groups", { curator_id: "null", headman_id: "null" });
    await copy("rooms");
    await copy("subjects");
    await copy("teachers");
    await copy("students");
    await pg.exec(
      `update public.groups g set curator_id = f.curator_id, headman_id = f.headman_id
         from public.groups f
        where g.institution_id = '${SECOND}' and f.institution_id = '${FIRST_INSTITUTION}'
          and f.id = g.id`,
    );
    for (const table of [
      "teacher_subjects",
      "curriculum",
      "lessons",
      "attendance_sessions",
      "attendance",
      "grades",
      "modules",
      "assignments",
      "materials",
      "module_videos",
      "submissions",
      "tests",
      "test_questions",
      "test_question_keys",
      "test_results",
      "test_attempts",
      "notifications",
      "dean_requests",
      "student_private",
      "student_funding",
      "teacher_private",
    ])
      await copy(table);

    // Аккаунты второго: админ, T-001 и ST-24002 — те же коды, что у первого
    await pg.exec(
      `insert into auth.users (id, email) values
         ('${admin2Uid}', 'admin2@blk.test'),
         ('${teacher2Uid}', 'teacher2@blk.test'),
         ('${student2Uid}', 'student2@blk.test');
       update public.profiles set institution_id = '${SECOND}', role = 'admin' where id = '${admin2Uid}';
       update public.profiles set institution_id = '${SECOND}', role = 'teacher' where id = '${teacher2Uid}';
       update public.profiles set institution_id = '${SECOND}', role = 'student' where id = '${student2Uid}';
       update public.teachers set profile_id = '${teacher2Uid}'
        where institution_id = '${SECOND}' and id = 'T-001';
       update public.students set profile_id = '${student2Uid}'
        where institution_id = '${SECOND}' and id = 'ST-24002';`,
    );

    const after = {
      admin: await rowsAs(adminUid),
      teacher: await rowsAs(teacherUid),
      student: await rowsAs(studentUid),
    };
    const copyRows = {
      admin: await rowsAs(admin2Uid),
      teacher: await rowsAs(teacher2Uid),
      student: await rowsAs(student2Uid),
    };
    const sameView = (["admin", "teacher", "student"] as const).filter(
      (role) => stable(before[role]) !== stable(after[role]),
    );
    check(
      "два учреждения: админ, преподаватель и студент первого видят ровно то же, что до второго",
      sameView.length === 0,
      sameView.join(", "),
    );

    // Второе — то же самое у себя: справочники и люди, расписание, итоги, GPA
    const summary = (r: Rows) => {
      const db = mapDatabase(r);
      return stable({
        // Специальность — по названию (uuid копии — свои)
        groups: byId(
          db.groups.map((g) => ({
            ...g,
            specialtyId: groupSpecialty(db, g.id)?.name ?? null,
          })),
        ),
        departments: db.departments.map((d) => d.name),
        specialties: db.specialties.map((x) => [x.code, x.name, x.level]),
        rooms: byId(db.rooms),
        subjects: byId(db.subjects),
        teachers: byId(db.teachers.map((t) => ({ ...t, avatarPath: null }))),
        students: byId(db.students.map((s) => ({ ...s, avatarPath: null }))),
        lessons: db.lessons.map(lessonKey).sort(),
        grades: db.grades
          .map((g) => `${g.studentId}|${g.subjectId}|${gradeFinal(g)}`)
          .sort(),
        attendance: db.attendance.length,
        tests: db.tests.length,
        submissions: db.submissions.length,
        institution: { ...db.institution, updatedAt: null, logoPath: null },
        gpa: db.students.some((s) => s.id === "ST-24002")
          ? studentGpa(db, "ST-24002", SEED_TERM)
          : null,
      });
    };
    const differs = (["admin", "teacher", "student"] as const).filter(
      (role) => summary(after[role]) !== summary(copyRows[role]),
    );
    check(
      "два учреждения: у второго (те же коды) админ, T-001 и ST-24002 видят свою копию — то же, что первое",
      differs.length === 0,
      differs.join(", "),
    );

    const inboxFirst = await one<{ n: number }>(
      `select count(*)::int as n from public.inbox i join public.profiles p on p.id = i.profile_id
        where p.institution_id = '${FIRST_INSTITUTION}'`,
    );
    check(
      "два учреждения: копирование второго не уведомило людей первого",
      inboxFirst.n === inboxBefore.n,
      `${inboxBefore.n} → ${inboxFirst.n}`,
    );
  }

  // scripts/rls-test.sql — тот же скрипт, что запускают в SQL Editor
  {
    const rows = ((
      await pg.exec(
        readFileSync(join(root, "..", "scripts", "rls-test.sql"), "utf8"),
      )
    ).at(-1)?.rows ?? []) as {
      result: string;
      area: string;
      check_name: string;
      detail: string | null;
    }[];
    const notPassed = rows.filter((r) => r.result !== "PASS");
    if (process.env.RLS_AREA)
      for (const r of rows.filter((x) => x.area === process.env.RLS_AREA))
        console.log(r.result, r.check_name, "—", r.detail);
    check(
      "rls-test.sql: все проверки ролей проходят",
      rows.length > 0 && !notPassed.some((r) => r.result === "FAIL"),
      `${rows.length - notPassed.length} из ${rows.length}` +
        notPassed
          .map(
            (r) => `\n    ${r.result} ${r.area}: ${r.check_name} — ${r.detail}`,
          )
          .join(""),
    );
  }

  // Перенос ведомости (20261106120000_grade_terms + _cleanup) на копии базы
  // со старой схемой — как прод до миграции: ни одна оценка, итог, автор и
  // дата не меняются, лента и журнал не пополняются; старый клиент работает
  // между миграцией и деплоем, новый — после очистки
  {
    const GRADE_TERMS = readdirSync(join(SUPABASE_DIR, "migrations"))
      .filter((f) => /^20261106120\d{3}_grade_terms/.test(f))
      .sort();
    const copy = await supabaseLikePglite({ skip: GRADE_TERMS });
    await copy.exec(seedSql);
    // Записи от postgres (как в SQL Editor) — в учреждение №1
    await copy.exec(
      `select set_config('blk.institution', '${FIRST_INSTITUTION}', false)`,
    );
    const apply = (file: string) =>
      copy.exec(readFileSync(join(SUPABASE_DIR, "migrations", file), "utf8"));
    const COLS =
      "id, institution_id, student_id, subject_id, semester, rk1, rk2, exam, final, updated_by, updated_at";
    const snap = async () =>
      JSON.stringify(
        (await copy.query(`select ${COLS} from public.grades order by id`))
          .rows,
      );
    const counts = async () =>
      JSON.stringify(
        (
          await copy.query(
            `select (select count(*)::int from public.grades) grades,
                    (select count(*)::int from public.audit_log) audit,
                    (select count(*)::int from public.inbox) inbox`,
          )
        ).rows[0],
      );
    const upsert = async (conflict: string) => {
      await copy.exec("begin");
      try {
        await copy.exec(
          `insert into public.grades (student_id, subject_id, semester, rk1)
           select student_id, subject_id, semester, 60 from public.grades
            where student_id = 'ST-24002' order by subject_id limit 1
           on conflict (${conflict}) do update set rk1 = excluded.rk1`,
        );
        return "";
      } catch (e) {
        return String((e as Error).message);
      } finally {
        await copy.exec("rollback");
      }
    };

    const before = await snap();
    const countsBefore = await counts();
    await apply(GRADE_TERMS[0]);
    const afterMigration = await snap();
    const years = (
      await copy.query<{ y: number; n: number }>(
        "select academic_year y, count(*)::int n from public.grades group by 1",
      )
    ).rows;
    const oldClient = await upsert(
      "institution_id, student_id, subject_id, semester",
    );
    await apply(GRADE_TERMS[1]);
    const afterCleanup = await snap();
    const countsAfter = await counts();
    const newClient = await upsert(
      "institution_id, student_id, subject_id, academic_year, semester",
    );
    const keys = (
      await copy.query<{ conname: string }>(
        `select conname from pg_constraint
          where conrelid = 'public.grades'::regclass and contype = 'u' order by 1`,
      )
    ).rows.map((r) => r.conname);
    await copy.close();
    check(
      "перенос ведомости на копии базы: все оценки, итоги, авторы и даты — без изменений",
      GRADE_TERMS.length === 2 &&
        before === afterMigration &&
        before === afterCleanup &&
        countsBefore === countsAfter,
      `${GRADE_TERMS.join(", ")} · ${countsBefore} → ${countsAfter}`,
    );
    check(
      "перенос ведомости: каждой строке — учебный год из настроек (2026)",
      years.length === 1 && years[0].y === SEED_TERM.year,
      JSON.stringify(years),
    );
    check(
      "перенос ведомости: старый клиент (ключ без года) работает до очистки, новый — после",
      oldClient === "" &&
        newClient === "" &&
        keys.includes("grades_term_key") &&
        !keys.includes("grades_student_id_subject_id_semester_key"),
      `${oldClient || "ok"} | ${newClient || "ok"} | ${keys.join(", ")}`,
    );
  }

  // Справочники (миграции 20261107…: кафедры, специальности) на копии базы
  // со старой схемой — как прод до миграций: seed без блоков новых таблиц,
  // затем сами миграции. Преподаватели (их updated_at) и журнал не меняются,
  // кафедры — ровно те, что записаны у преподавателей; старый клиент работает
  {
    const DIRECTORIES = readdirSync(join(SUPABASE_DIR, "migrations"))
      .filter((f) => /^20261107120\d{3}_/.test(f))
      .sort();
    // Миграции после справочников (модули) этой копии не нужны
    const LATER = readdirSync(join(SUPABASE_DIR, "migrations")).filter(
      (f) => f > DIRECTORIES[DIRECTORIES.length - 1],
    );
    const copy = await supabaseLikePglite({
      skip: [...DIRECTORIES, ...LATER],
    });
    await copy.exec(withoutNewSchema(seedSql));
    await copy.exec(
      `select set_config('blk.institution', '${FIRST_INSTITUTION}', false)`,
    );
    const apply = (file: string) =>
      copy.exec(readFileSync(join(SUPABASE_DIR, "migrations", file), "utf8"));
    const rowsOf = async (sql: string) =>
      JSON.stringify((await copy.query(sql)).rows);
    // Пустая кафедра у одного преподавателя (бывало в старых данных) — станет null
    await copy.exec(
      "update public.teachers set department = '' where id = (select max(id) from public.teachers)",
    );
    const teachers = () =>
      rowsOf(`select id, institution_id, full_name, email, nullif(btrim(department), '') department,
                     position, status, archived_at, profile_id, created_at, updated_at
                from public.teachers order by id`);
    const auditCount = () =>
      rowsOf("select count(*)::int n from public.audit_log");
    const expectedDepartments = await rowsOf(
      `select distinct department name from public.teachers
        where btrim(department) <> '' order by 1`,
    );
    const teachersBefore = await teachers();
    const auditBefore = await auditCount();

    await apply(DIRECTORIES[0]);
    const departments = await rowsOf(
      "select name from public.departments order by 1",
    );
    const fk = await rowsOf(
      `select conname from pg_constraint
        where conrelid = 'public.teachers'::regclass and conname = 'teachers_department_fkey'`,
    );
    // Старый клиент (до деплоя): та же кафедра — можно, кафедры не из справочника — нет
    const oldClient = async (sql: string) => {
      await copy.exec("begin");
      try {
        await copy.exec(sql);
        return "ok";
      } catch (e) {
        return String((e as Error).message);
      } finally {
        await copy.exec("rollback");
      }
    };
    const oldSame = await oldClient(
      "update public.teachers set department = 'Математика' where id = 'T-001'",
    );
    const oldUnknown = await oldClient(
      "update public.teachers set department = 'Нет такой кафедры' where id = 'T-001'",
    );
    const teachersAfter = await teachers();
    const auditAfter = await auditCount();

    // Специальности групп: программа → специальность (уровень — по типу учреждения)
    const groups = () =>
      rowsOf(`select id, institution_id, course, program, curator_id, headman_id, created_at
                from public.groups order by id`);
    const groupsBefore = await groups();
    const programs = await rowsOf(
      "select id, nullif(btrim(program), '') name from public.groups order by id",
    );
    for (const file of DIRECTORIES.slice(1)) await apply(file);
    const linked = await rowsOf(
      `select g.id, s.name from public.groups g
         left join public.specialties s
           on s.institution_id = g.institution_id and s.id = g.specialty_id
        order by g.id`,
    );
    const created = await rowsOf(
      "select distinct level, code, duration_months from public.specialties",
    );
    const groupsAfter = await groups();
    const auditAll = await auditCount();
    // Старый клиент (до деплоя): группа с программой, без специальности
    const oldGroup = await oldClient(
      "insert into public.groups (id, course, program) values ('СТАР-1', 1, 'Старая программа')",
    );
    await copy.close();
    check(
      "перенос специальностей: у каждой группы — специальность её прежней программы (без кода и срока, бакалавриат)",
      DIRECTORIES.length === 3 &&
        linked === programs &&
        created ===
          JSON.stringify([
            { level: "bachelor", code: null, duration_months: null },
          ]),
      `${linked} · ${created}`,
    );
    check(
      "перенос специальностей: группы и журнал — без изменений, старый клиент создаёт группу с программой",
      groupsBefore === groupsAfter &&
        auditAll === auditBefore &&
        oldGroup === "ok",
      `журнал ${auditBefore} → ${auditAll} · ${oldGroup}`,
    );
    check(
      "перенос кафедр на копии базы: кафедры = записанные у преподавателей",
      DIRECTORIES.length >= 1 &&
        departments === expectedDepartments &&
        JSON.parse(departments).length === app.departments.length &&
        fk.includes("teachers_department_fkey"),
      `${DIRECTORIES.join(", ")} · ${departments}`,
    );
    check(
      "перенос кафедр: преподаватели, их updated_at и журнал — без изменений (пустая кафедра → null)",
      teachersBefore === teachersAfter && auditBefore === auditAfter,
      `журнал ${auditBefore} → ${auditAfter}`,
    );
    check(
      "перенос кафедр: старый клиент меняет кафедру на существующую, неизвестную база не принимает",
      oldSame === "ok" && /foreign key/i.test(oldUnknown),
      `${oldSame} | ${oldUnknown}`,
    );
  }

  // Модули (20261108120000_modules) на копии базы со старой схемой — как прод
  // до миграции: seed без блока модулей, затем миграция. Задания, материалы,
  // сдачи, журнал и уведомления не меняются; задания и файлы групп — в
  // «Материалы курса» своей группы × дисциплины; студент видит то же, что до
  // миграции; старый клиент создаёт задание, материал и сдачу как раньше
  {
    const MODULES = readdirSync(join(SUPABASE_DIR, "migrations")).filter((f) =>
      /^20261108120000_modules/.test(f),
    );
    // Справки переопределяют storage_used() модулей, индексы скорости — по
    // таблицам модулей: этой копии не нужны
    const AFTER_MODULES = readdirSync(join(SUPABASE_DIR, "migrations")).filter(
      (f) =>
        /^20261111120100_certificates|^20261114120000_perf_indexes|^20261128120000_exams|^20261129120000_exam_reminders|^20261130120000_exam_bank|^20261130130000_exam_bank_limits|^20261130140000_exam_shuffle|^20261201120000_curator_group|^20261202120\d{3}_telegram/.test(f),
    );
    const copy = await supabaseLikePglite({
      skip: [...MODULES, ...AFTER_MODULES],
    });
    await copy.exec(withoutNewSchema(seedSql, ["modules"]));
    await copy.exec(
      `select set_config('blk.institution', '${FIRST_INSTITUTION}', false)`,
    );
    const rowsOf = async (sql: string) =>
      JSON.stringify((await copy.query(sql)).rows);
    const studentUid = "00000000-0000-0000-0000-0000000000a2";
    const teacherUid = "00000000-0000-0000-0000-0000000000a1";
    await copy.exec(`
      select set_config('request.jwt.claims', '{"aal": "aal2"}', false);
      insert into auth.users (id, email) values ('${teacherUid}', 'b.sarsenbaev@blk.edu'),
                                                ('${studentUid}', 'd.seitkazy@blk.edu');
      update public.profiles set role = 'teacher', institution_id = '${FIRST_INSTITUTION}' where id = '${teacherUid}';
      update public.profiles set role = 'student', institution_id = '${FIRST_INSTITUTION}' where id = '${studentUid}';
      update public.teachers set profile_id = '${teacherUid}' where id = 'T-001';
      update public.students set profile_id = '${studentUid}' where id = 'ST-24002';`);
    const as = async <T>(uid: string, sql: string): Promise<T> => {
      await copy.exec(
        `select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`,
      );
      try {
        return JSON.parse(JSON.stringify((await copy.query(sql)).rows)) as T;
      } finally {
        await copy.exec(
          "reset role; select set_config('request.jwt.claim.sub', '', false);",
        );
      }
    };
    const studentView = () =>
      as(
        studentUid,
        `select (select json_agg(id order by id) from public.assignments) a,
                (select json_agg(id order by id) from public.materials) m`,
      );
    const data = () =>
      rowsOf(`select
        (select json_agg(a order by a.id) from (select id, institution_id, subject_id, group_id, teacher_id, title,
                description, deadline, created_at, max_score from public.assignments) a) a,
        (select json_agg(m order by m.id) from (select id, institution_id, teacher_id, subject_id, group_id,
                assignment_id, category, name, storage_path, size_bytes, created_at from public.materials) m) m,
        (select json_agg(s order by s.id) from (select id, assignment_id, student_id, file_name, storage_path,
                size_bytes, status, grade, feedback, submitted_at, reviewed_at, updated_at from public.submissions) s) s,
        (select count(*) from public.audit_log) audit,
        (select count(*) from public.inbox) inbox`);
    const tuples = await rowsOf(
      `select distinct teacher_id, group_id, subject_id from (
         select teacher_id, group_id, subject_id from public.assignments
         union all
         select teacher_id, group_id, subject_id from public.materials
          where assignment_id is null and group_id is not null and subject_id is not null) x
        order by 1, 2, 3`,
    );
    const before = await data();
    const seenBefore = await studentView();

    await copy.exec(
      readFileSync(join(SUPABASE_DIR, "migrations", MODULES[0]), "utf8"),
    );
    const after = await data();
    const seenAfter = await studentView();
    const modules = await rowsOf(
      `select teacher_id, group_id, subject_id from public.modules
        where title = 'Материалы курса' and position = 1 and not hidden and checkpoint is null
        order by 1, 2, 3`,
    );
    const moduleCount = await rowsOf(
      "select count(*)::int n from public.modules",
    );
    const misplaced = await rowsOf(
      `select 'assignment ' || a.id from public.assignments a
         join public.modules m on m.id = a.module_id
        where (m.teacher_id, m.group_id, m.subject_id) <> (a.teacher_id, a.group_id, a.subject_id)
       union all
       select 'material ' || mt.id from public.materials mt
         left join public.assignments a on a.id = mt.assignment_id
         left join public.modules m on m.id = mt.module_id
        where case when mt.assignment_id is not null then mt.module_id is distinct from a.module_id
                   when mt.group_id is null then mt.module_id is not null
                   else (m.teacher_id, m.group_id, m.subject_id)
                          is distinct from (mt.teacher_id, mt.group_id, mt.subject_id) end`,
    );
    // Старый клиент (до деплоя): задание и материал группы без модуля, сдача файлом
    const oldClient = async (uid: string, sql: string) => {
      await copy.exec("begin");
      try {
        await copy.exec(
          `select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`,
        );
        return JSON.stringify((await copy.query(sql)).rows);
      } catch (e) {
        return String((e as Error).message);
      } finally {
        await copy.exec("rollback");
      }
    };
    const oldAssignment = await oldClient(
      teacherUid,
      `insert into public.assignments (subject_id, group_id, teacher_id, title, deadline)
       values ('algo', 'CS-2401', 'T-001', 'Старый клиент', now() + interval '3 days')
       returning (select m.title from public.modules m where m.id = module_id) as module`,
    );
    const oldMaterial = await oldClient(
      teacherUid,
      `insert into public.materials (teacher_id, group_id, category, name, storage_path, size_bytes)
       values ('T-001', 'CS-2401', 'lecture', 'old.pdf', '${FIRST_INSTITUTION}/T-001/old.pdf', 10)
       returning (select m.title from public.modules m where m.id = module_id) as module`,
    );
    const lab4 = demoUuid(3, 3);
    const oldSubmission = await oldClient(
      studentUid,
      `insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes)
       values ('${lab4}', 'ST-24002', 'x.py', '${lab4}/ST-24002/x.py', 10)
       returning status`,
    );
    await copy.close();
    check(
      "перенос модулей на копии базы: «Материалы курса» на каждого преподавателя × группу × дисциплину, задания и файлы — в своём",
      MODULES.length === 1 &&
        modules === tuples &&
        moduleCount === JSON.stringify([{ n: JSON.parse(tuples).length }]) &&
        misplaced === "[]",
      `${MODULES.join(", ")} · модулей ${moduleCount} · не на месте ${misplaced}`,
    );
    check(
      "перенос модулей: задания, материалы, сдачи, журнал и уведомления — без изменений; студент видит то же",
      before === after &&
        JSON.stringify(seenBefore) === JSON.stringify(seenAfter),
      `${JSON.stringify(seenBefore)} → ${JSON.stringify(seenAfter)}`,
    );
    check(
      "перенос модулей: старый клиент создаёт задание и материал группы (→ «Материалы курса») и сдаёт файлом",
      oldAssignment === '[{"module":"Материалы курса"}]' &&
        oldMaterial === '[{"module":"Материалы курса"}]' &&
        oldSubmission === '[{"status":"submitted"}]',
      `${oldAssignment} | ${oldMaterial} | ${oldSubmission}`,
    );
  }

  console.log(results.join("\n"));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
