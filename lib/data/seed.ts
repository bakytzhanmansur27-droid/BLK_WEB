import { addDays, isoDate, parseIsoDate } from "./calendar";
import { compareDepartments } from "./departments";
import { compareSpecialties } from "./specialties";
import { seedInbox } from "./inbox";
import { DEFAULT_INSTITUTION } from "./institution";
import { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "./session";
import {
  buildDemoTests,
  demoAssignments,
  demoDeanRequests,
  demoMaterials,
  demoModules,
  demoModuleVideos,
  demoSubmissions,
  demoUuid,
} from "./seed-modules";
import type {
  ActivityEntry,
  AttendanceRecord,
  CurriculumItem,
  Database,
  ControlForm,
  Department,
  Funding,
  Grade,
  Group,
  Specialty,
  Lesson,
  LessonType,
  Notification,
  Room,
  Student,
  Subject,
  Teacher,
} from "./types";
import { HOURS_PER_CREDIT } from "./types";

import { DATA_VERSION } from "./version";

export { DATA_VERSION };

/** Стабильное псевдослучайное число 0..mod-1 по строке: демо-данные не «прыгают». */
export function seeded(key: string, mod: number) {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % mod;
}

/** id специальностей (ниже — сами специальности) */
const SPECIALTY = {
  is: demoUuid("a", 1),
  se: demoUuid("a", 2),
  it: demoUuid("a", 3),
  software: demoUuid("a", 4),
};

const groups: Group[] = (
  [
    ["CS-2401", 1, SPECIALTY.is, "T-001", "ST-24001"],
    ["CS-2402", 1, SPECIALTY.is, "T-003", "ST-24008"],
    ["SE-2402", 1, SPECIALTY.se, "T-004", "ST-24004"],
    ["SE-2303", 2, SPECIALTY.se, "T-009", "ST-23005"],
    ["IT-2205", 3, SPECIALTY.it, "T-005", null],
  ] as const
).map(([id, course, specialtyId, curatorId, headmanId]) => ({
  id,
  course,
  specialtyId,
  // Форма обучения (миграция 20261111120000_group_study_form)
  studyForm: "Очная" as const,
  curatorId,
  headmanId,
}));

const MAIN = "Главный корпус";
const rooms: Room[] = [
  { id: "118", name: "118", capacity: 40, building: MAIN, type: "Лекционная" },
  {
    id: "210",
    name: "210",
    capacity: 30,
    building: MAIN,
    type: "Компьютерный класс",
  },
  {
    id: "305",
    name: "305",
    capacity: 25,
    building: MAIN,
    type: "Компьютерный класс",
  },
  { id: "402", name: "402", capacity: 60, building: MAIN, type: "Лекционная" },
  {
    id: "501",
    name: "501",
    capacity: 80,
    building: "Корпус Б",
    type: "Лекционная",
  },
  {
    id: "gym",
    name: "Спортзал",
    capacity: 100,
    building: "Спорткомплекс",
    type: "Спортзал",
  },
];

const subjects: Subject[] = [
  { id: "algo", name: "Алгоритмы и структуры данных", credits: 5 },
  { id: "db", name: "Базы данных", credits: 5 },
  { id: "web", name: "Веб-разработка", credits: 4 },
  { id: "discrete", name: "Дискретная математика", credits: 4 },
  { id: "english", name: "Английский язык", credits: 3 },
  { id: "networks", name: "Компьютерные сети", credits: 4 },
  { id: "calc", name: "Математический анализ", credits: 5 },
  { id: "os", name: "Операционные системы", credits: 4 },
  { id: "se", name: "Программная инженерия", credits: 4 },
  { id: "philosophy", name: "Философия", credits: 3 },
  { id: "pe", name: "Физическая культура", credits: 2 },
];

/** Кафедры (прежний список в коде) — по названию, как в снимке базы. */
const departments: Department[] = [
  "Информационные системы",
  "Программная инженерия",
  "Компьютерная инженерия",
  "Математика",
  "Иностранные языки",
  "Гуманитарные науки",
  "Физическое воспитание",
]
  .map((name, i) => ({ id: demoUuid(9, i + 1), name }))
  .sort(compareDepartments);

const departmentId = (name: string) =>
  departments.find((d) => d.name === name)!.id;

/** Специальности: три — у групп (их программы), колледжная — без групп. */
const specialties: Specialty[] = (
  [
    [
      SPECIALTY.is,
      "6B06101",
      "Информационные системы",
      "Информационные системы",
      "Бакалавриат",
      48,
    ],
    [
      SPECIALTY.se,
      "6B06102",
      "Программная инженерия",
      "Программная инженерия",
      "Бакалавриат",
      48,
    ],
    [
      SPECIALTY.it,
      "6B06103",
      "Информационные технологии",
      "Компьютерная инженерия",
      "Бакалавриат",
      48,
    ],
    [
      SPECIALTY.software,
      "06130100",
      "Программное обеспечение",
      "Программная инженерия",
      "Колледж",
      46,
    ],
  ] as const
)
  .map(([id, code, name, department, level, durationMonths]) => ({
    id,
    code,
    name,
    departmentId: departmentId(department),
    level,
    durationMonths,
  }))
  .sort(compareSpecialties);

const teachersRows: Omit<Teacher, "archivedAt">[] = [
  {
    id: "T-001",
    name: "Сарсенбаев Бауржан Каиратович",
    email: "b.sarsenbaev@blk.edu",
    phone: "+7 701 214 55 10",
    department: "Информационные системы",
    position: "Профессор",
    subjectIds: ["algo"],
    status: "Активен",
  },
  {
    id: "T-002",
    name: "Жуматаев Нурлан Оралович",
    email: "n.zhumataev@blk.edu",
    phone: "+7 702 318 40 22",
    department: "Математика",
    position: "Доцент",
    subjectIds: ["calc", "discrete"],
    status: "Активен",
  },
  {
    id: "T-003",
    name: "Ахметова Гульнара Рустемовна",
    email: "g.akhmetova@blk.edu",
    phone: "+7 705 440 12 87",
    department: "Информационные системы",
    position: "Доцент",
    subjectIds: ["db"],
    status: "Активен",
  },
  {
    id: "T-004",
    name: "Ким Денис Владимирович",
    email: "d.kim@blk.edu",
    phone: "+7 707 901 33 64",
    department: "Программная инженерия",
    position: "Старший преподаватель",
    subjectIds: ["web", "se"],
    status: "Активен",
  },
  {
    id: "T-005",
    name: "Омаров Тимур Бекович",
    email: "t.omarov@blk.edu",
    phone: "+7 701 552 78 03",
    department: "Компьютерная инженерия",
    position: "Доцент",
    subjectIds: ["os", "networks"],
    status: "Активен",
  },
  {
    id: "T-006",
    name: "Смит Эмили",
    email: "e.smith@blk.edu",
    phone: "+7 747 120 09 45",
    department: "Иностранные языки",
    position: "Преподаватель",
    subjectIds: ["english"],
    status: "Активен",
  },
  {
    id: "T-007",
    name: "Бекова Айгуль Маратовна",
    email: "a.bekova@blk.edu",
    phone: "+7 708 663 21 90",
    department: "Гуманитарные науки",
    position: "Старший преподаватель",
    subjectIds: ["philosophy"],
    status: "Активен",
  },
  {
    id: "T-008",
    name: "Серикбаев Ерлан Асхатович",
    email: "y.serikbaev@blk.edu",
    phone: "+7 775 384 16 52",
    department: "Физическое воспитание",
    position: "Преподаватель",
    subjectIds: ["pe"],
    status: "Активен",
  },
  {
    id: "T-009",
    name: "Нурпеисова Дана Ерболовна",
    email: "d.nurpeisova@blk.edu",
    phone: "+7 701 997 45 18",
    department: "Программная инженерия",
    position: "Ассистент",
    subjectIds: ["se"],
    status: "В отпуске",
  },
  {
    id: "T-010",
    name: "Литвинов Андрей Сергеевич",
    email: "a.litvinov@blk.edu",
    phone: "+7 702 245 67 31",
    department: "Компьютерная инженерия",
    position: "Профессор",
    subjectIds: ["networks"],
    status: "Неактивен",
  },
  {
    id: "T-011",
    name: "Абдрахманова Салтанат Кайратовна",
    email: "s.abdrakhmanova@blk.edu",
    phone: "+7 705 118 80 26",
    department: "Математика",
    position: "Старший преподаватель",
    subjectIds: ["discrete"],
    status: "В отпуске",
  },
  {
    id: "T-012",
    name: "Тулегенов Асхат Муратович",
    email: "a.tulegenov@blk.edu",
    phone: "+7 747 630 52 94",
    department: "Информационные системы",
    position: "Ассистент",
    subjectIds: ["db", "web"],
    status: "Активен",
  },
];
const teachers: Teacher[] = teachersRows.map((r) => ({
  ...r,
  archivedAt: null,
}));

const studentsRows: Omit<Student, "archivedAt" | "iin" | "funding">[] = [
  {
    id: "ST-24001",
    name: "Алия Нурланова",
    email: "a.nurlanova@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24002",
    name: "Данияр Сейтказы",
    email: "d.seitkazy@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24003",
    name: "Мадина Жумабаева",
    email: "m.zhumabaeva@blk.edu",
    group: "CS-2402",
    course: 1,
    status: "Академ",
  },
  {
    id: "ST-24004",
    name: "Арман Касымов",
    email: "a.kassymov@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-23005",
    name: "Айгерим Толеуова",
    email: "a.toleuova@blk.edu",
    group: "SE-2303",
    course: 2,
    status: "Активен",
  },
  {
    id: "ST-22006",
    name: "Тимур Абенов",
    email: "t.abenov@blk.edu",
    group: "IT-2205",
    course: 3,
    status: "Отчислен",
  },
  {
    id: "ST-22007",
    name: "Камила Ержанова",
    email: "k.yerzhanova@blk.edu",
    group: "IT-2205",
    course: 3,
    status: "Активен",
  },
  {
    id: "ST-24008",
    name: "Ерлан Мухтаров",
    email: "y.mukhtarov@blk.edu",
    group: "CS-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-23009",
    name: "Сабина Ахметова",
    email: "s.akhmetova@blk.edu",
    group: "SE-2303",
    course: 2,
    status: "Академ",
  },
  {
    id: "ST-24010",
    name: "Нурсултан Беков",
    email: "n.bekov@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-22011",
    name: "Диана Искакова",
    email: "d.iskakova@blk.edu",
    group: "IT-2205",
    course: 3,
    status: "Активен",
  },
  {
    id: "ST-24012",
    name: "Руслан Омаров",
    email: "r.omarov@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Отчислен",
  },
  {
    id: "ST-24013",
    name: "Айбек Жаксылыков",
    email: "a.zhaksylykov@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24014",
    name: "Мария Ковалева",
    email: "m.kovaleva@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24015",
    name: "Ильяс Турсунов",
    email: "i.tursunov@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24016",
    name: "Жанель Оспанова",
    email: "z.ospanova@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24017",
    name: "Олжас Рахимов",
    email: "o.rakhimov@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24018",
    name: "Амина Сагындыкова",
    email: "a.sagyndykova@blk.edu",
    group: "CS-2401",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24019",
    name: "Томирис Ахметжанова",
    email: "t.akhmetzhanova@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24020",
    name: "Даниил Петров",
    email: "d.petrov@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24021",
    name: "Асель Мукашева",
    email: "a.mukasheva@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24022",
    name: "Бекзат Нуржанов",
    email: "b.nurzhanov@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
  {
    id: "ST-24023",
    name: "Камила Садыкова",
    email: "k.sadykova@blk.edu",
    group: "SE-2402",
    course: 1,
    status: "Активен",
  },
];
// Основа обучения в демо: у части — грант, у части — платное, у части не указана;
// демо-студент — на платной основе (видна «Оплата»)
const DEMO_FUNDING: Record<string, Funding> = {
  "ST-24002": "Платное",
};
const students: Student[] = studentsRows.map((r, i) => ({
  ...r,
  iin: null,
  funding:
    DEMO_FUNDING[r.id] ??
    (i % 3 === 0 ? "Грант" : i % 3 === 1 ? "Платное" : null),
  archivedAt: null,
}));

type Row = [
  day: number,
  slot: number,
  group: string,
  subjectId: string,
  type: LessonType,
  teacherId: string,
  roomId: string,
];

// Неделя без конфликтов по преподавателям и аудиториям
const lessonRows: Row[] = [
  // Понедельник
  [0, 0, "CS-2401", "algo", "Лекция", "T-001", "402"],
  [0, 1, "CS-2401", "algo", "Практика", "T-001", "305"],
  [0, 2, "CS-2401", "english", "Практика", "T-006", "210"],
  [0, 0, "SE-2402", "calc", "Лекция", "T-002", "501"],
  [0, 1, "SE-2402", "english", "Практика", "T-006", "210"],
  [0, 3, "SE-2402", "web", "Лекция", "T-004", "402"],
  [0, 3, "IT-2205", "os", "Лекция", "T-005", "118"],
  // Вторник
  [1, 0, "CS-2401", "calc", "Лекция", "T-002", "501"],
  [1, 1, "CS-2401", "discrete", "Практика", "T-002", "501"],
  [1, 3, "CS-2401", "db", "Лабораторная", "T-003", "305"],
  [1, 1, "SE-2402", "algo", "Лекция", "T-001", "402"],
  [1, 2, "SE-2402", "algo", "Лабораторная", "T-001", "305"],
  [1, 3, "SE-2402", "philosophy", "Лекция", "T-007", "118"],
  [1, 0, "IT-2205", "networks", "Лекция", "T-005", "118"],
  // Среда
  [2, 1, "CS-2401", "db", "Лекция", "T-003", "402"],
  [2, 2, "CS-2401", "web", "Практика", "T-004", "305"],
  [2, 3, "CS-2401", "pe", "Практика", "T-008", "gym"],
  [2, 0, "SE-2402", "db", "Практика", "T-003", "305"],
  [2, 2, "SE-2402", "calc", "Практика", "T-002", "501"],
  [2, 3, "SE-2402", "english", "Практика", "T-006", "210"],
  [2, 1, "IT-2205", "os", "Лабораторная", "T-005", "118"],
  // Четверг
  [3, 0, "CS-2401", "os", "Лекция", "T-005", "118"],
  [3, 1, "CS-2401", "algo", "Лабораторная", "T-001", "305"],
  [3, 2, "CS-2401", "philosophy", "Лекция", "T-007", "402"],
  [3, 0, "SE-2402", "se", "Лекция", "T-004", "402"],
  [3, 1, "SE-2402", "se", "Практика", "T-004", "402"],
  [3, 3, "SE-2402", "pe", "Практика", "T-008", "gym"],
  [3, 2, "IT-2205", "networks", "Лабораторная", "T-005", "118"],
  // Пятница
  [4, 0, "CS-2401", "english", "Практика", "T-006", "210"],
  [4, 1, "CS-2401", "calc", "Практика", "T-002", "501"],
  [4, 3, "CS-2401", "web", "Лабораторная", "T-004", "305"],
  [4, 0, "SE-2402", "discrete", "Лекция", "T-002", "501"],
  [4, 1, "SE-2402", "db", "Лабораторная", "T-003", "305"],
  [4, 2, "SE-2402", "web", "Практика", "T-004", "305"],
  [4, 1, "IT-2205", "philosophy", "Лекция", "T-007", "118"],
  // Суббота
  [5, 0, "CS-2401", "discrete", "Лекция", "T-002", "501"],
  [5, 1, "CS-2401", "db", "Практика", "T-003", "305"],
  [5, 1, "SE-2402", "english", "Практика", "T-006", "210"],
  [5, 2, "SE-2402", "os", "Лекция", "T-005", "118"],
];

const lessons: Lesson[] = lessonRows.map(
  ([day, slot, group, subjectId, type, teacherId, roomId], i) => ({
    id: `L-${String(i + 1).padStart(3, "0")}`,
    day,
    slot,
    group,
    subjectId,
    type,
    teacherId,
    roomId,
  }),
);

/** Оценки Данияра (демо-пользователь студента) заданы явно: GPA 3.85. */
const FIXED_GRADES: Record<string, Record<string, [number, number, number]>> = {
  "ST-24002": {
    algo: [95, 96, 97],
    calc: [90, 92, 91],
    discrete: [94, 95, 96],
    db: [96, 98, 97],
    web: [86, 90, 88],
    english: [93, 94, 95],
    philosophy: [95, 95, 95],
    os: [95, 97, 96],
    pe: [100, 100, 100],
  },
};

/**
 * Семестр демо-ведомости — 1-й учебного года настроек по умолчанию (там же
 * демо-отметки и баллы). Скрипты (seed.ts, verify-seed) считают GPA за него
 * явно: activeTerm() зависит от сегодняшней даты.
 */
export const SEED_TERM = {
  year: Number(DEFAULT_INSTITUTION.semesters[0].start.slice(0, 4)),
  semester: 1,
};

function buildGrades(): Grade[] {
  const grades: Grade[] = [];
  for (const s of students) {
    const subjectIds = [
      ...new Set(
        lessons.filter((l) => l.group === s.group).map((l) => l.subjectId),
      ),
    ];
    for (const subjectId of subjectIds) {
      const fixed = FIXED_GRADES[s.id]?.[subjectId];
      const [rk1, rk2, exam] = fixed ?? [
        55 + seeded(`${s.id}:${subjectId}:rk1`, 46),
        50 + seeded(`${s.id}:${subjectId}:rk2`, 51),
        45 + seeded(`${s.id}:${subjectId}:exam`, 56),
      ];
      grades.push({ studentId: s.id, subjectId, ...SEED_TERM, rk1, rk2, exam });
    }
  }
  return grades;
}

/** Пропуски Данияра: [дисциплина, номер недели] — первая пара этой дисциплины в неделе. */
const FIXED_ABSENCES: Record<string, [string, number][]> = {
  "ST-24002": [
    ["algo", 1],
    ["discrete", 2],
    ["web", 0],
    ["english", 3],
    ["pe", 1],
  ],
};

const SEED_WEEKS = 4;

function buildAttendance(): AttendanceRecord[] {
  const start = parseIsoDate(DEFAULT_INSTITUTION.semesters[0].start);
  const records: AttendanceRecord[] = [];
  const ordered = [...lessons].sort((a, b) => a.day - b.day || a.slot - b.slot);

  for (let week = 0; week < SEED_WEEKS; week++) {
    const seenSubject = new Set<string>();
    for (const l of ordered) {
      const date = isoDate(addDays(start, week * 7 + l.day));
      const markedAt = `${date}T${DEFAULT_INSTITUTION.slots[l.slot].end}:00`;
      const firstOfSubject = !seenSubject.has(`${l.group}:${l.subjectId}`);
      seenSubject.add(`${l.group}:${l.subjectId}`);

      for (const s of students) {
        if (s.group !== l.group || s.status !== "Активен") continue;
        const fixed = FIXED_ABSENCES[s.id];
        const present = fixed
          ? !(
              firstOfSubject &&
              fixed.some(([sub, w]) => sub === l.subjectId && w === week)
            )
          : seeded(`${s.id}:${l.id}:${week}`, 100) >= 8;
        records.push({
          lessonId: l.id,
          date,
          studentId: s.id,
          present,
          markedAt,
        });
      }
    }
  }
  return records;
}

const notifications: Notification[] = [
  {
    id: "N-008",
    title: "Перенос пары по базам данных",
    message:
      "Лабораторная работа во вторник переносится в ауд. 305 на 4-ю пару (13:30). Возьмите ноутбуки.",
    type: "Важное",
    recipient: "group:CS-2401",
    createdAt: "2026-09-30T12:45:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-007",
    title: "Плановые работы в LMS",
    message:
      "В субботу с 22:00 до 02:00 система будет недоступна. Сдайте задания заранее.",
    type: "Инфо",
    recipient: "students",
    createdAt: "2026-09-30T10:15:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-006",
    title: "Эвакуация учебного корпуса",
    message:
      "Учебная тревога в корпусе B в 11:20. Покиньте аудитории по ближайшим выходам и соберитесь у главного входа.",
    type: "Срочное",
    recipient: "students",
    createdAt: "2026-09-29T11:05:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-005",
    title: "Сдача ведомостей до пятницы",
    message:
      "Просим загрузить итоговые ведомости за модуль до 3 октября, 18:00, через раздел «Студенты».",
    type: "Важное",
    recipient: "teachers",
    createdAt: "2026-09-29T09:30:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-004",
    title: "Встреча с куратором",
    message:
      "Кураторский час пройдет в четверг после 3-й пары в ауд. 402. Явка обязательна.",
    type: "Инфо",
    recipient: "group:SE-2402",
    createdAt: "2026-09-27T16:40:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-003",
    title: "Хакатон BLK Code Night",
    message:
      "Открыта регистрация на хакатон 12 октября. Команды до 4 человек, призы от партнеров.",
    type: "Инфо",
    recipient: "students",
    createdAt: "2026-09-26T14:00:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-002",
    title: "Отключение отопления",
    message:
      "В корпусе A временно отключено отопление. Занятия 1–2 пары переведены в онлайн-формат.",
    type: "Срочное",
    recipient: "group:IT-2205",
    createdAt: "2026-09-25T07:50:00+05:00",
    status: "Доставлено",
  },
  {
    id: "N-001",
    title: "Методическое совещание",
    message:
      "Совещание кафедры состоится в среду в 15:00 в конференц-зале. Повестка во вложении LMS.",
    type: "Инфо",
    recipient: "teachers",
    createdAt: "2026-09-24T11:10:00+05:00",
    status: "Доставлено",
  },
];

const activity: ActivityEntry[] = [
  {
    id: "A-2",
    text: "Группы CS-2401 успешно обновлены",
    at: "2026-09-30T12:45:00+05:00",
  },
  {
    id: "A-1",
    text: "Импорт студентов (Поток А) завершен",
    at: "2026-09-30T10:15:00+05:00",
  },
];

/**
 * Учебный план 1-го семестра: группа × дисциплина из расписания, ведущий —
 * преподаватель первой пары в неделе; часы — по кредитам дисциплины.
 */
/** Форма контроля в демо-плане: язык и физкультура — зачёты, остальное — экзамен. */
const DEMO_CONTROL: Record<string, ControlForm> = {
  english: "Дифференцированный зачёт",
  pe: "Зачёт",
};
/** Весенний семестр первокурсников (ИУП в демо — оба семестра года). */
const DEMO_SPRING = ["calc", "networks", "os", "se", "philosophy", "pe"];

/**
 * Учебный план демо: дисциплины расписания — в осенний семестр курса группы
 * (2·курс − 1), у первого курса — ещё весенний (до 4 дисциплин, которых нет
 * осенью, без ведущего).
 */
function buildCurriculum(): CurriculumItem[] {
  const seen = new Map<string, CurriculumItem>();
  const item = (
    group: string,
    semester: number,
    subjectId: string,
    teacherId: string | null,
  ): CurriculumItem => {
    const credits = subjects.find((s) => s.id === subjectId)?.credits ?? 1;
    return {
      id: demoUuid(8, seen.size + 1),
      group,
      semester,
      subjectId,
      teacherId,
      hours: credits * HOURS_PER_CREDIT,
      credits,
      control: DEMO_CONTROL[subjectId] ?? "Экзамен",
    };
  };
  for (const l of [...lessons].sort(
    (a, b) => a.day - b.day || a.slot - b.slot,
  )) {
    const key = `${l.group}:${l.subjectId}`;
    if (seen.has(key)) continue;
    const course = groups.find((g) => g.id === l.group)?.course ?? 1;
    seen.set(key, item(l.group, 2 * course - 1, l.subjectId, l.teacherId));
  }
  for (const g of groups.filter((x) => x.course === 1))
    for (const subjectId of DEMO_SPRING.filter(
      (s) => !seen.has(`${g.id}:${s}`),
    ).slice(0, 4))
      seen.set(`${g.id}:${subjectId}:2`, item(g.id, 2, subjectId, null));
  return [...seen.values()];
}

export function createSeed(): Database {
  const tests = buildDemoTests((group) =>
    students
      .filter((s) => s.group === group && s.status === "Активен")
      .map((s) => s.id),
  );
  const db: Omit<Database, "inbox"> = {
    version: DATA_VERSION,
    institution: DEFAULT_INSTITUTION,
    students,
    teachers,
    departments,
    specialties,
    groups,
    rooms,
    subjects,
    curriculum: buildCurriculum(),
    lessons,
    grades: buildGrades(),
    attendance: buildAttendance(),
    notifications,
    activity,
    modules: demoModules,
    moduleVideos: demoModuleVideos,
    materials: demoMaterials,
    assignments: demoAssignments,
    submissions: demoSubmissions,
    tests: tests.tests,
    testQuestions: tests.questions,
    testKeys: tests.keys,
    testResults: tests.results,
    deanRequests: demoDeanRequests,
  };
  return {
    ...db,
    inbox: seedInbox(db, CURRENT_STUDENT_ID, CURRENT_TEACHER_ID),
  };
}
