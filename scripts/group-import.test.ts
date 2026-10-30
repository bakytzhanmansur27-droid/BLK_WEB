/**
 * Массовое создание групп: новые группы при импорте студентов и импорт
 * групп из файла (lib/data/import.ts: studentImportPlan, validateGroups).
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  groupsToCreate,
  importActivityText,
  parseTable,
  studentImportPlan,
  validateGroups,
  type ImportContext,
  type RawRow,
} from "../lib/data";

const ctx: ImportContext = {
  groups: [
    { id: "CS-2401", course: 2 },
    { id: "ПО-21", course: 3 },
  ],
  subjects: [],
  students: [
    { id: "ST-24001", email: "taken@blk.edu", iin: null, archivedAt: null },
  ],
  teachers: [
    { id: "T-001", email: "b.sarsenbaev@blk.edu", archivedAt: null },
    { id: "T-002", email: "old@blk.edu", archivedAt: "2026-01-01T00:00:00Z" },
  ],
  departments: [],
  specialties: [
    { id: "sp-is", code: "6B06101", name: "Информационные системы" },
  ],
};

let line = 1;
const row = (values: Record<string, string>): RawRow => ({
  row: ++line,
  values,
});
const student = (n: number, group: string, course = "") =>
  row({
    ФИО: `Студент Номер${n}`,
    Email: `s${n}@blk.edu`,
    Группа: group,
    Курс: course,
  });

describe("импорт студентов: группы, которых нет в системе", () => {
  it("100 студентов в 5 новых групп — не ошибка, группы будут созданы", () => {
    const codes = ["ИС 1-26", "ИС 2-26", "Бух-101 (каз)", "ПО-26", "Мех-1"];
    const rows = Array.from({ length: 100 }, (_, i) =>
      student(i + 1, codes[i % 5], String(((i % 5) % 4) + 1)),
    );
    const plan = studentImportPlan(ctx, rows);
    assert.equal(plan.rows.filter((r) => r.input).length, 100);
    assert.deepEqual(
      groupsToCreate(plan).map((g) => [g.id, g.course, g.students]),
      [
        ["ИС 1-26", 1, 20],
        ["ИС 2-26", 2, 20],
        ["Бух-101 (каз)", 3, 20],
        ["ПО-26", 4, 20],
        ["Мех-1", 1, 20],
      ],
    );
  });

  it("регистр и лишние пробелы не важны: одна новая группа, существующая находится", () => {
    const plan = studentImportPlan(ctx, [
      student(201, "ИС  3-26", "1"),
      student(202, "ис 3-26 ", ""),
      student(203, "по-21", ""),
    ]);
    assert.equal(plan.newGroups.length, 1);
    assert.equal(plan.newGroups[0].id, "ИС 3-26");
    assert.equal(plan.newGroups[0].students, 2);
    assert.equal(plan.rows[1].input?.group, "ИС 3-26");
    assert.equal(plan.rows[2].input?.group, "ПО-21");
  });

  it("разные курсы у одной новой группы — ошибка у всех её строк", () => {
    const plan = studentImportPlan(ctx, [
      student(301, "Х-1", "1"),
      student(302, "Х-1", "2"),
      student(303, "Х-1", ""),
    ]);
    for (const r of plan.rows)
      assert.match(r.errors.join(" "), /в файле разные курсы: 1, 2/);
    assert.equal(groupsToCreate(plan).length, 0);
  });

  it("курс не указан — ошибка, пока не выбран в предпросмотре", () => {
    const rows = [student(401, "Y-1"), student(402, "Y-1")];
    const without = studentImportPlan(ctx, rows);
    assert.match(
      without.rows[0].errors.join(),
      /Укажите курс новой группы «Y-1»/,
    );
    assert.equal(groupsToCreate(without).length, 0);
    const chosen = studentImportPlan(ctx, rows, { courses: { "y-1": 2 } });
    assert.deepEqual(
      groupsToCreate(chosen).map((g) => [g.id, g.course, g.students]),
      [["Y-1", 2, 2]],
    );
    const outOfRange = studentImportPlan(ctx, rows, { courses: { "y-1": 9 } });
    assert.equal(groupsToCreate(outOfRange).length, 0);
  });

  it("create: false — строки с новыми группами пропускаются, как раньше", () => {
    const plan = studentImportPlan(ctx, [student(501, "Z-1", "1")], {
      create: false,
    });
    assert.match(plan.rows[0].errors.join(), /Группы «Z-1» нет в системе/);
    assert.equal(groupsToCreate(plan).length, 0);
  });

  it("строки с другими ошибками не попадают в группу; группа без студентов не создаётся", () => {
    const plan = studentImportPlan(ctx, [
      row({ ФИО: "Один", Email: "taken@blk.edu", Группа: "W-1", Курс: "1" }),
    ]);
    assert.equal(plan.rows[0].input, null);
    assert.equal(plan.newGroups[0].students, 0);
    assert.equal(groupsToCreate(plan).length, 0);
  });

  it("курс вне диапазона и несовпадение с существующей группой", () => {
    const plan = studentImportPlan(ctx, [
      student(601, "V-1", "7"),
      student(602, "CS-2401", "3"),
    ]);
    assert.match(
      plan.rows[0].errors.join(),
      /Курс «7» — целое число от 1 до 4/,
    );
    assert.match(
      plan.rows[1].errors.join(),
      /не совпадает с курсом группы \(2\)/,
    );
  });

  it("код новой группы длиннее 30 символов — ошибка строки", () => {
    const plan = studentImportPlan(ctx, [student(701, "Я".repeat(31), "1")]);
    assert.match(plan.rows[0].errors.join(), /не длиннее 30/);
  });
});

describe("импорт групп из файла", () => {
  const parsed = parseTable(
    [
      // Прежний шаблон: «Образовательная программа» — та же колонка «Специальность»
      ["Группа", "Курс", "Образовательная программа", "Куратор"],
      ["ИС 1-26", "1", "Информационные системы", "T-001"],
      ["ис 2-26", "2", "6b06101", "B.Sarsenbaev@blk.edu"],
      ["ИС 1-26", "1", "", ""],
      ["cs-2401", "2", "", ""],
      ["Мех-1", "5", "", ""],
      ["Мех-2", "", "", "T-404"],
      ["Мех-3", "1", "", "old@blk.edu"],
      ["", "1", "", ""],
      ["Мех-4", "1", "Нет такой", ""],
    ],
    "groups",
  );
  // Форма обучения — необязательная колонка
  const forms = parseTable(
    [
      ["Группа", "Курс", "Форма обучения"],
      ["Ф-1", "1", "Очная"],
      ["Ф-2", "1", "заочно"],
      ["Ф-3", "1", "сырттай"],
      ["Ф-4", "1", ""],
      ["Ф-5", "1", "ускоренная"],
    ],
    "groups",
  );

  it("шапка шаблона читается, «Курс» и «Группа» обязательны", () => {
    assert.ok(parsed.ok);
    const bad = parseTable(
      [
        ["Группа", "Программа"],
        ["А", "Б"],
      ],
      "groups",
    );
    assert.ok(!bad.ok && /Нет колонок: Курс/.test(bad.error));
  });

  const checked = parsed.ok ? validateGroups(ctx, parsed.rows) : [];
  const errorsOf = (n: number) => checked[n].errors.join(" ");

  it("куратор — по ID или email; специальность — по названию или коду, необязательна", () => {
    assert.deepEqual(checked[0].input, {
      id: "ИС 1-26",
      course: 1,
      specialtyId: "sp-is",
      studyForm: null,
      curatorId: "T-001",
    });
    assert.equal(checked[1].input?.curatorId, "T-001");
    assert.equal(checked[1].input?.id, "ис 2-26");
    assert.equal(checked[1].input?.specialtyId, "sp-is");
    assert.match(errorsOf(8), /Специальности «Нет такой» нет в справочнике/);
  });

  it("ошибки: дубль в файле и в базе, курс, неизвестный и архивный куратор, пусто", () => {
    assert.match(errorsOf(2), /Группа повторяется \(строка 2\)/);
    assert.match(errorsOf(3), /Группа CS-2401 уже существует/);
    assert.match(errorsOf(4), /Курс «5» — целое число от 1 до 4/);
    assert.match(errorsOf(5), /Не указан курс/);
    assert.match(errorsOf(5), /Куратор «T-404» не найден/);
    assert.match(errorsOf(6), /Куратор T-002 в архиве/);
    assert.match(errorsOf(7), /Не указана группа/);
  });

  it("форма обучения: из списка или синоним (рус/каз), пусто — не указана, иначе ошибка", () => {
    assert.ok(forms.ok);
    const rows = forms.ok ? validateGroups(ctx, forms.rows) : [];
    assert.deepEqual(
      rows.slice(0, 4).map((r) => r.input?.studyForm),
      ["Очная", "Заочная", "Заочная", null],
    );
    assert.match(
      rows[4].errors.join(" "),
      /Форма обучения «ускоренная» — допустимо: Очная, Заочная, Вечерняя, Дистанционная или пусто/,
    );
  });

  it("текст в ленте", () => {
    assert.equal(
      importActivityText("groups", 12, 1),
      "Импорт групп из Excel: добавлено 12 групп, пропущено 1",
    );
    assert.equal(
      importActivityText("students", 100, 0, 5),
      "Импорт из Excel: добавлено 100 студентов, новых групп: 5",
    );
  });
});
