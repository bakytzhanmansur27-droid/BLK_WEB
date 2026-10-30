/**
 * Генерирует supabase/seed.sql из единого источника демо-данных (lib/data/seed.ts).
 *
 *   npm run db:seed-sql
 *
 * Приложение (localStorage) и база получают одних и тех же людей, группы,
 * расписание, оценки и посещаемость. Меняете демо-данные — перегенерируйте seed.
 * Перед записью файл проверяет согласованность данных и падает при ошибке.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  attendancePercent,
  computeGpa,
  defaultModule,
  finalResults,
  finalScore,
  groupRoster,
  lessonConflictDetails,
  letter,
  parseIsoDate,
  studentResults,
  weekdayIndex,
  type Database,
} from "../lib/data";
import { createSeed, DATA_VERSION, SEED_TERM } from "../lib/data/seed";
import {
  DOCUMENT_TYPE_TO_DB,
  CONTROL_FORM_TO_DB,
  STUDY_FORM_TO_DB,
  FUNDING_TO_DB,
  TEST_KIND_TO_DB,
  LESSON_TYPE_TO_DB as LESSON_TYPE,
  MATERIAL_CATEGORY_TO_DB,
  MODULE_CHECKPOINT_TO_DB,
  NOTIFICATION_TYPE_TO_DB,
  recipientToDb,
  REQUEST_FORMAT_TO_DB,
  REQUEST_STATUS_TO_DB,
  requestNumber,
  ROOM_TYPE_TO_DB,
  specialtyToDb,
  SUBMISSION_STATUS_TO_DB,
  STUDENT_STATUS_TO_DB as STUDENT_STATUS,
  TEACHER_STATUS_TO_DB as TEACHER_STATUS,
} from "../lib/data/supabase-map";
import { newSchemaBlock } from "./support/seed-blocks";

const SUPABASE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "supabase",
);
const OUT = join(SUPABASE_DIR, "seed.sql");
/** Учреждение №1 — все демо-данные (миграция 20261025120000_institutions). */
const FIRST_INSTITUTION = "00000000-0000-4000-8000-000000000001";
/** Только модули кабинетов — для базы, залитой прежним seed.sql. */
const OUT_MODULES = join(SUPABASE_DIR, "seed_modules.sql");
/** Кураторы, старосты, корпуса и типы аудиторий — для базы с прежним seed. */
const OUT_DIRECTORIES = join(SUPABASE_DIR, "seed_directories.sql");

// Приложение хранит русские подписи, база — значения enum: соответствие
// общее с Supabase-реализацией DataApi (lib/data/supabase-map.ts).

/** «L-001» → стабильный uuid: перегенерация seed не меняет id занятий. */
function lessonUuid(id: string) {
  const n = Number(id.replace(/\D/g, ""));
  if (!Number.isInteger(n)) throw new Error(`Неожиданный id занятия: ${id}`);
  return `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

// ─── SQL-литералы ──────────────────────────────────────────────────────────
type Value = string | number | boolean | null | undefined | { raw: string };
/** Тип теста (не «Обычный») — колонка новой миграции, блок student. */
function testKindSql(db: Database) {
  return db.tests
    .filter((t) => t.kind !== "Обычный")
    .map(
      (t) =>
        `update public.tests set kind = ${lit(TEST_KIND_TO_DB[t.kind])} where id = ${lit(t.id)}::uuid;`,
    )
    .join("\n");
}

/** Форма контроля плана — одним update (колонка новой миграции, блок student). */
function curriculumControlSql(db: Database) {
  const rows = db.curriculum.flatMap((c) =>
    c.control
      ? [`    (${lit(c.id)}::uuid, ${lit(CONTROL_FORM_TO_DB[c.control])})`]
      : [],
  );
  if (!rows.length) return "";
  return `update public.curriculum c set control = v.control
  from (values
${rows.join(",\n")}
  ) v (id, control)
 where c.id = v.id;`;
}

/** Форма обучения групп (миграция 20261111120000_group_study_form). */
function groupStudyFormSql(db: Database) {
  return db.groups
    .filter((g) => g.studyForm)
    .map(
      (g) =>
        `update public.groups set study_form = ${lit(STUDY_FORM_TO_DB[g.studyForm!])} where id = ${lit(g.id)};`,
    )
    .join("\n");
}

function lit(v: Value): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "object") return v.raw;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  return `'${v.replace(/'/g, "''")}'`;
}
const cast = (value: string, type: string) => ({
  raw: `${lit(value)}::${type}`,
});

function insert(
  table: string,
  columns: string[],
  rows: Value[][],
  chunk = 500,
) {
  if (!rows.length) return "";
  const parts: string[] = [];
  for (let i = 0; i < rows.length; i += chunk) {
    const values = rows
      .slice(i, i + chunk)
      .map((r) => `  (${r.map(lit).join(", ")})`)
      .join(",\n");
    parts.push(
      `insert into public.${table} (${columns.join(", ")}) values\n${values};`,
    );
  }
  return parts.join("\n\n");
}

// ─── Проверки согласованности ──────────────────────────────────────────────
function validate(db: Database) {
  const errors: string[] = [];
  const has = <T extends { id: string }>(list: T[], id: string) =>
    list.some((x) => x.id === id);

  for (const s of db.students) {
    if (!has(db.groups, s.group))
      errors.push(`Студент ${s.id}: нет группы ${s.group}`);
  }
  for (const n of db.notifications) {
    const { group_id } = recipientToDb(n.recipient);
    if (group_id && !has(db.groups, group_id))
      errors.push(`Рассылка «${n.title}»: нет группы ${group_id}`);
  }
  const teaches = (teacherId: string, group: string, subjectId: string) =>
    db.lessons.some(
      (l) =>
        l.teacherId === teacherId &&
        l.group === group &&
        l.subjectId === subjectId,
    );
  for (const a of db.assignments) {
    if (!teaches(a.teacherId, a.group, a.subjectId))
      errors.push(
        `Задание «${a.title}»: ${a.teacherId} не ведёт ${a.subjectId} у ${a.group}`,
      );
  }
  for (const s of db.submissions) {
    const a = db.assignments.find((x) => x.id === s.assignmentId);
    const st = db.students.find((x) => x.id === s.studentId);
    if (!a || !st) errors.push(`Сдача ${s.id}: нет задания или студента`);
    else if (st.group !== a.group)
      errors.push(`Сдача ${s.id}: ${st.id} не из группы ${a.group}`);
  }
  for (const s of db.submissions)
    if (s.storagePath && s.answer)
      errors.push(
        `Сдача ${s.id}: файл и текст — seed вставляет текст только у сдач без файла`,
      );
  for (const a of db.assignments) {
    const m = db.modules.find((x) => x.id === a.moduleId);
    if (
      m?.teacherId !== a.teacherId ||
      m.group !== a.group ||
      m.subjectId !== a.subjectId
    )
      errors.push(
        `Задание «${a.title}»: модуль не того преподавателя/группы/дисциплины`,
      );
    if (!defaultModule(db, a.teacherId, a.group, a.subjectId))
      errors.push(
        `Задание «${a.title}»: у группы × дисциплины нет модуля — база создаст «Материалы курса»`,
      );
  }
  for (const m of db.materials) {
    const mod = db.modules.find((x) => x.id === m.moduleId);
    const a = db.assignments.find((x) => x.id === m.assignmentId);
    if (
      m.assignmentId
        ? m.moduleId !== a?.moduleId
        : m.group
          ? mod?.id !==
            defaultModule(db, m.teacherId, m.group, m.subjectId ?? "")?.id
          : m.moduleId !== null
    )
      errors.push(`Материал «${m.name}»: модуль не тот, что выберет база`);
  }
  for (const t of db.tests) {
    if (!teaches(t.teacherId, t.group, t.subjectId))
      errors.push(
        `Тест «${t.title}»: ${t.teacherId} не ведёт ${t.subjectId} у ${t.group}`,
      );
  }
  for (const r of db.testResults) {
    const t = db.tests.find((x) => x.id === r.testId);
    const st = db.students.find((x) => x.id === r.studentId);
    if (!t || st?.group !== t.group)
      errors.push(`Результат ${r.id}: студент не из группы теста`);
  }
  for (const m of db.materials) {
    const a = db.assignments.find((x) => x.id === m.assignmentId);
    if (
      m.assignmentId &&
      (a?.teacherId !== m.teacherId ||
        a.group !== m.group ||
        a.subjectId !== m.subjectId)
    )
      errors.push(
        `Материал «${m.name}»: задание не того преподавателя/группы/дисциплины`,
      );
    if (m.group && !has(db.groups, m.group))
      errors.push(`Материал «${m.name}»: нет группы ${m.group}`);
  }
  for (const g of db.groups) {
    if (g.specialtyId && !has(db.specialties, g.specialtyId))
      errors.push(`Группа ${g.id}: нет специальности ${g.specialtyId}`);
    if (g.curatorId && !has(db.teachers, g.curatorId))
      errors.push(`Группа ${g.id}: нет куратора ${g.curatorId}`);
    const head = db.students.find((x) => x.id === g.headmanId);
    if (g.headmanId && head?.group !== g.id)
      errors.push(`Группа ${g.id}: староста ${g.headmanId} не из группы`);
  }
  const planKeys = new Set<string>();
  for (const c of db.curriculum) {
    const key = `${c.group}:${c.subjectId}:${c.semester}`;
    if (planKeys.has(key)) errors.push(`Учебный план: повтор ${key}`);
    planKeys.add(key);
    if (!has(db.groups, c.group) || !has(db.subjects, c.subjectId))
      errors.push(`Учебный план ${key}: нет группы или дисциплины`);
    if (c.teacherId && !has(db.teachers, c.teacherId))
      errors.push(`Учебный план ${key}: нет преподавателя ${c.teacherId}`);
  }
  for (const s of db.specialties)
    if (s.departmentId && !has(db.departments, s.departmentId))
      errors.push(`Специальность «${s.name}»: нет кафедры ${s.departmentId}`);
  for (const t of db.teachers) {
    if (t.department && !db.departments.some((d) => d.name === t.department))
      errors.push(`Преподаватель ${t.id}: нет кафедры «${t.department}»`);
    for (const sub of t.subjectIds)
      if (!has(db.subjects, sub))
        errors.push(`Преподаватель ${t.id}: нет дисциплины ${sub}`);
  }
  for (const l of db.lessons) {
    if (!has(db.groups, l.group))
      errors.push(`Занятие ${l.id}: нет группы ${l.group}`);
    if (!has(db.subjects, l.subjectId))
      errors.push(`Занятие ${l.id}: нет дисциплины ${l.subjectId}`);
    if (!has(db.teachers, l.teacherId))
      errors.push(`Занятие ${l.id}: нет преподавателя ${l.teacherId}`);
    if (!has(db.rooms, l.roomId))
      errors.push(`Занятие ${l.id}: нет аудитории ${l.roomId}`);
  }
  // Демо-расписание без конфликтов — иначе seed.sql не пройдёт триггер
  // lessons_check_conflicts (та же проверка, что lessonConflictDetails)
  for (const l of db.lessons)
    for (const c of lessonConflictDetails(db, l, l.id))
      errors.push(`Конфликт расписания ${l.id}: ${c.text}`);
  // Оценки есть у каждого активного студента по каждой дисциплине его группы
  for (const s of db.students.filter((x) => x.status === "Активен")) {
    const subjects = new Set(
      db.lessons.filter((l) => l.group === s.group).map((l) => l.subjectId),
    );
    for (const sub of subjects)
      if (!db.grades.some((g) => g.studentId === s.id && g.subjectId === sub))
        errors.push(`Нет оценок: ${s.id} × ${sub}`);
  }
  for (const g of db.grades) {
    if (!has(db.students, g.studentId))
      errors.push(`Оценка: нет студента ${g.studentId}`);
    for (const v of [g.rk1, g.rk2, g.exam])
      if (v !== null && (v < 0 || v > 100))
        errors.push(`Оценка вне 0–100: ${g.studentId} × ${g.subjectId}`);
  }
  // Посещаемость: студент из группы занятия, дата совпадает с днём недели (как триггер в БД)
  const today = new Date();
  for (const r of db.attendance) {
    const lesson = db.lessons.find((l) => l.id === r.lessonId);
    const student = db.students.find((s) => s.id === r.studentId);
    if (!lesson || !student) {
      errors.push(`Посещаемость: битая ссылка ${r.lessonId} / ${r.studentId}`);
      continue;
    }
    if (student.group !== lesson.group)
      errors.push(
        `Посещаемость: ${r.studentId} не из группы занятия ${r.lessonId}`,
      );
    const date = parseIsoDate(r.date);
    if (weekdayIndex(date) !== lesson.day)
      errors.push(
        `Посещаемость: ${r.date} не совпадает с днём занятия ${r.lessonId}`,
      );
    if (date > today) errors.push(`Посещаемость в будущем: ${r.date}`);
  }

  if (errors.length) {
    throw new Error(
      `Демо-данные несогласованы (${errors.length}):\n  ${errors.slice(0, 20).join("\n  ")}`,
    );
  }
}

// ─── Генерация ─────────────────────────────────────────────────────────────
/** Кураторы и старосты — после преподавателей и студентов (ссылки из groups). */
function groupLinksSql(db: Database) {
  return db.groups
    .filter((g) => g.curatorId || g.headmanId)
    .map(
      (g) =>
        `update public.groups set curator_id = ${lit(g.curatorId)}, headman_id = ${lit(g.headmanId)} where id = ${lit(g.id)};`,
    )
    .join("\n");
}

function generate(db: Database) {
  const sections = [
    // Кураторы и старосты — ниже, когда преподаватели и студенты уже есть
    // program — прежняя колонка (название специальности): seed применяется и
    // к копии базы до миграций справочников, их перенос проверяет verify-seed
    insert(
      "groups",
      ["id", "course", "program"],
      db.groups.map((g) => [
        g.id,
        g.course,
        db.specialties.find((s) => s.id === g.specialtyId)?.name ?? "",
      ]),
    ),
    insert(
      "rooms",
      ["id", "name", "capacity", "building", "type"],
      db.rooms.map((r) => [
        r.id,
        r.name,
        r.capacity,
        r.building,
        cast(ROOM_TYPE_TO_DB[r.type], "public.room_type"),
      ]),
    ),
    insert(
      "subjects",
      ["id", "name", "credits"],
      db.subjects.map((s) => [s.id, s.name, s.credits]),
    ),
    // Кафедры — до преподавателей (teachers.department ссылается на название),
    // специальности — до групп
    newSchemaBlock(
      [
        insert(
          "departments",
          ["id", "name"],
          db.departments.map((d) => [cast(d.id, "uuid"), d.name]),
        ),
        insert(
          "specialties",
          ["id", "code", "name", "department_id", "level", "duration_months"],
          db.specialties.map((s) => {
            const row = specialtyToDb(s);
            return [
              cast(s.id, "uuid"),
              row.code,
              row.name,
              row.department_id ? cast(row.department_id, "uuid") : null,
              row.level,
              row.duration_months,
            ];
          }),
        ),
        db.groups
          .filter((g) => g.specialtyId)
          .map(
            (g) =>
              `update public.groups set specialty_id = ${lit(g.specialtyId)}::uuid where id = ${lit(g.id)};`,
          )
          .join("\n"),
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
    insert(
      "teachers",
      ["id", "full_name", "email", "department", "position", "status"],
      db.teachers.map((t) => [
        t.id,
        t.name,
        t.email,
        t.department || null,
        t.position,
        cast(TEACHER_STATUS[t.status], "public.teacher_status"),
      ]),
    ),
    // Телефон — только админу (миграция 20261019120000_private_contacts)
    insert(
      "teacher_private",
      ["teacher_id", "phone"],
      db.teachers.flatMap((t) => (t.phone ? [[t.id, t.phone]] : [])),
    ),
    insert(
      "teacher_subjects",
      ["teacher_id", "subject_id"],
      db.teachers.flatMap((t) => t.subjectIds.map((s) => [t.id, s])),
    ),
    insert(
      "students",
      ["id", "full_name", "email", "group_id", "status"],
      db.students.map((s) => [
        s.id,
        s.name,
        s.email,
        s.group,
        cast(STUDENT_STATUS[s.status], "public.student_status"),
      ]),
    ),
    insert(
      "student_private",
      ["student_id", "iin"],
      db.students.flatMap((s) => (s.iin ? [[s.id, s.iin]] : [])),
    ),
    // Основа обучения (миграция 20261110120000_student_funding)
    newSchemaBlock(
      insert(
        "student_funding",
        ["student_id", "funding"],
        db.students.flatMap((s) =>
          s.funding ? [[s.id, FUNDING_TO_DB[s.funding]]] : [],
        ),
      ),
      "student",
    ),
    groupLinksSql(db),
    insert(
      "curriculum",
      [
        "id",
        "group_id",
        "subject_id",
        "teacher_id",
        "semester",
        "hours",
        "credits",
      ],
      db.curriculum.map((c) => [
        cast(c.id, "uuid"),
        c.group,
        c.subjectId,
        c.teacherId,
        c.semester,
        c.hours,
        c.credits,
      ]),
    ),
    // Форма контроля (миграция 20261110120100_curriculum_control)
    newSchemaBlock(curriculumControlSql(db), "student"),
    // Форма обучения групп (миграция 20261111120000_group_study_form)
    newSchemaBlock(groupStudyFormSql(db), "certificates"),
    insert(
      "lessons",
      [
        "id",
        "day",
        "slot",
        "group_id",
        "subject_id",
        "teacher_id",
        "room_id",
        "type",
      ],
      db.lessons.map((l) => [
        cast(lessonUuid(l.id), "uuid"),
        l.day,
        l.slot,
        l.group,
        l.subjectId,
        l.teacherId,
        l.roomId,
        cast(LESSON_TYPE[l.type], "public.lesson_type"),
      ]),
    ),
    // final не вставляем — его ставит триггер grades_set_final; academic_year —
    // триггер grades_term из настроек учреждения (seed.sql применяется и к базе
    // до миграции 20261106120000_grade_terms — проверка переноса в verify-seed)
    insert(
      "grades",
      ["student_id", "subject_id", "semester", "rk1", "rk2", "exam"],
      db.grades.map((g) => [
        g.studentId,
        g.subjectId,
        g.semester,
        g.rk1,
        g.rk2,
        g.exam,
      ]),
    ),
    insert(
      "attendance",
      ["lesson_id", "date", "student_id", "present", "score", "marked_at"],
      db.attendance.map((r) => [
        cast(lessonUuid(r.lessonId), "uuid"),
        cast(r.date, "date"),
        r.studentId,
        r.present,
        r.score ?? null,
        cast(`${r.markedAt}+05:00`, "timestamptz"),
      ]),
    ),
  ];
  return `-- =============================================================================
-- Демо-данные BLK_WEB. СГЕНЕРИРОВАНО scripts/seed.ts из lib/data/seed.ts
-- (DATA_VERSION ${DATA_VERSION}) — не править вручную, а перегенерировать:
--   npm run db:seed-sql
--
-- Рассчитан на пустую базу после миграций (supabase db reset выполняет его сам).
-- Учётные записи (auth.users / profiles) не создаются — после регистрации и
-- подтверждения email они привязываются к записям по email (link_person()).
-- =============================================================================

begin;

-- Учреждение №1 (миграция 20261025120000_institutions): institution_id по умолчанию
select set_config('blk.institution', '${FIRST_INSTITUTION}', true);

do $$
begin
  if exists (select 1 from public.students) or exists (select 1 from public.lessons) then
    raise exception 'seed.sql рассчитан на пустую базу: в students/lessons уже есть данные';
  end if;
end;
$$;

${sections.filter(Boolean).join("\n\n")}

${notificationsSql(db)}

${moduleSections(db)}

-- Заполнение базы — не действие пользователя: убираем записи аудита от seed
truncate public.audit_log;

commit;
`;
}

/** История рассылок центра оповещений (автор — не пользователь, null). */
function notificationsSql(db: Database) {
  return insert(
    "notifications",
    [
      "title",
      "message",
      "type",
      "audience",
      "group_id",
      "status",
      "created_at",
    ],
    db.notifications.map((n) => {
      const { audience, group_id } = recipientToDb(n.recipient);
      return [
        n.title,
        n.message,
        cast(NOTIFICATION_TYPE_TO_DB[n.type], "public.notification_type"),
        cast(audience, "public.notification_audience"),
        group_id,
        cast(
          n.status === "Доставлено" ? "delivered" : "sent",
          "public.notification_status",
        ),
        cast(n.createdAt, "timestamptz"),
      ];
    }),
  );
}

const json = (v: unknown) => cast(JSON.stringify(v), "jsonb");
const smallintArray = (v: number[]) => cast(`{${v.join(",")}}`, "smallint[]");

/**
 * Сдачи; колонка answer (миграция 20261108120000_modules) — только если есть
 * текст, иначе вставка подходит и старой схеме. reviewed_by — null:
 * проверяющих учётных записей в seed нет.
 */
function submissionsInsert(list: Database["submissions"]) {
  const withAnswer = list.some((s) => s.answer);
  return insert(
    "submissions",
    [
      "id",
      "assignment_id",
      "student_id",
      "file_name",
      "storage_path",
      "size_bytes",
      ...(withAnswer ? ["answer"] : []),
      "status",
      "grade",
      "feedback",
      "submitted_at",
      "reviewed_at",
    ],
    list.map((s) => [
      cast(s.id, "uuid"),
      cast(s.assignmentId, "uuid"),
      s.studentId,
      s.fileName,
      s.storagePath,
      s.size,
      ...(withAnswer ? [s.answer || null] : []),
      cast(SUBMISSION_STATUS_TO_DB[s.status], "public.submission_status"),
      s.grade,
      s.feedback || null,
      cast(s.submittedAt, "timestamptz"),
      s.status === "На проверке" ? null : cast(s.submittedAt, "timestamptz"),
    ]),
  );
}

/**
 * Модули кабинетов: модули курса, материалы, задания и сдачи, тесты, справки.
 * Задания и материалы — без module_id (как старый клиент): база кладёт их в
 * первый нескрытый модуль группы × дисциплины; блок модулей (его вырезает
 * проверка переноса на старой схеме) вставляет модули до них, а после —
 * переносит задания из других модулей, видео и сдачи текстом.
 */
function moduleSections(db: Database) {
  const moved = db.assignments.filter(
    (a) =>
      a.moduleId !== defaultModule(db, a.teacherId, a.group, a.subjectId)?.id,
  );
  return [
    newSchemaBlock(
      insert(
        "modules",
        [
          "id",
          "teacher_id",
          "group_id",
          "subject_id",
          "title",
          "description",
          "checkpoint",
          "position",
          "hidden",
          "created_at",
        ],
        db.modules.map((m) => [
          cast(m.id, "uuid"),
          m.teacherId,
          m.group,
          m.subjectId,
          m.title,
          m.description,
          m.checkpoint ? MODULE_CHECKPOINT_TO_DB[m.checkpoint] : null,
          m.position,
          m.hidden,
          cast(m.createdAt, "timestamptz"),
        ]),
      ),
      "modules",
    ),
    insert(
      "assignments",
      [
        "id",
        "subject_id",
        "group_id",
        "teacher_id",
        "title",
        "description",
        "deadline",
        "max_score",
      ],
      db.assignments.map((a) => [
        cast(a.id, "uuid"),
        a.subjectId,
        a.group,
        a.teacherId,
        a.title,
        a.description || null,
        cast(a.deadline, "timestamptz"),
        a.maxScore,
      ]),
    ),
    insert(
      "materials",
      [
        "id",
        "teacher_id",
        "group_id",
        "subject_id",
        "assignment_id",
        "category",
        "name",
        "storage_path",
        "size_bytes",
        "created_at",
      ],
      db.materials.map((m) => [
        cast(m.id, "uuid"),
        m.teacherId,
        m.group,
        m.subjectId,
        m.assignmentId === null ? null : cast(m.assignmentId, "uuid"),
        cast(MATERIAL_CATEGORY_TO_DB[m.category], "public.material_category"),
        m.name,
        m.storagePath,
        m.size,
        cast(m.createdAt, "timestamptz"),
      ]),
    ),
    newSchemaBlock(
      [
        ...moved.map(
          (a) =>
            `update public.assignments set module_id = ${lit(a.moduleId)}::uuid where id = ${lit(a.id)}::uuid;`,
        ),
        insert(
          "module_videos",
          [
            "id",
            "module_id",
            "teacher_id",
            "title",
            "youtube_id",
            "created_at",
          ],
          db.moduleVideos.map((v) => [
            cast(v.id, "uuid"),
            cast(v.moduleId, "uuid"),
            v.teacherId,
            v.title,
            v.youtubeId,
            cast(v.createdAt, "timestamptz"),
          ]),
        ),
        submissionsInsert(db.submissions.filter((s) => !s.storagePath)),
      ]
        .filter(Boolean)
        .join("\n\n"),
      "modules",
    ),
    submissionsInsert(db.submissions.filter((s) => s.storagePath)),
    insert(
      "tests",
      [
        "id",
        "title",
        "subject_id",
        "group_id",
        "teacher_id",
        "time_limit_min",
        "status",
        "created_at",
        "started_at",
        "finished_at",
      ],
      db.tests.map((t) => [
        cast(t.id, "uuid"),
        t.title,
        t.subjectId,
        t.group,
        t.teacherId,
        t.timeLimit,
        cast(
          t.status === "Активен" ? "active" : "finished",
          "public.test_status",
        ),
        cast(t.startedAt, "timestamptz"),
        cast(t.startedAt, "timestamptz"),
        t.status === "Активен"
          ? null
          : {
              raw: `${lit(t.startedAt)}::timestamptz + interval '${t.timeLimit} minutes'`,
            },
      ]),
    ),
    // Тип теста (миграция 20261110120200_test_kind)
    newSchemaBlock(testKindSql(db), "student"),
    insert(
      "test_questions",
      ["id", "test_id", "position", "text", "options"],
      db.testQuestions.map((q) => [
        cast(q.id, "uuid"),
        cast(q.testId, "uuid"),
        q.position,
        q.text,
        json(q.options),
      ]),
    ),
    insert(
      "test_question_keys",
      ["question_id", "correct_options"],
      db.testKeys.map((k) => [
        cast(k.questionId, "uuid"),
        smallintArray(k.correct),
      ]),
    ),
    insert(
      "test_results",
      [
        "id",
        "test_id",
        "student_id",
        "answers",
        "correct_count",
        "total",
        "score",
        "timed_out",
        "submitted_at",
      ],
      db.testResults.map((r) => [
        cast(r.id, "uuid"),
        cast(r.testId, "uuid"),
        r.studentId,
        json(r.answers),
        r.correct,
        r.total,
        r.score,
        r.timedOut,
        cast(r.submittedAt, "timestamptz"),
      ]),
    ),
    // id — identity («R-1043» → 1043): задаём явно и сдвигаем счётчик
    insert(
      "dean_requests",
      [
        "id",
        "student_id",
        "type",
        "purpose",
        "language",
        "format",
        "status",
        "created_at",
        "updated_at",
        "ready_at",
      ],
      db.deanRequests.map((r) => [
        requestNumber(r.id),
        r.studentId,
        cast(DOCUMENT_TYPE_TO_DB[r.type], "public.dean_request_type"),
        r.purpose,
        r.language,
        cast(REQUEST_FORMAT_TO_DB[r.format], "public.dean_request_format"),
        cast(REQUEST_STATUS_TO_DB[r.status], "public.dean_request_status"),
        cast(r.createdAt, "timestamptz"),
        cast(r.createdAt, "timestamptz"),
        r.status === "Готово" ? cast(r.createdAt, "timestamptz") : null,
      ]),
    ).replace(
      "insert into public.dean_requests (id, student_id, type, purpose, language, format, status, created_at, updated_at, ready_at) values",
      "insert into public.dean_requests (id, student_id, type, purpose, language, format, status, created_at, updated_at, ready_at) overriding system value values",
    ),
    `select setval(pg_get_serial_sequence('public.dean_requests', 'id'), (select max(id) from public.dean_requests));`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Для базы, где уже лежит прежний seed.sql: добавляет только модули кабинетов. */
function generateModules(db: Database) {
  return `-- =============================================================================
-- Модули кабинетов BLK_WEB (материалы, задания, сдачи, тесты, справки, рассылки).
-- СГЕНЕРИРОВАНО scripts/seed.ts из lib/data/seed.ts (DATA_VERSION ${DATA_VERSION}).
--
-- Для базы, куда уже залит прежний seed.sql (без этих таблиц). Выполнять после
-- миграции 20261001120000_cabinets.sql. Для пустой базы — просто seed.sql.
-- =============================================================================

begin;

-- Учреждение №1 (миграция 20261025120000_institutions): institution_id по умолчанию
select set_config('blk.institution', '${FIRST_INSTITUTION}', true);

do $$
begin
  if not exists (select 1 from public.students) then
    raise exception 'Сначала залейте seed.sql — в базе нет студентов';
  end if;
  if exists (select 1 from public.assignments) or exists (select 1 from public.tests)
     or exists (select 1 from public.materials) or exists (select 1 from public.dean_requests)
     or exists (select 1 from public.modules) then
    raise exception 'Модули уже заполнены: в assignments/tests/materials/dean_requests/modules есть данные';
  end if;
end;
$$;

-- Рассылки — только если истории ещё нет (её могли вставить вручную)
do $$
begin
  if not exists (select 1 from public.notifications) then
${notificationsSql(db)}
  end if;
end;
$$;

${moduleSections(db)}

-- Заполнение базы — не действие пользователя: убираем записи аудита от seed
delete from public.audit_log where actor_id is null
  and table_name in ('modules', 'module_videos', 'assignments', 'submissions', 'tests', 'dean_requests');

commit;
`;
}

/**
 * Для базы с прежним seed после миграции 20261003120000_admin_directories.sql:
 * кураторы, старосты, корпуса и типы аудиторий как в приложении.
 * Только обновления существующих строк — повторный запуск ничего не ломает.
 */
function generateDirectories(db: Database) {
  const rooms = db.rooms
    .map(
      (r) =>
        `update public.rooms set building = ${lit(r.building)}, type = ${lit(ROOM_TYPE_TO_DB[r.type])}::public.room_type where id = ${lit(r.id)} and institution_id = ${lit(FIRST_INSTITUTION)};`,
    )
    .join("\n");
  const curators = db.groups
    .map(
      (g) =>
        `update public.groups set curator_id = ${lit(g.curatorId)} where id = ${lit(g.id)} and institution_id = ${lit(FIRST_INSTITUTION)} and exists (select 1 from public.teachers where id = ${lit(g.curatorId)} and institution_id = ${lit(FIRST_INSTITUTION)});`,
    )
    .join("\n");
  const headmen = db.groups
    .filter((g) => g.headmanId)
    .map(
      (g) =>
        `update public.groups set headman_id = ${lit(g.headmanId)} where id = ${lit(g.id)} and institution_id = ${lit(FIRST_INSTITUTION)} and exists (select 1 from public.students where id = ${lit(g.headmanId)} and group_id = ${lit(g.id)} and institution_id = ${lit(FIRST_INSTITUTION)});`,
    )
    .join("\n");
  return `-- =============================================================================
-- Справочники BLK_WEB: кураторы и старосты групп, корпуса и типы аудиторий.
-- СГЕНЕРИРОВАНО scripts/seed.ts из lib/data/seed.ts (DATA_VERSION ${DATA_VERSION}).
--
-- Для базы, куда уже залит прежний seed.sql. Выполнять после миграции
-- 20261003120000_admin_directories.sql. Повторный запуск безопасен.
-- Для пустой базы — просто seed.sql.
-- =============================================================================

begin;

-- Учреждение №1 (миграция 20261025120000_institutions): institution_id по умолчанию
select set_config('blk.institution', '${FIRST_INSTITUTION}', true);

${rooms}

${curators}

${headmen}

-- Заполнение справочников — не действие пользователя
delete from public.audit_log where actor_id is null
  and table_name in ('groups', 'rooms', 'curriculum');

commit;
`;
}

// ─── Запуск ────────────────────────────────────────────────────────────────
const db = createSeed();
validate(db);
writeFileSync(OUT, generate(db), "utf8");
writeFileSync(OUT_MODULES, generateModules(db), "utf8");
writeFileSync(OUT_DIRECTORIES, generateDirectories(db), "utf8");

// Сводка — чтобы сразу видеть, что в базе будут те же цифры, что в приложении
const daniyar = studentResults(db, "ST-24002", SEED_TERM);
const attended = daniyar.reduce((a, r) => a + r.attended, 0);
const total = daniyar.reduce((a, r) => a + r.total, 0);
const scale = [
  ...new Set(
    daniyar.map(
      (r) =>
        `${r.subject}: ${r.final ?? "—"} → ${r.final === null ? "—" : letter(r.final).letter}`,
    ),
  ),
];

console.log(`supabase/seed.sql записан (DATA_VERSION ${DATA_VERSION})
  группы ${db.groups.length}, аудитории ${db.rooms.length}, дисциплины ${db.subjects.length}
  преподаватели ${db.teachers.length}, студенты ${db.students.length}, занятия ${db.lessons.length}
  оценки ${db.grades.length}, отметки посещаемости ${db.attendance.length}, рассылки ${db.notifications.length}
  материалы ${db.materials.length}, задания ${db.assignments.length}, сдачи ${db.submissions.length}
  тесты ${db.tests.length} (вопросов ${db.testQuestions.length}, результатов ${db.testResults.length}), справки ${db.deanRequests.length}
supabase/seed_modules.sql — то же без базовых таблиц, для уже заполненной базы
supabase/seed_directories.sql — кураторы, старосты, корпуса (${db.curriculum.length} строк учебного плана уже в базе)

Данияр (ST-24002): GPA ${computeGpa(finalResults(daniyar)).toFixed(2)}, посещаемость ${attended}/${total} = ${attendancePercent(attended, total)}%
  ${scale.join("\n  ")}

Группы Сарсенбаева (T-001) — те же люди, что в админке:
  CS-2401: ${groupRoster(db, "CS-2401")
    .map((s) => s.name)
    .join(", ")}
  SE-2402: ${groupRoster(db, "SE-2402")
    .map((s) => s.name)
    .join(", ")}
Проверка итога: finalScore(95,96,97) = ${finalScore({ rk1: 95, rk2: 96, exam: 97 })}`);
