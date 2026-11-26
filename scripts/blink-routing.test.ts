/**
 * Маршрутизация Blink: какие вопросы отвечает локальный движок по данным
 * (local), а какие уходят в ИИ (ai — localAnswer() вернул unknown).
 * Запуск: npm run test:blink
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LessonView, SubjectResult } from "../lib/data";
import type {
  StudentBlinkContext,
  TeacherBlinkContext,
} from "../lib/blink/types";
/** R5 (lib/blink/refusals.ts): «Идёт тест · осталось N мин…», по-казахски — «… N мин қалды…» */
const R5 =
  /^(Идёт тест · осталось 12 мин\. Во время теста с ответами не помогаю — после завершения разберём тему вместе\.|Тест жүріп жатыр · 12 мин қалды\. Тест кезінде жауаппен көмектеспеймін — біткен соң тақырыпты бірге талдаймыз\.)$/;
import { localAnswer } from "../lib/blink/local";

const subject = (name: string, final: number | null): SubjectResult => ({
  subjectId: name,
  term: { year: 2026, semester: 1 },
  subject: name,
  teacher: "Сарсенбаев Б. К.",
  credits: 5,
  rk1: final,
  rk2: final,
  exam: final,
  final,
  items: [],
  current: final,
  attended: 10,
  total: 12,
});

const now = new Date("2026-10-07T10:00:00+05:00");

const student: StudentBlinkContext = {
  role: "student",
  now,
  name: "Данияр",
  group: "CS-2401",
  lessons: [],
  results: [subject("Философия", 95), subject("Базы данных", null)],
  gpa: 4,
  deadlines: [],
  modules: [
    {
      id: "m1",
      title: "Модуль 1. Введение",
      subject: "Философия",
      group: "CS-2401",
      checkpoint: "РК1",
      files: 2,
      videos: 1,
      assignments: 1,
      pending: 1,
      hidden: false,
    },
  ],
  test: null,
  passedTests: [],
};

const teacher: TeacherBlinkContext = {
  role: "teacher",
  now,
  name: "Бакыт",
  lessons: [],
  toReview: [],
  lastLesson: null,
  groups: [
    { group: "CS-2401", subject: "Философия", average: 80, students: [] },
  ],
  tests: [],
  modules: [],
};

const route = (q: string, ctx: StudentBlinkContext | TeacherBlinkContext) =>
  localAnswer(q, ctx).unknown ? "ai" : "local";

function cases(
  ctx: StudentBlinkContext | TeacherBlinkContext,
  expected: "local" | "ai",
  questions: string[],
) {
  for (const q of questions)
    it(`${expected}: ${q}`, () => assert.equal(route(q, ctx), expected));
}

describe("студент → local (вопросы о своих данных)", () => {
  cases(student, "local", [
    // оценки
    "Мои оценки",
    "Оценка по философии",
    "Какой у меня балл по философии?",
    "Итог по базам данных",
    "Какой у меня GPA?",
    "РК1 по философии",
    "Сколько я получил за экзамен?",
    // расписание
    "Пары завтра",
    "Следующая пара",
    "Расписание на пятницу",
    "Когда философия?",
    "Где пара?",
    "В какой аудитории философия?",
    "Что сегодня?",
    // дедлайны и задания
    "Дедлайны",
    "Какие задания надо сдать?",
    "Когда сдать дз по философии?",
    // посещаемость
    "Моя посещаемость",
    "Сколько у меня пропусков?",
    // тесты
    "Есть активный тест?",
    "Результат теста",
    // разное
    "Я опаздываю",
    "Подскажи мои оценки",
    "Подскажи расписание на завтра",
    "Привет",
    "Спасибо!",
    // казахский
    "Философия бойынша бағам",
    "Менің GPA қандай?",
    "Ертең қандай сабақтар бар?",
    "Дедлайндар қашан?",
    "Тапсырмалар",
    "Қатысуым қандай?",
    "Тест нәтижесі",
    "Бүгін сабақ қайда?",
    // модули курса
    "Какие модули по философии?",
    "Материалы по философии",
    "Где видео лекции?",
    "Философия бойынша модульдер",
    "Бейне сабақтар қайда?",
  ]);
});

describe("студент: модули курса", () => {
  it("«Модули по философии» — карточка модулей и кнопка «Открыть в Учёбе»", () => {
    const a = localAnswer("Какие модули по философии?", student);
    assert.equal(a.card?.kind, "modules");
    assert.equal(a.action?.target, "study");
    assert.match(a.text, /Философия: 1 модуль/);
    assert.match(a.text, /Несданных заданий в них: 1/);
  });
  it("предмет без модулей — «модулей пока нет»", () => {
    assert.match(
      localAnswer("Модули по базам данных", student).text,
      /модулей пока нет/,
    );
  });
  it("объяснение темы модуля — к ИИ", () => {
    assert.equal(route("Объясни модуль 1 по философии", student), "ai");
  });
});

describe("студент → ai (объяснения и темы)", () => {
  cases(student, "ai", [
    "Что такое философия",
    "Что такое философия?",
    "Как подготовиться к экзамену по философии?",
    "Объясни нормализацию баз данных",
    "Расскажи про философию Канта",
    "Почему важна философия?",
    "Зачем нужны индексы в базах данных?",
    "Приведи пример SQL-запроса",
    "Помоги понять экзистенциализм",
    "Философия",
    "Базы данных",
    "Как составить план учёбы на неделю?",
    "Помоги с эссе по философии",
    // подготовка — план от ИИ, даже с «тестом» или «РК»
    "Помоги подготовиться к тесту по философии",
    "Подготовка к РК по базам данных",
    "Тестке қалай дайындалу керек?",
    // казахский
    "Философия деген не?",
    "Нормализацияны түсіндір",
    "Емтиханға қалай дайындалу керек?",
    "Философия туралы айтып бер",
    "Неге философия маңызды?",
    "SQL сұрауына мысал келтір",
  ]);
});

describe("преподаватель → local", () => {
  cases(teacher, "local", [
    "Следующая пара",
    "Кто отсутствовал?",
    "Работы на проверку",
    "Успеваемость группы CS-2401",
    "Оценки по философии",
    "CS-2401",
    "Мои пары сегодня",
    "Где у меня пара?",
    "Активные тесты",
    "Сколько сдали тест?",
    "Бүгінгі сабақтар",
    "Кім келмеді?",
    "Тексеретін жұмыстар",
    "Тест нәтижелері",
    "Мои пары на неделе",
    "Сколько у меня пар на этой неделе?",
    "Осы аптадағы сабақтарым",
    "Мои модули",
    "Модули CS-2401",
  ]);
});

describe("преподаватель: модули", () => {
  const withModules: TeacherBlinkContext = {
    ...teacher,
    modules: [
      {
        id: "m1",
        title: "Модуль 1",
        subject: "Философия",
        group: "CS-2401",
        checkpoint: null,
        files: 1,
        videos: 0,
        assignments: 2,
        pending: 3,
        hidden: true,
      },
    ],
  };
  it("сколько модулей, скрытые, работы на проверке; кнопка — полная версия", () => {
    const a = localAnswer("Мои модули", withModules);
    assert.equal(a.card?.kind, "modules");
    assert.equal(a.action?.target, "modules");
    assert.match(a.text, /1 модуль, скрыто от студентов — 1/);
    assert.match(a.text, /Ждут проверки: 3 работы/);
  });
  it("модулей нет — подсказка про вкладку «Модули»", () => {
    assert.match(localAnswer("Мои модули", teacher).text, /вкладке «Модули»/);
  });
});

describe("преподаватель: пары на неделе", () => {
  const lesson = (id: string, day: number, group: string): LessonView => ({
    id,
    day,
    slot: 0,
    group,
    subjectId: "phil",
    type: "Лекция",
    teacherId: "T-001",
    roomId: "402",
    subject: "Философия",
    teacher: "Сарсенбаев Б. К.",
    room: "402",
  });
  const week = {
    ...teacher,
    lessons: [
      lesson("a", 0, "CS-2401"),
      lesson("b", 0, "SE-2402"),
      lesson("c", 4, "CS-2401"),
    ],
  };
  it("сколько пар, у скольких групп и по дням + «Открыть расписание»", () => {
    const a = localAnswer("Мои пары на неделе", week);
    assert.equal(a.text, "На неделе у вас 3 пары у 2 групп: Пн — 2, Пт — 1.");
    assert.deepEqual(a.action, {
      label: "Открыть расписание",
      target: "schedule",
    });
  });
  it("день недели главнее «недели»: «в пятницу на этой неделе» — пары пятницы", () =>
    assert.notEqual(
      localAnswer("Пары в пятницу на этой неделе", week).text,
      localAnswer("Мои пары на неделе", week).text,
    ));
  it("пар нет — так и сказано", () =>
    assert.equal(
      localAnswer("Мои пары на неделе", teacher).text,
      "В расписании пока нет ваших пар.",
    ));
});

describe("преподаватель → ai", () => {
  cases(teacher, "ai", [
    "Что такое философия",
    "Как объяснить студентам Канта?",
    "Как подготовить студентов к экзамену по философии?",
    "Философия",
    "Придумай задание по философии",
    "Почему студенты не слушают лекции?",
    "Философияны қалай түсіндіру керек?",
    "Семинарға мысал",
    "Как распределить нагрузку на неделю?",
  ]);
});

// Код группы — свободное название: «ИС 2-23 (каз)», «П-22к»
const freeGroups: TeacherBlinkContext = {
  ...teacher,
  groups: [
    { group: "ИС 2-23 (каз)", subject: "Философия", average: 80, students: [] },
    { group: "П-22к", subject: "Философия", average: 70, students: [] },
  ],
};

describe("преподаватель: группы со свободным кодом", () => {
  cases(freeGroups, "local", [
    "ИС 2-23 (каз)",
    "Успеваемость ИС 2-23",
    "Как дела у 23?",
    "П-22к",
    "Группа 22к",
  ]);
  // «2» из «ИС 2-23» — не упоминание группы
  cases(freeGroups, "ai", ["Как объяснить 2 закон Ньютона?"]);
});

// ─── Тест: идёт / не начат ─────────────────────────────────────────────────

const quiz = {
  title: "Логика",
  subject: "Философия",
  minutes: 20,
  finished: false,
  score: null,
};
/** Студент начал тест (start_test), не сдал, осталось 12 мин. */
const testing: StudentBlinkContext = {
  ...student,
  test: { ...quiz, attempt: { minutesLeft: 12 } },
};
/** Тест открыт, но не начат. */
const notStarted: StudentBlinkContext = {
  ...student,
  test: { ...quiz, attempt: null },
};

describe("тест идёт → просьба о помощи: «помощь недоступна», «Продолжить тест»", () => {
  for (const q of [
    "Помоги мне по тесту",
    "Помоги",
    "Подскажи ответ на третий вопрос",
    "Какой ответ правильный?",
    "Как решить задачу?",
    "Реши вопрос про силлогизм",
    "Что такое силлогизм?",
    "Объясни модус понендо",
    "Помоги подготовиться к тесту по философии",
    "Көмектесші",
    "Жауабын айтшы",
    "Силлогизм деген не?",
  ])
    it(q, () => {
      const a = localAnswer(q, testing);
      assert.equal(a.unknown, undefined);
      assert.match(a.text, R5);
      assert.equal(a.action?.target, "test");
    });
});

describe("тест идёт → вопрос о тесте: «идёт · осталось N мин»", () => {
  for (const q of ["Тест", "Сколько осталось по тесту?", "Тест қашан бітеді?"])
    it(q, () => {
      const a = localAnswer(q, testing);
      assert.match(a.text, /идёт · осталось 12 мин/);
      assert.doesNotMatch(a.text, /Начать можно/);
      assert.equal(a.action?.label, "Продолжить тест");
    });
});

describe("тест идёт → данные отвечаются как обычно", () => {
  cases(testing, "local", ["Пары завтра", "Мои оценки", "Дедлайны"]);
  it("«Пары завтра» — не блокировка", () =>
    assert.doesNotMatch(localAnswer("Пары завтра", testing).text, R5));
});

describe("тест открыт, не начат", () => {
  it("«Есть тест?» → «Начать можно на Главной»", () =>
    assert.match(localAnswer("Есть тест?", notStarted).text, /Начать можно/));
  cases(notStarted, "ai", ["Помоги подготовиться к тесту по философии"]);
});

/** Сданные тесты: свежие первыми. */
const passedTests = [
  { title: "Логика", subject: "Философия", score: 86, correct: 9, total: 10 },
  {
    title: "Модели данных",
    subject: "Базы данных",
    score: 70,
    correct: 7,
    total: 10,
  },
  { title: "Этика", subject: "Философия", score: 55, correct: 11, total: 20 },
  {
    title: "Старый тест",
    subject: "Философия",
    score: 40,
    correct: 4,
    total: 10,
  },
];
const withResults: StudentBlinkContext = { ...student, passedTests };
/** Тест сдан, преподаватель ещё не завершил. */
const submitted: StudentBlinkContext = {
  ...withResults,
  test: { ...quiz, score: 86, attempt: null },
};

describe("«мои тесты» → последние 3 теста с баллом и кнопкой на «Мои тесты»", () => {
  for (const q of [
    "Мои тесты",
    "Результаты тестов",
    "Результаты моих тестов",
    "Пройденные тесты",
    "Сданные тесты",
    "Тест нәтижелерім",
    "Тесттерім",
  ])
    it(q, () => {
      const a = localAnswer(q, withResults);
      assert.equal(a.unknown, undefined);
      assert.match(
        a.text,
        /«Логика».*86[/]100.*«Модели данных».*70[/]100.*«Этика».*55[/]100/,
      );
      assert.doesNotMatch(a.text, /Старый тест/);
      assert.equal(a.action?.target, "tests");
      assert.equal(a.action?.label, "Мои тесты");
    });
  it("сданных нет — «Сданных тестов пока нет»", () =>
    assert.match(
      localAnswer("Мои тесты", student).text,
      /Сданных тестов пока нет/,
    ));
  it("«Мои оценки» — не про тесты", () =>
    assert.doesNotMatch(localAnswer("Мои оценки", withResults).text, /Логика/));
});

describe("сданный тест → «Разбор — в «Мои тесты»» вместо «на Главной»", () => {
  it("Тест", () => {
    const a = localAnswer("Тест", submitted);
    assert.match(a.text, /Разбор откроется в «Мои тесты»/);
    assert.doesNotMatch(a.text, /на Главной/);
    assert.equal(a.action?.target, "tests");
  });
  it("завершённый", () => {
    const a = localAnswer("Тест", {
      ...submitted,
      test: { ...quiz, finished: true, score: 86, attempt: null },
    });
    assert.match(a.text, /Разбор — в «Мои тесты»/);
    assert.equal(a.action?.target, "tests");
  });
});

describe("тест идёт → «мои тесты» молчит о прошлых результатах", () => {
  it("Мои тесты", () => {
    const a = localAnswer("Мои тесты", { ...testing, passedTests });
    assert.match(a.text, /идёт · осталось 12 мин/);
    assert.doesNotMatch(a.text, /86|Модели данных|Этика/);
    assert.equal(a.action?.label, "Продолжить тест");
  });
});
