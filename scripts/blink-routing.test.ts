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
