/**
 * Кабинет студента: основа обучения (импорт, подписи), ИУП, транскрипт,
 * тип теста и подсказка в ведомости.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  academicYearLabel,
  computeGpa,
  letter,
  studentTranscript,
  type Grade,
  fundingText,
  parseFunding,
  studentImportPlan,
  studentStudyPlan,
  TEST_KIND_PART,
  testInTerm,
  testKindScore,
  type Test,
  type TestResult,
  type CurriculumItem,
  type Student,
  type ImportContext,
  type RawRow,
} from "../lib/data";
import { transcriptHtml } from "../components/student/transcript-pdf";

const ctx: ImportContext = {
  groups: [{ id: "CS-2401", course: 2 }],
  subjects: [],
  students: [],
  teachers: [],
  departments: [],
  specialties: [],
};

const student0: Student = {
  id: "ST-1",
  name: "Сейтказы Данияр",
  email: "d@blk.edu",
  group: "CS-2401",
  course: 1,
  status: "Активен",
  iin: null,
  funding: "Грант",
  archivedAt: null,
};

let line = 1;
const row = (values: Record<string, string>): RawRow => ({
  row: ++line,
  values,
});
const student = (funding: string) =>
  row({
    ФИО: "Сейтказы Данияр",
    Email: `s${line}@blk.edu`,
    Группа: "CS-2401",
    "Основа обучения": funding,
  });

describe("основа обучения", () => {
  for (const [raw, value] of [
    ["Грант", "Грант"],
    ["грант", "Грант"],
    [" ГРАНТ ", "Грант"],
    ["бюджет", "Грант"],
    ["Платное", "Платное"],
    ["платно", "Платное"],
    ["ақылы", "Платное"],
    ["", null],
  ] as const)
    it(`«${raw}» → ${value}`, () => assert.equal(parseFunding(raw), value));

  it("неизвестное значение — undefined (ошибка строки)", () =>
    assert.equal(parseFunding("стипендия"), undefined));

  it("импорт: основа попадает в запись, пусто — не указана", () => {
    const plan = studentImportPlan(ctx, [student("Платное"), student("")]);
    assert.deepEqual(
      plan.rows.map((r) => r.input?.funding),
      ["Платное", null],
    );
  });

  it("импорт: неизвестная основа — ошибка строки с подсказкой", () => {
    const [r] = studentImportPlan(ctx, [student("частично")]).rows;
    assert.equal(r.input, null);
    assert.match(
      r.errors.join(" "),
      /Основа обучения «частично».*Грант, Платное/,
    );
  });

  it("подпись: не указана", () => {
    assert.equal(fundingText(null), "не указана");
    assert.equal(fundingText("Грант"), "Грант");
  });
});

describe("ИУП: учебный план группы на текущий учебный год", () => {
  const item = (
    id: string,
    semester: number,
    subjectId: string,
    credits: number,
    control: CurriculumItem["control"] = null,
  ): CurriculumItem => ({
    id,
    group: "SE-2303",
    semester,
    subjectId,
    teacherId: null,
    hours: credits * 30,
    credits,
    control,
  });
  const db = {
    students: [{ ...student0, group: "SE-2303", course: 2 }],
    groups: [
      {
        id: "SE-2303",
        course: 2,
        specialtyId: null,
        studyForm: null,
        curatorId: null,
        headmanId: null,
      },
    ],
    subjects: [
      { id: "db", name: "Базы данных", credits: 5 },
      { id: "algo", name: "Алгоритмы", credits: 5 },
      { id: "os", name: "Операционные системы", credits: 4 },
      { id: "pe", name: "Физическая культура", credits: 2 },
    ],
    curriculum: [
      item("c1", 3, "db", 5, "Экзамен"),
      item("c2", 3, "algo", 6),
      item("c3", 4, "os", 4, "Дифференцированный зачёт"),
      item("c4", 1, "pe", 2, "Зачёт"), // 1-й курс — не в этом году
      { ...item("c5", 3, "pe", 2), group: "SE-2402" }, // чужая группа
    ],
  };

  it("2-й курс — семестры обучения 3 и 4, по алфавиту, кредиты и итоги", () => {
    const plan = studentStudyPlan(db, "ST-1", 2026)!;
    assert.equal(plan.year, 2026);
    assert.deepEqual(
      plan.semesters.map((s) => [
        s.semester,
        s.studySemester,
        s.rows.map((r) => r.subject),
        s.credits,
      ]),
      [
        [1, 3, ["Алгоритмы", "Базы данных"], 11],
        [2, 4, ["Операционные системы"], 4],
      ],
    );
    assert.equal(plan.credits, 15);
    assert.equal(plan.hasControl, true);
    assert.equal(academicYearLabel(plan.year), "2026–2027");
  });

  it("форма контроля не указана нигде — колонку не показываем", () => {
    const plan = studentStudyPlan(
      {
        ...db,
        curriculum: db.curriculum.map((c) => ({ ...c, control: null })),
      },
      "ST-1",
      2026,
    )!;
    assert.equal(plan.hasControl, false);
  });

  it("пустой семестр — 0 кредитов, студента нет — null", () => {
    const plan = studentStudyPlan(
      { ...db, curriculum: [item("x", 3, "db", 5)] },
      "ST-1",
      2026,
    )!;
    assert.deepEqual(
      plan.semesters.map((s) => s.credits),
      [5, 0],
    );
    assert.equal(studentStudyPlan(db, "нет"), null);
  });
});

describe("транскрипт: все семестры, GPA за семестр и общий", () => {
  const subjects = [
    { id: "algo", name: "Алгоритмы", credits: 5 },
    { id: "db", name: "Базы данных", credits: 4 },
    { id: "pe", name: "Физическая культура", credits: 2 },
  ];
  const g = (
    year: number,
    semester: number,
    subjectId: string,
    rk1: number | null,
    rk2: number | null,
    exam: number | null,
    studentId = "ST-1",
  ): Grade => ({ studentId, subjectId, year, semester, rk1, rk2, exam });
  const grades = [
    g(2026, 1, "db", 95, 95, 95),
    g(2026, 1, "algo", 80, 80, 80),
    g(2026, 1, "pe", 90, 90, null), // без итога — не в GPA и кредитах
    g(2025, 2, "algo", 60, 60, 60),
    g(2026, 1, "db", 10, 10, 10, "ST-2"), // чужой
  ];

  it("семестры от раннего к позднему, дисциплины по алфавиту", () => {
    const t = studentTranscript({ grades, subjects }, "ST-1");
    assert.deepEqual(
      t.terms.map((x) => [
        x.term.year,
        x.term.semester,
        x.rows.map((r) => r.subject),
      ]),
      [
        [2025, 2, ["Алгоритмы"]],
        [2026, 1, ["Алгоритмы", "Базы данных", "Физическая культура"]],
      ],
    );
  });

  it("итог, буква и баллы — по шкале; без итога — null", () => {
    const t = studentTranscript({ grades, subjects }, "ST-1");
    const last = t.terms[1].rows;
    const db = last.find((r) => r.subjectId === "db")!;
    assert.equal(db.final, 95);
    assert.equal(db.letter, letter(95).letter);
    assert.equal(db.points, letter(95).points);
    const pe = last.find((r) => r.subjectId === "pe")!;
    assert.deepEqual([pe.final, pe.letter, pe.points], [null, null, null]);
  });

  it("GPA за семестр и общий — взвешенные по кредитам, только итоги", () => {
    const t = studentTranscript({ grades, subjects }, "ST-1");
    const fall = computeGpa([
      { credits: 4, final: 95 },
      { credits: 5, final: 80 },
    ]);
    assert.equal(t.terms[1].gpa, fall);
    assert.equal(t.terms[1].credits, 9);
    assert.equal(t.terms[0].gpa, computeGpa([{ credits: 5, final: 60 }]));
    assert.equal(
      t.gpa,
      computeGpa([
        { credits: 4, final: 95 },
        { credits: 5, final: 80 },
        { credits: 5, final: 60 },
      ]),
    );
    assert.equal(t.credits, 14);
    assert.equal(t.completed, 3);
  });

  it("оценок нет — пустой транскрипт, GPA null", () => {
    const t = studentTranscript({ grades: [], subjects }, "ST-1");
    assert.deepEqual(t, { terms: [], gpa: null, credits: 0, completed: 0 });
  });
});

describe("транскрипт PDF: данные — только текстом", () => {
  it("ФИО и названия экранируются, есть основа, специальность и итог", () => {
    const html = transcriptHtml(
      studentTranscript(
        {
          grades: [
            {
              studentId: "ST-1",
              subjectId: "x",
              year: 2026,
              semester: 1,
              rk1: 90,
              rk2: 90,
              exam: 90,
            },
          ],
          subjects: [{ id: "x", name: "<b>Химия</b>", credits: 3 }],
        },
        "ST-1",
      ),
      {
        id: "ST-1",
        name: '<img src=x onerror="alert(1)">',
        group: "CS-2401",
        course: 1,
        specialty: { code: "6B06101", name: "Информационные системы" },
        funding: "Грант",
      },
      new Date("2026-10-30T10:00:00Z"),
    );
    assert.ok(!html.includes("<img src=x"));
    assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
    assert.ok(html.includes("&lt;b&gt;Химия&lt;/b&gt;"));
    for (const s of [
      "6B06101 Информационные системы",
      "Грант",
      "CS-2401 · 1 курс",
      "30.10.2026",
    ])
      assert.ok(html.includes(s), s);
  });
});

describe("тип теста → подсказка в ведомости", () => {
  const test = (
    id: string,
    kind: Test["kind"],
    startedAt = "2026-10-01T04:00:00.000Z",
    extra: Partial<Test> = {},
  ): Test => ({
    id,
    title: `Тест ${id}`,
    subjectId: "algo",
    group: "CS-2401",
    teacherId: "T-001",
    timeLimit: 20,
    status: "Завершен",
    kind,
    startedAt,
    ...extra,
  });
  const result = (testId: string, score: number, studentId = "ST-1") =>
    ({
      id: `${testId}:${studentId}`,
      testId,
      studentId,
      answers: {},
      correct: 0,
      total: 1,
      score,
      timedOut: false,
      submittedAt: "2026-10-01T05:00:00.000Z",
    }) satisfies TestResult;
  const term = { year: 2026, semester: 1 };

  it("сессия и экзамен — колонка «Экзамен», РК1 / РК2 — свои, обычный — нигде", () => {
    assert.equal(TEST_KIND_PART["Сессия"], "exam");
    assert.equal(TEST_KIND_PART["Экзамен"], "exam");
    assert.equal(TEST_KIND_PART["РК1"], "rk1");
    assert.equal(TEST_KIND_PART["РК2"], "rk2");
    assert.equal(TEST_KIND_PART["Обычный"], null);
  });

  it("результат теста РК1 студента — в колонке РК1; нескольких — среднее", () => {
    const db = {
      tests: [test("a", "РК1"), test("b", "РК1"), test("c", "Обычный")],
      testResults: [result("a", 80), result("b", 91), result("c", 10)],
    };
    const hint = testKindScore(db, "ST-1", "CS-2401", "algo", "rk1", term)!;
    assert.equal(hint.score, 86);
    assert.deepEqual(
      hint.tests.map((t) => t.score),
      [80, 91],
    );
    assert.equal(
      testKindScore(db, "ST-1", "CS-2401", "algo", "rk2", term),
      null,
    );
  });

  it("экзамен и сессия вместе — в «Экзамен»", () => {
    const db = {
      tests: [test("e", "Экзамен"), test("s", "Сессия")],
      testResults: [result("e", 70), result("s", 90)],
    };
    assert.equal(
      testKindScore(db, "ST-1", "CS-2401", "algo", "exam", term)?.score,
      80,
    );
  });

  it("не считаются: чужой студент, другая группа / дисциплина, черновик, другой семестр", () => {
    const db = {
      tests: [
        test("g", "РК1", undefined, { group: "SE-2402" }),
        test("d", "РК1", undefined, { subjectId: "db" }),
        test("x", "РК1", undefined, { status: "Черновик" }),
        test("old", "РК1", "2025-10-01T04:00:00.000Z"),
        test("mine", "РК1"),
      ],
      testResults: [
        result("g", 100),
        result("d", 100),
        result("x", 100),
        result("old", 100),
        result("mine", 100, "ST-2"),
      ],
    };
    assert.equal(
      testKindScore(db, "ST-1", "CS-2401", "algo", "rk1", term),
      null,
    );
  });

  it("семестр без дат в настройках — по месяцам учебного года", () => {
    const past = { year: 2024, semester: 2 };
    assert.equal(testInTerm("2025-03-10T04:00:00.000Z", past), true);
    assert.equal(testInTerm("2024-11-10T04:00:00.000Z", past), false);
    assert.equal(
      testInTerm("2024-11-10T04:00:00.000Z", { year: 2024, semester: 1 }),
      true,
    );
  });
});

describe("файлы с именем-кодом", () => {
  it("код и uuid распознаются, обычные названия — нет", async () => {
    const { isOpaqueFileName } = await import("../lib/data/files");
    for (const name of [
      "kfgm66ycbhhz8ukb.pdf",
      "9f1c2a34-77ab-4e21-9c01-3f0a1b2c3d4e.docx",
    ])
      assert.equal(isOpaqueFileName(name), true, name);
    for (const name of [
      "Лекция 3.pdf",
      "report2024final.pdf",
      "homework_01.docx",
      "algorithms-lecture-3.pdf",
    ])
      assert.equal(isOpaqueFileName(name), false, name);
  });
});
