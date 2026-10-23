/**
 * Синтетические данные для нагрузочного теста — строки таблиц базы (имена
 * колонок как в миграциях). Детерминированно: тот же scale и now — те же id.
 * Только адреса @example.com. Отдельное учреждение LOAD_INSTITUTION.
 *
 * Масштаб от числа студентов N: группы — ceil(N / 24), преподаватели —
 * max(ceil(N / 15), групп + 1), аудитории — по одной «своей» на группу + 5.
 * Расписание на неделю: у группы 15 пар (Пн–Пт, 1–3 пара); в каждой паре все
 * группы — в своих аудиториях и у разных преподавателей (без конфликтов,
 * lessons_check_conflicts). Оценки за месяц: посещаемость за weeks недель до
 * вчерашнего дня (с баллами), РК1 по всем дисциплинам, задания, сдачи,
 * активный тест у каждой группы.
 */
import { activeTerm } from "../../lib/data/calendar";

export const LOAD_INSTITUTION = "10ad0000-0000-4000-8000-000000000001";
export const LOAD_EMAIL_DOMAIN = "example.com";
export const GROUP_SIZE = 24;
export const SUBJECTS = 12;
/** Пар в день у группы (слоты 0–2) и учебных дней (Пн–Пт). */
export const SLOTS_PER_DAY = 3;
export const DAYS = 5;

export type Row = Record<string, unknown>;
/** Порядок вставки = порядок зависимостей. */
export type Table = { table: string; rows: Row[]; conflict?: string };

export type SyntheticOptions = {
  students: number;
  /** Сколько недель посещаемости (по умолчанию 4 — «оценки за месяц») */
  weeks?: number;
  now?: Date;
};

export type Synthetic = {
  directory: Table[];
  activity: Table[];
  students: { id: string; email: string; group: string }[];
  teachers: { id: string; email: string }[];
  groups: string[];
  counts: Record<string, number>;
};

// ─── Детерминированные id и случайность ──────────────────────────────────
/** uuid вида nnnnnnnn-0000-4000-8000-<n> — пространство ns на таблицу. */
export const uuid = (ns: string, n: number) =>
  `${ns}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number, len: number) => String(n).padStart(len, "0");

const LAST = [
  "Абенов",
  "Серикова",
  "Ким",
  "Иванова",
  "Жумабаев",
  "Ахметова",
  "Петров",
  "Нурланова",
  "Ли",
  "Касымов",
  "Смагулова",
  "Орлов",
];
const FIRST = [
  "Айдана",
  "Данияр",
  "Алия",
  "Тимур",
  "Мадина",
  "Арман",
  "Дина",
  "Ерлан",
  "Камила",
  "Руслан",
  "Сабина",
  "Нурсултан",
];
const SUBJECT_NAMES = [
  "Алгоритмы",
  "Базы данных",
  "Философия",
  "Английский язык",
  "Математический анализ",
  "Физика",
  "Сети",
  "Операционные системы",
  "История Казахстана",
  "Программирование на C++",
  "Веб-разработка",
  "Экономика",
];

/** Дата YYYY-MM-DD по Алматы (как attendance_now() / validate_attendance_date). */
export function almatyDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Almaty",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
/** 0 = Пн … 6 = Вс (lessons.day = isodow - 1). */
export const weekday = (date: string) =>
  (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

export function sizes(students: number) {
  const groups = Math.max(1, Math.ceil(students / GROUP_SIZE));
  const teachers = Math.max(Math.ceil(students / 15), groups + 1);
  return { students, groups, teachers, rooms: groups + 5 };
}

/** Преподаватель пары i (0…14) у группы g: в одной паре у групп разные. */
export const lessonTeacher = (g: number, i: number, teachers: number) =>
  (g + i * 7) % teachers;

export function buildSynthetic(opts: SyntheticOptions): Synthetic {
  const now = opts.now ?? new Date();
  const weeks = opts.weeks ?? 4;
  const size = sizes(opts.students);
  const inst = LOAD_INSTITUTION;
  const rand = rng(opts.students * 7919 + weeks);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const name = () => `${pick(LAST)} ${pick(FIRST)}`;

  // ─── Справочники ───
  const subjects = Array.from({ length: SUBJECTS }, (_, i) => ({
    institution_id: inst,
    id: `LT-S${pad(i + 1, 2)}`,
    name: SUBJECT_NAMES[i],
    credits: 5,
  }));
  const rooms = Array.from({ length: size.rooms }, (_, i) => ({
    institution_id: inst,
    id: `LT-R${pad(i + 1, 4)}`,
    name: `Аудитория ${i + 1}`,
    capacity: 40,
    building: "Главный корпус",
    type: "lecture",
  }));
  const teachers = Array.from({ length: size.teachers }, (_, i) => ({
    institution_id: inst,
    id: `LT-T${pad(i + 1, 4)}`,
    full_name: name(),
    email: `t${pad(i + 1, 4)}.load@${LOAD_EMAIL_DOMAIN}`,
    department: "Информационные технологии",
    position: "Преподаватель",
    status: "active",
  }));
  const groups = Array.from({ length: size.groups }, (_, i) => ({
    institution_id: inst,
    id: `LT-${pad(i + 1, 3)}`,
    course: (i % 4) + 1,
    program: "Программная инженерия",
  }));
  const students = Array.from({ length: size.students }, (_, i) => ({
    institution_id: inst,
    id: `ST-L${pad(i + 1, 5)}`,
    full_name: name(),
    email: `s${pad(i + 1, 5)}.load@${LOAD_EMAIL_DOMAIN}`,
    group_id: groups[Math.floor(i / GROUP_SIZE)].id,
    status: "active",
  }));
  const byGroup = new Map<string, typeof students>();
  for (const s of students)
    byGroup.set(s.group_id, [...(byGroup.get(s.group_id) ?? []), s]);

  // ─── Расписание на неделю ───
  const lessons: Row[] = [];
  let lessonN = 0;
  groups.forEach((g, gi) => {
    for (let i = 0; i < DAYS * SLOTS_PER_DAY; i++) {
      const t = lessonTeacher(gi, i, size.teachers);
      lessons.push({
        institution_id: inst,
        id: uuid("10ad1e55", ++lessonN),
        day: Math.floor(i / SLOTS_PER_DAY),
        slot: i % SLOTS_PER_DAY,
        group_id: g.id,
        subject_id: subjects[t % SUBJECTS].id,
        teacher_id: teachers[t].id,
        room_id: rooms[gi].id,
        type: i % 2 ? "practice" : "lecture",
      });
    }
  });
  const teacherSubjects = new Map<string, Row>();
  const curriculum = new Map<string, Row>();
  for (const l of lessons) {
    teacherSubjects.set(`${l.teacher_id}|${l.subject_id}`, {
      institution_id: inst,
      teacher_id: l.teacher_id,
      subject_id: l.subject_id,
    });
    const key = `${l.group_id}|${l.subject_id}`;
    if (!curriculum.has(key))
      curriculum.set(key, {
        institution_id: inst,
        id: uuid("10adc000", curriculum.size + 1),
        group_id: l.group_id,
        subject_id: l.subject_id,
        teacher_id: l.teacher_id,
        semester: 1,
        credits: 5,
        hours: 150,
      });
  }

  // ─── Активность ───
  const today = almatyDate(now);
  const assignments: Row[] = [];
  const tests: Row[] = [];
  const questions: Row[] = [];
  const keys: Row[] = [];
  const submissions: Row[] = [];
  const grades: Row[] = [];
  const attendance: Row[] = [];
  const iso = (ms: number) => new Date(ms).toISOString();

  for (const c of curriculum.values()) {
    const n = assignments.length + 1;
    assignments.push({
      institution_id: inst,
      id: uuid("10ada551", n),
      subject_id: c.subject_id,
      group_id: c.group_id,
      teacher_id: c.teacher_id,
      title: `Лабораторная работа ${n}`,
      description: "Синтетическое задание нагрузочного теста",
      deadline: iso(now.getTime() + ((n % 10) + 1) * 86_400_000),
      created_at: iso(now.getTime() - 7 * 86_400_000),
      max_score: 100,
    });
    for (const s of byGroup.get(c.group_id as string) ?? [])
      grades.push({
        institution_id: inst,
        student_id: s.id,
        subject_id: c.subject_id,
        // Текущий семестр (учебный год — триггер grades_term из настроек)
        semester: activeTerm(now).semester,
        rk1: 50 + Math.floor(rand() * 51),
      });
  }

  // Активный тест у каждой группы — по первой дисциплине её расписания
  for (const g of groups) {
    const c = [...curriculum.values()].find((x) => x.group_id === g.id)!;
    const id = uuid("10ad7e57", tests.length + 1);
    tests.push({
      institution_id: inst,
      id,
      title: `Тест по дисциплине ${c.subject_id}`,
      subject_id: c.subject_id,
      group_id: g.id,
      teacher_id: c.teacher_id,
      time_limit_min: 30,
      status: "active",
      created_at: iso(now.getTime() - 2 * 3_600_000),
      started_at: iso(now.getTime() - 3_600_000),
    });
    for (let q = 0; q < 10; q++) {
      const qid = uuid("10ad9000", questions.length + 1);
      questions.push({
        institution_id: inst,
        id: qid,
        test_id: id,
        position: q,
        text: `Вопрос ${q + 1}: синтетический вопрос нагрузочного теста`,
        options: ["Вариант A", "Вариант B", "Вариант C", "Вариант D"],
      });
      keys.push({
        institution_id: inst,
        question_id: qid,
        correct_options: [q % 4],
      });
    }
  }

  // Сдачи: 40% студентов — по первому заданию своей группы (только метаданные)
  const firstAssignment = new Map<string, Row>();
  for (const a of assignments)
    if (!firstAssignment.has(a.group_id as string))
      firstAssignment.set(a.group_id as string, a);
  for (const s of students) {
    if (rand() >= 0.4) continue;
    const a = firstAssignment.get(s.group_id)!;
    submissions.push({
      institution_id: inst,
      id: uuid("10ad5b00", submissions.length + 1),
      assignment_id: a.id,
      student_id: s.id,
      file_name: "работа.pdf",
      storage_path: `${a.id}/${s.id}/${uuid("10adf11e", submissions.length + 1)}.pdf`,
      size_bytes: 250_000,
      status: "submitted",
      submitted_at: iso(now.getTime() - Math.floor(rand() * 5) * 86_400_000),
    });
  }

  // Посещаемость: weeks недель до вчера, по дню недели пары
  const lessonsByDay = new Map<number, Row[]>();
  for (const l of lessons)
    lessonsByDay.set(l.day as number, [
      ...(lessonsByDay.get(l.day as number) ?? []),
      l,
    ]);
  for (let back = weeks * 7; back >= 1; back--) {
    const date = addDays(today, -back);
    for (const l of lessonsByDay.get(weekday(date)) ?? [])
      for (const s of byGroup.get(l.group_id as string) ?? []) {
        const r = rand();
        const status =
          r < 0.8
            ? "present"
            : r < 0.87
              ? "late"
              : r < 0.97
                ? "absent"
                : "excused";
        attendance.push({
          institution_id: inst,
          lesson_id: l.id,
          date,
          student_id: s.id,
          status,
          method: "manual",
          score:
            status !== "absent" && status !== "excused" && rand() < 0.3
              ? 60 + Math.floor(rand() * 41)
              : null,
          marked_at: `${date}T04:00:00Z`,
        });
      }
  }

  const directory: Table[] = [
    {
      table: "institutions",
      rows: [
        {
          id: inst,
          name: "Нагрузочный тест (staging)",
          city: "Алматы",
          contact: `load@${LOAD_EMAIL_DOMAIN}`,
        },
      ],
      conflict: "id",
    },
    {
      table: "institution_settings",
      rows: [
        {
          institution_id: inst,
          name: "Колледж нагрузочного теста",
          short_name: "НТ",
        },
      ],
      conflict: "institution_id",
    },
    { table: "subjects", rows: subjects },
    { table: "rooms", rows: rooms },
    // Кафедра — до преподавателей (teachers.department ссылается на название)
    {
      table: "departments",
      rows: [{ institution_id: inst, name: "Информационные технологии" }],
      conflict: "institution_id,name",
    },
    { table: "teachers", rows: teachers },
    { table: "groups", rows: groups },
    { table: "students", rows: students },
    { table: "lessons", rows: lessons },
    { table: "teacher_subjects", rows: [...teacherSubjects.values()] },
    { table: "curriculum", rows: [...curriculum.values()] },
  ];
  const activity: Table[] = [
    { table: "assignments", rows: assignments },
    { table: "tests", rows: tests },
    { table: "test_questions", rows: questions },
    { table: "test_question_keys", rows: keys },
    { table: "grades", rows: grades },
    { table: "submissions", rows: submissions },
    { table: "attendance", rows: attendance },
  ];
  const counts = Object.fromEntries(
    [...directory, ...activity].map((t) => [t.table, t.rows.length]),
  );
  return {
    directory,
    activity,
    students: students.map((s) => ({
      id: s.id,
      email: s.email,
      group: s.group_id,
    })),
    teachers: teachers.map((t) => ({ id: t.id, email: t.email })),
    groups: groups.map((g) => g.id),
    counts,
  };
}
