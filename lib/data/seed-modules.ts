/**
 * Демо-данные модулей кабинетов: материалы, задания и сдачи, тесты, справки.
 * Id — постоянные uuid: в localStorage и в Supabase (supabase/seed.sql)
 * записи одни и те же. Сдача у преподавателя и задание у студента ссылаются
 * на одно задание, результаты тестов — на реальных студентов групп.
 */
import type {
  Assignment,
  DeanRequest,
  Material,
  Module,
  ModuleVideo,
  Submission,
  Test,
  TestKey,
  TestQuestion,
  TestResult,
} from "./types";

/** Стабильный uuid для демо-записи: вид (первая hex-цифра: 1–9, a–f) + номер. */
export function demoUuid(kind: number | string, n: number) {
  return `${kind}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

const KIND = {
  material: 2,
  assignment: 3,
  submission: 4,
  test: 5,
  question: 6,
  result: 7,
  module: "b",
  video: "c",
} as const;

const at = (date: string, time: string) => `${date}T${time}:00+05:00`;

// ─── Модули ────────────────────────────────────────────────────────────────

const M = (n: number) => demoUuid(KIND.module, n);

/**
 * У каждой группы × дисциплины заданий — свой модуль: seed.sql вставляет
 * задания без модуля (как старый клиент), и база кладёт их в первый
 * нескрытый модуль (default_module), остальные переносит блок модулей.
 */
const demoModule = (
  n: number,
  teacherId: string,
  group: string,
  subjectId: string,
  position: number,
  title: string,
  description: string,
  checkpoint: Module["checkpoint"],
  date: string,
  hidden = false,
): Module => ({
  id: M(n),
  teacherId,
  group,
  subjectId,
  title,
  description,
  checkpoint,
  position,
  hidden,
  createdAt: at(date, "09:00"),
});

export const demoModules: Module[] = [
  demoModule(
    1,
    "T-001",
    "CS-2401",
    "algo",
    1,
    "Модуль 1. Сортировки",
    "Простые и быстрые сортировки, оценка сложности. Лабораторная №3 — к РК1.",
    "РК1",
    "2026-09-01",
  ),
  demoModule(
    2,
    "T-001",
    "CS-2401",
    "algo",
    2,
    "Модуль 2. Деревья поиска",
    "Двоичные деревья поиска, обходы, балансировка.",
    "РК2",
    "2026-09-24",
  ),
  demoModule(
    3,
    "T-001",
    "CS-2401",
    "algo",
    3,
    "Модуль 3. Графы",
    "",
    null,
    "2026-10-01",
    true,
  ),
  demoModule(
    4,
    "T-001",
    "SE-2402",
    "algo",
    1,
    "Модуль 1. Рекурсия",
    "Рекурсия и разбиение задачи на подзадачи.",
    "РК1",
    "2026-09-01",
  ),
  demoModule(
    5,
    "T-003",
    "CS-2401",
    "db",
    1,
    "Материалы курса",
    "",
    null,
    "2026-09-01",
  ),
  demoModule(
    6,
    "T-004",
    "CS-2401",
    "web",
    1,
    "Материалы курса",
    "",
    null,
    "2026-09-01",
  ),
  demoModule(
    7,
    "T-005",
    "CS-2401",
    "os",
    1,
    "Материалы курса",
    "",
    null,
    "2026-09-01",
  ),
];

export const demoModuleVideos: ModuleVideo[] = [
  {
    id: demoUuid(KIND.video, 1),
    moduleId: M(1),
    teacherId: "T-001",
    title: "Алгоритмы сортировки за 6 минут",
    youtubeId: "kPRA0W1kECg",
    createdAt: at("2026-09-02", "12:00"),
  },
];

// ─── Материалы (Сарсенбаев, АиСД) ──────────────────────────────────────────

export const demoMaterials: Material[] = (
  [
    [
      "Силлабус_АиСД_2026.pdf",
      842_000,
      "Силлабус",
      null,
      "2026-09-01",
      "10:00",
      null,
    ],
    [
      "Лекция_04_Сортировки.pptx",
      5_430_000,
      "Лекция",
      null,
      "2026-09-22",
      "18:30",
      null,
    ],
    [
      "Лаб_03_Сортировки_задание.docx",
      214_000,
      "Лабораторная",
      "CS-2401",
      "2026-09-23",
      "09:15",
      // ТЗ к «Лабораторной №3: сортировки»
      1,
    ],
  ] as const
).map(([name, size, category, group, date, time, assignment], i) => {
  const id = demoUuid(KIND.material, i + 1);
  return {
    id,
    teacherId: "T-001",
    group,
    subjectId: "algo",
    assignmentId:
      assignment === null ? null : demoUuid(KIND.assignment, assignment),
    // ТЗ — в модуле задания; материалы «для всех групп» — «Общее»
    moduleId: assignment === null ? null : M(1),
    category,
    name,
    storagePath: `T-001/${id}${name.slice(name.lastIndexOf("."))}`,
    size,
    createdAt: at(date, time),
  };
});

// ─── Задания ───────────────────────────────────────────────────────────────

const A = (n: number) => demoUuid(KIND.assignment, n);

/** Задание → модуль (demoModules). */
const ASSIGNMENT_MODULE: Record<number, number> = {
  1: 1,
  2: 4,
  3: 2,
  4: 5,
  5: 6,
  6: 7,
};

export const demoAssignments: Assignment[] = [
  [1, "algo", "CS-2401", "T-001", "Лабораторная №3: сортировки", "2026-09-28"],
  [2, "algo", "SE-2402", "T-001", "Практика №2: рекурсия", "2026-09-27"],
  [
    3,
    "algo",
    "CS-2401",
    "T-001",
    "Лабораторная №4: деревья поиска",
    "2026-10-03",
  ],
  [4, "db", "CS-2401", "T-003", "Лабораторная №2: нормализация", "2026-10-05"],
  [
    5,
    "web",
    "CS-2401",
    "T-004",
    "Лабораторная №1: адаптивная верстка",
    "2026-09-20",
  ],
  [
    6,
    "os",
    "CS-2401",
    "T-005",
    "Лабораторная №1: процессы и потоки",
    "2026-09-18",
  ],
].map(([n, subjectId, group, teacherId, title, date]) => ({
  id: A(n as number),
  moduleId: M(ASSIGNMENT_MODULE[n as number]),
  subjectId: subjectId as string,
  group: group as string,
  teacherId: teacherId as string,
  title: title as string,
  description: "",
  deadline: at(date as string, "23:59"),
  maxScore: 100,
}));

// ─── Сдачи ─────────────────────────────────────────────────────────────────

type SubmissionRow = [
  assignment: number,
  studentId: string,
  file: string,
  size: number,
  date: string,
  time: string,
  status: Submission["status"],
  grade: number | null,
  feedback: string,
];

const submissionRows: SubmissionRow[] = [
  [
    1,
    "ST-24001",
    "lab3_nurlanova.zip",
    1_240_000,
    "2026-09-28",
    "21:14",
    "На проверке",
    null,
    "",
  ],
  [
    1,
    "ST-24002",
    "lab3_seitkazy.py",
    18_400,
    "2026-09-29",
    "08:02",
    "На проверке",
    null,
    "",
  ],
  [
    2,
    "ST-24004",
    "practice2_kassymov.pdf",
    612_000,
    "2026-09-27",
    "18:40",
    "На проверке",
    null,
    "",
  ],
  [
    1,
    "ST-24014",
    "lab3_kovaleva.zip",
    2_050_000,
    "2026-09-27",
    "15:22",
    "Проверено",
    94,
    "Отличная реализация merge sort",
  ],
  [
    2,
    "ST-24010",
    "practice2_bekov.docx",
    356_000,
    "2026-09-26",
    "23:58",
    "На доработке",
    null,
    "Нет оценки сложности алгоритма",
  ],
  [
    1,
    "ST-24016",
    "lab3_ospanova.zip",
    980_000,
    "2026-09-26",
    "12:10",
    "Проверено",
    81,
    "",
  ],
  [
    2,
    "ST-24021",
    "practice2_mukasheva.pdf",
    445_000,
    "2026-09-26",
    "10:05",
    "Проверено",
    88,
    "",
  ],
  [
    5,
    "ST-24002",
    "lab1_layout.zip",
    1_130_000,
    "2026-09-19",
    "20:40",
    "Проверено",
    95,
    "Отличная работа, аккуратная сетка и семантика",
  ],
  [
    6,
    "ST-24002",
    "os_lab1.cpp",
    9_800,
    "2026-09-17",
    "22:05",
    "Проверено",
    88,
    "Не хватает обработки ошибок fork()",
  ],
];

const fileSubmissions: Submission[] = submissionRows.map(
  ([a, studentId, fileName, size, date, time, status, grade, feedback], i) => {
    const id = demoUuid(KIND.submission, i + 1);
    const assignmentId = A(a);
    return {
      id,
      assignmentId,
      studentId,
      fileName,
      storagePath: `${assignmentId}/${studentId}/${id}${fileName.slice(fileName.lastIndexOf("."))}`,
      size,
      answer: "",
      status,
      grade,
      feedback,
      submittedAt: at(date, time),
      ...(status === "На проверке" ? {} : { reviewedAt: at(date, time) }),
    };
  },
);

/** Сдачи текстом, без файла (миграция 20261108120000_modules). */
export const demoTextSubmissions: Submission[] = [
  {
    id: demoUuid(KIND.submission, fileSubmissions.length + 1),
    assignmentId: A(3),
    studentId: "ST-24001",
    fileName: null,
    storagePath: null,
    size: null,
    answer:
      "Вставка в BST: идём от корня, меньшее — влево, большее — вправо, пока не найдём пустое место. Поиск — так же, O(h). Обход in-order даёт ключи по возрастанию. Без балансировки на отсортированных данных дерево вырождается в список — O(n).",
    status: "На проверке",
    grade: null,
    feedback: "",
    submittedAt: at("2026-10-02", "19:30"),
  },
];

export const demoSubmissions: Submission[] = [
  ...fileSubmissions,
  ...demoTextSubmissions,
];

// ─── Тесты ─────────────────────────────────────────────────────────────────

type QuestionBank = [text: string, options: string[], correct: number][];

const testRows: {
  title: string;
  /** По умолчанию — «Обычный» */
  kind?: Test["kind"];
  subjectId: string;
  group: string;
  teacherId: string;
  timeLimit: number;
  status: Test["status"];
  startedAt: string;
  questions: QuestionBank;
  /** Кто уже сдал (остальные активные студенты группы — нет) */
  submittedBy?: string[];
  missing?: string[];
}[] = [
  {
    title: "Входной контроль",
    subjectId: "algo",
    group: "SE-2402",
    teacherId: "T-001",
    timeLimit: 10,
    status: "Завершен",
    startedAt: at("2026-09-12", "10:00"),
    missing: ["ST-24021"],
    questions: [
      ["Сколько байт занимает int32?", ["2", "4", "8", "16"], 1],
      ["Что выведет 7 // 2 в Python?", ["3.5", "3", "4", "Ошибка"], 1],
      [
        "Какая структура работает по принципу FIFO?",
        ["Стек", "Очередь", "Дерево", "Куча"],
        1,
      ],
      ["Индекс первого элемента массива в C:", ["0", "1", "-1", "Любой"], 0],
      [
        "Сложность поиска в неотсортированном массиве:",
        ["O(1)", "O(log n)", "O(n)", "O(n²)"],
        2,
      ],
    ],
  },
  {
    title: "Тест: стеки, очереди, списки",
    subjectId: "algo",
    group: "CS-2401",
    teacherId: "T-001",
    timeLimit: 20,
    status: "Завершен",
    startedAt: at("2026-09-19", "09:10"),
    questions: [
      [
        "Стек работает по принципу:",
        ["FIFO", "LIFO", "Приоритета", "Случайного доступа"],
        1,
      ],
      [
        "Сложность вставки в начало связного списка:",
        ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
        0,
      ],
      [
        "Какая операция отсутствует у классической очереди?",
        ["enqueue", "dequeue", "peek", "Доступ по индексу"],
        3,
      ],
      ["Двусторонняя очередь называется:", ["heap", "deque", "trie", "set"], 1],
      [
        "Стек вызовов переполняется при:",
        ["Глубокой рекурсии", "Сортировке", "Хешировании", "Чтении файла"],
        0,
      ],
      [
        "Доступ к k-му элементу односвязного списка:",
        ["O(1)", "O(k)", "O(log k)", "O(k²)"],
        1,
      ],
    ],
  },
  {
    title: "Квиз: асимптотика и O-нотация",
    subjectId: "algo",
    group: "SE-2402",
    teacherId: "T-001",
    timeLimit: 15,
    status: "Завершен",
    startedAt: at("2026-09-26", "10:00"),
    questions: [
      [
        "Сложность бинарного поиска:",
        ["O(n)", "O(log n)", "O(1)", "O(n log n)"],
        1,
      ],
      ["Что растёт быстрее при больших n?", ["n²", "n log n", "2ⁿ", "n³"], 2],
      ["O(3n + 5) упрощается до:", ["O(3n)", "O(n)", "O(5)", "O(n + 5)"], 1],
      [
        "Два вложенных цикла по n дают:",
        ["O(n)", "O(2n)", "O(n²)", "O(log n)"],
        2,
      ],
      [
        "Сложность доступа к элементу массива по индексу:",
        ["O(1)", "O(n)", "O(log n)", "O(n²)"],
        0,
      ],
      ["Нижняя оценка обозначается:", ["O", "Θ", "Ω", "o"], 2],
    ],
  },
  {
    title: "Рубежный контроль №1: сортировки",
    kind: "РК1",
    subjectId: "algo",
    group: "CS-2401",
    teacherId: "T-001",
    timeLimit: 40,
    status: "Активен",
    startedAt: at("2026-09-30", "09:10"),
    submittedBy: ["ST-24001", "ST-24002", "ST-24014", "ST-24016", "ST-24017"],
    questions: [
      [
        "Худшая сложность быстрой сортировки:",
        ["O(n log n)", "O(n²)", "O(n)", "O(log n)"],
        1,
      ],
      [
        "Какая сортировка устойчива?",
        ["Быстрая", "Пирамидальная", "Слиянием", "Выбором"],
        2,
      ],
      [
        "Сложность сортировки слиянием:",
        ["O(n²)", "O(n log n)", "O(n)", "O(log n)"],
        1,
      ],
      [
        "Сортировка подсчётом эффективна, когда:",
        [
          "Ключи — небольшие целые",
          "Данные почти отсортированы",
          "Много дубликатов строк",
          "n < 10",
        ],
        0,
      ],
      [
        "Лучший случай сортировки вставками:",
        ["O(n)", "O(n log n)", "O(n²)", "O(1)"],
        0,
      ],
      [
        "Дополнительная память сортировки слиянием массива:",
        ["O(1)", "O(log n)", "O(n)", "O(n²)"],
        2,
      ],
      [
        "Опорный элемент используется в сортировке:",
        ["Пузырьком", "Быстрой", "Вставками", "Подсчётом"],
        1,
      ],
      [
        "Пирамидальная сортировка строит:",
        ["Бинарную кучу", "Хеш-таблицу", "Связный список", "Граф"],
        0,
      ],
    ],
  },
  {
    title: "Рубежный контроль: античная философия",
    subjectId: "philosophy",
    group: "CS-2401",
    teacherId: "T-007",
    timeLimit: 20,
    status: "Активен",
    startedAt: at("2026-09-30", "08:30"),
    submittedBy: ["ST-24001", "ST-24014"],
    questions: [
      [
        "Кто считается основателем античной философии?",
        ["Сократ", "Фалес Милетский", "Платон", "Аристотель"],
        1,
      ],
      [
        "Что, по Гераклиту, является первоначалом мира?",
        ["Вода", "Воздух", "Огонь", "Апейрон"],
        2,
      ],
      [
        "Автор диалога «Государство»:",
        ["Платон", "Аристотель", "Демокрит", "Эпикур"],
        0,
      ],
      [
        "«Я знаю, что ничего не знаю» — слова:",
        ["Протагора", "Сократа", "Диогена", "Зенона"],
        1,
      ],
      [
        "Учение об атомах развивал:",
        ["Пифагор", "Парменид", "Демокрит", "Сенека"],
        2,
      ],
      [
        "Ученик Платона, наставник Александра Македонского:",
        ["Аристотель", "Сократ", "Эпиктет", "Плотин"],
        0,
      ],
    ],
  },
];

/** Стабильное псевдослучайное 0..mod-1 (как seeded() в seed.ts). */
function hash(key: string, mod: number) {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % mod;
}

export function buildDemoTests(activeRoster: (group: string) => string[]) {
  const tests: Test[] = [];
  const questions: TestQuestion[] = [];
  const keys: TestKey[] = [];
  const results: TestResult[] = [];
  let q = 0;
  let r = 0;

  testRows.forEach((row, i) => {
    const id = demoUuid(KIND.test, i + 1);
    tests.push({
      id,
      title: row.title,
      subjectId: row.subjectId,
      group: row.group,
      teacherId: row.teacherId,
      timeLimit: row.timeLimit,
      status: row.status,
      kind: row.kind ?? "Обычный",
      startedAt: row.startedAt,
    });
    row.questions.forEach(([text, options, correct], position) => {
      const questionId = demoUuid(KIND.question, ++q);
      questions.push({
        id: questionId,
        testId: id,
        position: position + 1,
        text,
        options,
      });
      keys.push({ questionId, correct: [correct] });
    });

    const total = row.questions.length;
    const takers =
      row.submittedBy ??
      activeRoster(row.group).filter((s) => !row.missing?.includes(s));
    const started = Date.parse(row.startedAt);
    const testQuestions = questions.filter((x) => x.testId === id);
    takers.forEach((studentId, k) => {
      // 55–100% верных, детерминированно по студенту и тесту
      const correct = Math.min(
        total,
        Math.max(
          1,
          Math.round(total * (0.55 + hash(`${id}:${studentId}`, 46) / 100)),
        ),
      );
      // Какие именно вопросы верны — тоже по хешу; ответы согласованы с ключами
      const right = new Set(
        [...testQuestions]
          .sort(
            (a, b) =>
              hash(`${studentId}:${a.id}`, 1000) -
              hash(`${studentId}:${b.id}`, 1000),
          )
          .slice(0, correct)
          .map((x) => x.id),
      );
      const answers = Object.fromEntries(
        testQuestions.map((x) => {
          const key = keys.find((kk) => kk.questionId === x.id)!.correct[0];
          return [x.id, [right.has(x.id) ? key : (key + 1) % x.options.length]];
        }),
      );
      results.push({
        id: demoUuid(KIND.result, ++r),
        testId: id,
        studentId,
        answers,
        correct,
        total,
        score: Math.round((correct * 100) / total),
        timedOut: false,
        submittedAt: new Date(
          started + (row.timeLimit - 2 - (k % 5)) * 60_000,
        ).toISOString(),
      });
    });
  });
  return { tests, questions, keys, results };
}

// ─── Цифровой деканат ──────────────────────────────────────────────────────

export const demoDeanRequests: DeanRequest[] = [
  {
    id: "R-1051",
    studentId: "ST-24002",
    type: "Транскрипт",
    purpose: "Стипендиальная программа",
    language: "en",
    format: "Бумажный",
    status: "В обработке",
    createdAt: at("2026-09-27", "11:20"),
  },
  {
    id: "R-1043",
    studentId: "ST-24002",
    type: "Справка с места учебы",
    purpose: "ЦОН, соцвыплаты",
    language: "ru",
    format: "Электронный",
    status: "Готово",
    createdAt: at("2026-09-25", "14:05"),
  },
  {
    id: "R-0987",
    studentId: "ST-24002",
    type: "Справка с места учебы",
    purpose: "Военкомат",
    language: "kk",
    format: "Бумажный",
    status: "Готово",
    createdAt: at("2026-09-10", "09:40"),
  },
];
