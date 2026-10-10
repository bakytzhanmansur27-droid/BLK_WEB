/**
 * Маршрутизация Blink: какие вопросы отвечает локальный движок по данным
 * (local), а какие уходят в ИИ (ai — localAnswer() вернул unknown).
 * Запуск: npm run test:blink
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SubjectResult } from "../lib/data";
import type {
  StudentBlinkContext,
  TeacherBlinkContext,
} from "../lib/blink/types";
import { TEST_HELP_TEXT } from "../lib/blink/ai";
import { localAnswer } from "../lib/blink/local";

const subject = (name: string, final: number | null): SubjectResult => ({
  subjectId: name,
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
  test: null,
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
  ]);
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
  ]);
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
      assert.equal(a.text, TEST_HELP_TEXT);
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
    assert.notEqual(localAnswer("Пары завтра", testing).text, TEST_HELP_TEXT));
});

describe("тест открыт, не начат", () => {
  it("«Есть тест?» → «Начать можно на Главной»", () =>
    assert.match(localAnswer("Есть тест?", notStarted).text, /Начать можно/));
  cases(notStarted, "ai", ["Помоги подготовиться к тесту по философии"]);
});
