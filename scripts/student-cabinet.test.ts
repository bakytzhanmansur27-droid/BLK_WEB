/**
 * Кабинет студента: основа обучения (импорт, подписи), ИУП, транскрипт,
 * тип теста и подсказка в ведомости.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  academicYearLabel,
  fundingText,
  parseFunding,
  studentImportPlan,
  studentStudyPlan,
  type CurriculumItem,
  type Student,
  type ImportContext,
  type RawRow,
} from "../lib/data";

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
