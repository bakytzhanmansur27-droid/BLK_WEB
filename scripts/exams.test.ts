/**
 * Экзамены и подготовка (lib/exams, lib/blink/exams-context.ts): очистка и
 * проверки ввода, вставка строк, отсчёт и группировка, готовность и слабые
 * темы, готовность группы, маршрут вопросов Blink и блок «Экзамены».
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blinkBankSelection, examsContext, mentionedExam } from "../lib/blink/exams-context";
import { needsExamData, needsPlatformData } from "../lib/blink/context-use";
import { localAnswer } from "../lib/blink/local";
import type { StudentBlinkContext } from "../lib/blink/types";
import {
  cleanExamText,
  countdownText,
  daysUntil,
  emptyExamInput,
  examCountdown,
  examDayTitle,
  examErrors,
  findDuplicate,
  groupByDate,
  inPeriod,
  parseExamLines,
  parseRoom,
  parseTimeRange,
  type Exam,
} from "../lib/exams/exams";
import {
  examReadiness,
  groupReadiness,
  isCorrect,
  defaultSize,
  needsSizeChoice,
  parseCustomSize,
  pickQuestions,
  questionsFor,
  rememberedSize,
  rememberSize,
  sizeCount,
  sizeOptions,
  EMPTY_POOL,
  poolFromQuestions,
  type ExamPool,
  type PracticeAttempt,
} from "../lib/exams/readiness";
import { demoExams } from "../lib/exams/demo";
import { demoPool } from "../lib/exams/client";
import { createSeed } from "../lib/data/seed";

/** 2026-12-14 08:00 по Алматы (понедельник) */
const NOW = new Date("2026-12-14T03:00:00Z");

const exam = (over: Partial<Exam> = {}): Exam => ({
  ...emptyExamInput("CS-2401"),
  id: over.id ?? "e1",
  subject: "Философия",
  date: "2026-12-15",
  startsAt: "14:15",
  endsAt: "15:45",
  ...over,
});

const POOL: ExamPool = poolFromQuestions(
  [
    { id: "q1", topic: "Стеки", position: 1, text: "LIFO?", options: ["Стек","Очередь"], correct: [0], explanation: "" },
    { id: "q2", topic: "Стеки", position: 2, text: "FIFO?", options: ["Стек","Очередь"], correct: [1], explanation: "" },
    { id: "q3", topic: "Сложность", position: 3, text: "O(log n)?", options: ["Бинарный поиск","Перебор"], correct: [0], explanation: "" },
    { id: "q4", topic: "Сложность", position: 4, text: "O(n)?", options: ["Перебор","Хеш"], correct: [0], explanation: "" },
  ],
  true,
);

const attempt = (
  answers: [string, boolean][],
  at: string,
  over: Partial<PracticeAttempt> = {},
): PracticeAttempt => ({
  id: at,
  examId: "e1",
  studentId: "ST-1",
  mode: "training",
  answers: answers.map(([q, ok]) => ({ q, a: [ok ? 0 : 1], ok })),
  correct: answers.filter(([, ok]) => ok).length,
  total: answers.length,
  score: 0,
  finishedAt: at,
  ...over,
});

describe("ввод экзамена", () => {
  it("«**» и лишние пробелы вычищаются", () => {
    assert.equal(cleanExamText("**Философия**   и  ** логика**"), "Философия и логика");
    assert.equal(cleanExamText("  Цифровые\tтехнологии\n"), "Цифровые технологии");
  });
  it("конец позже начала, дата обязательна", () => {
    const e = examErrors({ ...emptyExamInput("G"), subject: "X", date: "", startsAt: "10:00", endsAt: "09:00" });
    assert.ok(e.date);
    assert.ok(e.endsAt);
    assert.deepEqual(examErrors({ ...emptyExamInput("G"), subject: "X", date: "2026-12-14" }), {});
    assert.ok(examErrors({ ...emptyExamInput("G"), subject: "X", date: "2026-02-30" }).date);
  });
  it("дубль группа + дисциплина + дата — находится без учёта регистра и «**»", () => {
    const list = [exam()];
    assert.ok(findDuplicate(list, { group: "CS-2401", subject: "**философия**", date: "2026-12-15" }));
    assert.equal(findDuplicate(list, { group: "CS-2401", subject: "Философия", date: "2026-12-16" }), null);
    assert.equal(findDuplicate(list, exam(), "e1"), null);
  });
  it("вставка строк: ошибки по строкам, аудитория и тип из скобок", () => {
    const rows = parseExamLines(
      [
        "14.12.2026; 09:00-10:30; **Численные методы**; 2.4-305 (Компьютерный класс); тестирование",
        "",
        "15.12; 14:15 – 15:45; Философия; 1.3-214; другое",
        "32.12.2026; 09:00-10:00; Физика",
        "16.12.2026; 11:00-10:00; Химия",
        "17.12.2026; 09:00; Социология; ; устно",
        "18.12.2026 | 09:00-10:00 | Графика | 2.4-310 | гадание",
      ].join("\n"),
      { group: "CS-2401", kind: "exam" },
      2026,
    );
    assert.equal(rows.length, 6);
    assert.equal(rows[0].input?.subject, "Численные методы");
    assert.equal(rows[0].input?.room, "2.4-305");
    assert.equal(rows[0].input?.roomType, "Компьютерный класс");
    assert.equal(rows[0].input?.format, "computer_test");
    assert.equal(rows[1].line, 3);
    assert.equal(rows[1].input?.date, "2026-12-15");
    assert.equal(rows[1].input?.format, "other");
    assert.equal(rows[2].input, null);
    assert.equal(rows[3].input, null);
    assert.equal(rows[4].input?.endsAt, "11:00");
    assert.equal(rows[4].input?.format, "oral");
    assert.equal(rows[5].input, null);
  });
  it("время и аудитория разбираются", () => {
    assert.deepEqual(parseTimeRange("9.00—10.30"), { startsAt: "09:00", endsAt: "10:30" });
    assert.equal(parseTimeRange("25:00"), null);
    assert.deepEqual(parseRoom("СК-1 (Спорт зал)"), { room: "СК-1", roomType: "Спорт зал" });
  });
});

describe("отсчёт и группировка", () => {
  it("сегодня / завтра / через N дней / прошёл / идёт", () => {
    assert.deepEqual(examCountdown(exam({ date: "2026-12-14" }), NOW), { kind: "today", time: "14:15" });
    assert.deepEqual(examCountdown(exam({ date: "2026-12-15" }), NOW), { kind: "tomorrow", time: "14:15" });
    assert.deepEqual(examCountdown(exam({ date: "2026-12-26" }), NOW), { kind: "days", days: 12 });
    assert.deepEqual(examCountdown(exam({ date: "2026-12-13" }), NOW), { kind: "past" });
    assert.deepEqual(
      examCountdown(exam({ date: "2026-12-14", startsAt: "07:30", endsAt: "09:00" }), NOW),
      { kind: "now" },
    );
    assert.deepEqual(
      examCountdown(exam({ date: "2026-12-14", startsAt: "06:00", endsAt: "07:00" }), NOW),
      { kind: "past" },
    );
    assert.equal(countdownText({ kind: "days", days: 12 }), "через 12 дней");
    assert.equal(countdownText({ kind: "days", days: 2 }), "через 2 дня");
    assert.equal(countdownText({ kind: "days", days: 21 }), "через 21 день");
    assert.equal(countdownText({ kind: "today", time: "14:15" }), "сегодня 14:15");
  });
  it("дни по Алматы: 23:30 UTC — уже следующий день", () => {
    assert.equal(daysUntil("2026-12-15", new Date("2026-12-14T23:30:00Z")), 0);
  });
  it("заголовок дня — «Понедельник, 14 декабря»", () => {
    assert.equal(examDayTitle("2026-12-14"), "Понедельник, 14 декабря");
  });
  it("группы по дате в порядке дат и времени", () => {
    const days = groupByDate([
      exam({ id: "c", date: "2026-12-16" }),
      exam({ id: "b", date: "2026-12-14", startsAt: "12:00", endsAt: "13:00" }),
      exam({ id: "a", date: "2026-12-14", startsAt: "09:00", endsAt: "10:00" }),
    ]);
    assert.deepEqual(days.map((d) => [d.date, d.exams.map((e) => e.id)]), [
      ["2026-12-14", ["a", "b"]],
      ["2026-12-16", ["c"]],
    ]);
  });
  it("период: эта неделя — до воскресенья", () => {
    assert.ok(inPeriod(exam({ date: "2026-12-20" }), "week", NOW));
    assert.ok(!inPeriod(exam({ date: "2026-12-21" }), "week", NOW));
    assert.ok(inPeriod(exam({ date: "2026-12-28" }), "14d", NOW));
  });
});

describe("готовность", () => {
  it("нет попыток или пула — нет данных, а не 0 %", () => {
    assert.equal(examReadiness(POOL, []).percent, null);
    assert.equal(examReadiness(EMPTY_POOL, [attempt([["q1", true]], "1")]).percent, null);
  });
  it("верных последних ответов / вопросов пула; неотвеченное — как неверное", () => {
    const r = examReadiness(POOL, [attempt([["q1", true], ["q2", false], ["q3", true]], "2026-12-01")]);
    assert.equal(r.percent, 50);
    assert.equal(r.answered, 3);
    assert.deepEqual(r.mistakes, ["q2"]);
    assert.equal(r.topics[1].coverage, 50);
  });
  it("последний ответ главнее: исправил ошибку — её больше нет", () => {
    const r = examReadiness(POOL, [
      attempt([["q2", true]], "2026-12-02"),
      attempt([["q1", true], ["q2", false]], "2026-12-01"),
    ]);
    assert.deepEqual(r.mistakes, []);
    assert.equal(r.percent, 50);
  });
  it("слабая тема — точность ниже 60 % среди отвеченных", () => {
    const r = examReadiness(POOL, [attempt([["q1", true], ["q2", true], ["q3", false], ["q4", false]], "1")]);
    assert.deepEqual(r.weak.map((t) => t.title), ["Сложность"]);
  });
  it("режимы: ошибки — только неверные, тренировка и экзамен — весь пул", () => {
    const r = examReadiness(POOL, [attempt([["q2", false], ["q4", false]], "1")]);
    assert.deepEqual(questionsFor("mistakes", POOL, r).map((q) => q.id), ["q2", "q4"]);
    assert.equal(questionsFor("training", POOL, r).length, 4);
    assert.equal(questionsFor("exam", POOL, r).length, 4);
    assert.ok(isCorrect([1, 0, 1], [0, 1]));
    assert.ok(!isCorrect([0], [0, 1]));
  });
  it("объём тренировки: выбор только больше 10, подборка — в порядке пула", () => {
    assert.equal(needsSizeChoice("training", 10), false);
    assert.equal(needsSizeChoice("training", 11), true);
    assert.equal(needsSizeChoice("mistakes", 62), false);
    assert.equal(needsSizeChoice("exam", 62), true);
    assert.equal(needsSizeChoice("exam", 10), false);
    const many = Array.from({ length: 62 }, (_, i) => ({
      id: `q${i}`,
      topic: "",
      explanation: "",
      position: i,
      text: `Вопрос ${i}`,
      options: ["a", "b"],
      correct: [0],
    }));
    let seed = 7;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const ten = pickQuestions(many, 10, rnd);
    assert.equal(ten.length, 10);
    assert.equal(new Set(ten.map((q) => q.id)).size, 10);
    const order = ten.map((q) => q.position);
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.equal(pickQuestions(many, 100).length, 62);
    assert.equal(pickQuestions(many.slice(0, 4), 10).length, 4);
  });
  it("объём: 10 / 20 / 30 / 50 меньше пула, «Все» и своё число 1…max", () => {
    assert.deepEqual(sizeOptions(62), [10, 20, 30, 50]);
    assert.deepEqual(sizeOptions(30), [10, 20]);
    assert.deepEqual(sizeOptions(11), [10]);
    assert.equal(parseCustomSize("17", 62), 17);
    assert.equal(parseCustomSize(" 62 ", 62), 62);
    assert.equal(parseCustomSize("0", 62), null);
    assert.equal(parseCustomSize("63", 62), null);
    assert.equal(parseCustomSize("2.5", 62), null);
    assert.equal(parseCustomSize("-3", 62), null);
    assert.equal(parseCustomSize("", 62), null);
    assert.equal(sizeCount("all", 62), 62);
    assert.equal(sizeCount(30, 62), 30);
    assert.equal(sizeCount(80, 62), 62);
  });
  it("объём: по умолчанию и последний выбор по режиму", () => {
    assert.equal(defaultSize("training", 62), 10);
    assert.equal(defaultSize("exam", 62), 20);
    assert.equal(defaultSize("exam", 15), "all");
    assert.equal(rememberedSize(null, "exam", 62), 20);
    let raw = rememberSize(null, "exam", 17);
    raw = rememberSize(raw, "training", "all");
    assert.equal(rememberedSize(raw, "exam", 62), 17);
    assert.equal(rememberedSize(raw, "training", 62), "all");
    // Запомненное больше нового пула — «Все»
    assert.equal(rememberedSize(raw, "exam", 12), "all");
    assert.equal(rememberedSize("{битое", "training", 62), 10);
    assert.equal(rememberedSize('{"exam":0}', "exam", 62), 20);
  });
  it("готовность группы: без рейтинга, кто не начинал", () => {
    const g = groupReadiness(
      POOL,
      [
        attempt([["q1", true], ["q2", true], ["q3", true], ["q4", true]], "1", { studentId: "s1", mode: "exam", score: 100 }),
        attempt([["q3", false]], "2", { studentId: "s2" }),
      ],
      [
        { id: "s1", name: "Аманов А." },
        { id: "s2", name: "Борисова Б." },
        { id: "s3", name: "Ветров В." },
      ],
    );
    assert.equal(g.students, 3);
    assert.equal(g.trained, 2);
    assert.equal(g.avgExamScore, 100);
    assert.equal(g.avgReadiness, 50);
    assert.deepEqual(g.weak, [{ title: "Сложность", students: 1 }]);
    assert.deepEqual(g.notStarted, ["Ветров В."]);
  });
  it("демо: у экзамена с преподавателем — опубликованный банк, пул без ключей", () => {
    const db = createSeed();
    const exams = demoExams(db);
    const algo = exams.find((e) => e.teacherId);
    assert.ok(algo, "экзамен с преподавателем");
    const pool = demoPool(db, algo!);
    assert.equal(pool.published, true);
    assert.ok(pool.topics.length > 0);
    assert.ok(pool.topics.every((t) => t.questions.every((x) => x.correct.length === 0 && !x.explanation)));
    const none = exams.find((e) => !e.teacherId)!;
    assert.deepEqual(demoPool(db, none), EMPTY_POOL);
    assert.ok(exams.every((e) => !/\*/.test(e.subject)));
  });
  it("темы — по полю «тема» банка в порядке вопросов; без темы — одна общая", () => {
    const pool = poolFromQuestions(
      [{ id: "a", topic: "", position: 2, text: "x", options: ["a","b"], correct: [0], explanation: "" }, { id: "b", topic: "Логика", position: 1, text: "y", options: ["a","b"], correct: [0], explanation: "" }, { id: "c", topic: "", position: 3, text: "z", options: ["a","b"], correct: [0], explanation: "" }],
      true,
    );
    assert.deepEqual(pool.topics.map((t) => [t.title, t.questions.map((x) => x.id)]), [["Логика", ["b"]], ["", ["a", "c"]]]);
  });
});

describe("Blink: экзамены", () => {
  it("вопросы про экзамены — блок «Экзамены»; ответ в «спроси меня» — тоже", () => {
    assert.ok(needsExamData("какие у меня экзамены на этой неделе", []));
    assert.ok(needsExamData("составь план подготовки к философии", []));
    assert.ok(needsExamData("разбери мои ошибки", []));
    assert.ok(needsExamData("емтихан қашан", []));
    assert.ok(needsExamData("Б", [{ role: "user", text: "спроси меня как на экзамене" }, { role: "assistant", text: "Вопрос 1…" }]));
    assert.ok(!needsExamData("что такое рекурсия", []));
    assert.ok(needsPlatformData("разбери мои ошибки", [], []));
  });
  const student: StudentBlinkContext = {
    role: "student",
    now: NOW,
    name: "Данияр",
    group: "CS-2401",
    lessons: [],
    results: [],
    gpa: null,
    deadlines: [],
    modules: [],
    test: null,
    passedTests: [],
  } as unknown as StudentBlinkContext;
  const ctx = (question: string) => localAnswer(question, student);
  it("расписание экзаменов — к ИИ, «оценка за экзамен» — локально", () => {
    assert.equal(ctx("какие у меня экзамены на этой неделе").unknown, true);
    assert.equal(ctx("спроси меня как на экзамене").unknown, true);
    assert.equal(ctx("когда сессия").unknown, true);
    assert.notEqual(ctx("оценка за экзамен").unknown, true);
  });
  it("блок: нет экзаменов — так и сказано, дат нет", () => {
    const text = examsContext({ exams: [], pools: {}, attempts: [], question: "какие экзамены", now: NOW });
    assert.match(text, /не добавлено ни одного/);
    assert.doesNotMatch(text, /\d{2}\.12\.2026,/);
  });
  it("блок: даты из данных, фокус — названный экзамен, вопросы банка с ключом и пояснением", () => {
    const exams = [exam({ id: "e0", subject: "Численные методы", date: "2026-12-14", startsAt: "09:00", endsAt: "10:30" }), exam({ id: "e1" })];
    assert.equal(mentionedExam("план подготовки к философии", exams)?.id, "e1");
    const input = {
      exams,
      pools: { e1: POOL },
      attempts: [attempt([["q1", false]], "1")],
      question: "спроси меня по философии",
      now: NOW,
    };
    const selection = blinkBankSelection(input);
    assert.equal(selection?.examId, "e1");
    assert.deepEqual(selection?.mistakes, ["q1"]);
    assert.ok(!selection?.quiz.includes("q1"));
    const text = examsContext({
      ...input,
      keys: { q1: { correct: 0, explanation: "Стек — последним пришёл, первым ушёл" }, q2: { correct: 1, explanation: "" } },
    });
    assert.match(text, /пн 14\.12\.2026, 09:00–10:30: Численные методы/);
    assert.match(text, /вт 15\.12\.2026, 14:15–15:45: Философия .*завтра/);
    assert.match(text, /Подготовка к «Философия»/);
    assert.match(text, /Материалы преподавателя: 4 вопр\.; темы: «Стеки» \(2\), «Сложность» \(2\)/);
    assert.match(text, /ответ студента: Очередь; правильно: А\) Стек; пояснение преподавателя: Стек — последним/);
    assert.match(text, /\[Стеки\] FIFO\? \| А\) Стек Б\) Очередь \| ключ: Б/);
    assert.match(text, /не спорь с ним/);
  });
  it("блок: опрос — сначала названная тема, затем слабые; весь банк не уходит", () => {
    const many = poolFromQuestions(
      Array.from({ length: 40 }, (_, i) => ({
        id: `x${i}`,
        topic: i < 30 ? "Общая" : "Рекурсия",
        position: i,
        text: `Вопрос ${i}?`,
        options: ["a", "b"],
        correct: [],
        explanation: "",
      })),
      true,
    );
    const sel = blinkBankSelection({ exams: [exam({ id: "e1" })], pools: { e1: many }, attempts: [], question: "спроси меня про рекурсию", now: NOW });
    assert.equal(sel?.quiz.length, 12);
    assert.deepEqual(sel?.quiz.slice(0, 10), Array.from({ length: 10 }, (_, i) => `x${30 + i}`));
  });
  it("блок: банк не опубликован — материалов преподавателя нет, ничего не выдумывать", () => {
    const text = examsContext({ exams: [exam()], pools: {}, attempts: [], question: "спроси меня", now: NOW });
    assert.match(text, /Материалов преподавателя к этому экзамену пока нет/);
    assert.match(text, /не выдумывай/);
  });
});
