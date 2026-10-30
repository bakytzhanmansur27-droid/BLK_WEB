/**
 * Импорт учебного плана из Excel (lib/data/curriculum-import.ts:
 * planCurriculum): разбор ячеек, что добавится / обновится / без
 * изменений, новые дисциплины, ошибки по строкам; демо-API записывает
 * строки без ошибок — и у студента группы сразу появляется ИУП.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  IMPORT_COLUMNS,
  parseControl,
  parseCredits,
  parseHours,
  parseSemester,
  parseTable,
  planCurriculum,
  studentStudyPlan,
  type RawRow,
} from "../lib/data";
import { createSeed } from "../lib/data/seed";

const rows = (...list: Record<string, string>[]): RawRow[] =>
  list.map((values, i) => ({ row: i + 2, values }));

const line = (
  group: string,
  semester: string,
  subject: string,
  credits: string,
  more: Record<string, string> = {},
) => ({
  Группа: group,
  Семестр: semester,
  Дисциплина: subject,
  Кредиты: credits,
  ...more,
});

describe("ячейки учебного плана", () => {
  it("семестр — номер 1–8, «2.0», «2 семестр», «2-й»", () => {
    assert.equal(parseSemester("2"), 2);
    assert.equal(parseSemester("2.0"), 2);
    assert.equal(parseSemester("3 семестр"), 3);
    assert.equal(parseSemester("2-й"), 2);
    assert.equal(parseSemester(" "), null);
    assert.ok(Number.isNaN(parseSemester("0")));
    assert.ok(Number.isNaN(parseSemester("9")));
    assert.ok(Number.isNaN(parseSemester("осенний")));
  });
  it("кредиты — целое 1–15, часы — 1–900", () => {
    assert.equal(parseCredits("5"), 5);
    assert.equal(parseCredits("5,0"), 5);
    assert.equal(parseCredits(""), null);
    assert.ok(Number.isNaN(parseCredits("пять")));
    assert.ok(Number.isNaN(parseCredits("4.5")));
    assert.ok(Number.isNaN(parseCredits("16")));
    assert.equal(parseHours("150"), 150);
    assert.ok(Number.isNaN(parseHours("901")));
  });
  it("форма контроля — без регистра, ё = е, сокращения и казахский", () => {
    assert.equal(parseControl("экзамен"), "Экзамен");
    assert.equal(parseControl("Диф. зачет"), "Дифференцированный зачёт");
    assert.equal(
      parseControl("Дифференцированный зачёт"),
      "Дифференцированный зачёт",
    );
    assert.equal(parseControl("ЗАЧЕТ"), "Зачёт");
    assert.equal(parseControl("Курсовая"), "Курсовая работа");
    assert.equal(parseControl("емтихан"), "Экзамен");
    assert.equal(parseControl("сынақ"), "Зачёт");
    assert.equal(parseControl(""), null);
    assert.equal(parseControl("Реферат"), undefined);
  });
});

describe("шаблон учебного плана", () => {
  it("колонки шаблона читаются; без обязательных — понятная ошибка", () => {
    const header = [...IMPORT_COLUMNS.curriculum];
    const parsed = parseTable(
      [header, ["CS-2401", "2", "Философия", "3", "", "Экзамен", ""]],
      "curriculum",
    );
    assert.ok(parsed.ok);
    assert.equal(parsed.rows[0].row, 2);
    assert.equal(parsed.rows[0].values["Форма контроля"], "Экзамен");

    const missing = parseTable(
      [
        ["Группа", "Дисциплина"],
        ["CS-2401", "Философия"],
      ],
      "curriculum",
    );
    assert.ok(!missing.ok);
    assert.match(missing.error, /Семестр, Кредиты/);
    assert.match(missing.error, /учебного плана/);
  });
  it("синонимы шапки: «Вид контроля», «Ведущий преподаватель», «Кредитов»", () => {
    const parsed = parseTable(
      [
        [
          "Группа",
          "Семестр",
          "Дисциплина",
          "Кредитов",
          "Вид контроля",
          "Ведущий преподаватель",
        ],
        ["CS-2401", "1", "Алгоритмы", "5", "Экзамен", "T-001"],
      ],
      "curriculum",
    );
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.rows[0].values, {
      Группа: "CS-2401",
      Семестр: "1",
      Дисциплина: "Алгоритмы",
      Кредиты: "5",
      "Форма контроля": "Экзамен",
      Преподаватель: "T-001",
    });
  });
});

describe("план импорта", () => {
  const db = createSeed();

  it("новая строка плана, обновление, без изменений", () => {
    const plan = planCurriculum(
      db,
      rows(
        // Нет в плане CS-2401 на 2 семестр — добавится, часы = кредиты × 30
        line("cs-2401", "2", "философия", "3", { "Форма контроля": "Зачёт" }),
        // Есть (algo, 1 семестр, 5 кредитов, экзамен) — обновится
        line("CS-2401", "1", "Алгоритмы и структуры данных", "6", {
          "Форма контроля": "Курсовая работа",
        }),
        // Есть и совпадает — без изменений; пустые контроль и ведущий не меняются
        line("CS-2401", "1", "Базы данных", "5"),
      ),
    );
    assert.equal(plan.skipped, 0);
    assert.deepEqual(plan.insert, [
      {
        group: "CS-2401",
        semester: 2,
        subjectId: "philosophy",
        teacherId: null,
        credits: 3,
        hours: 90,
        control: "Зачёт",
      },
    ]);
    assert.equal(plan.update.length, 1);
    const algo = plan.update[0].input;
    assert.equal(algo.credits, 6);
    assert.equal(algo.hours, 180);
    assert.equal(algo.control, "Курсовая работа");
    assert.equal(algo.teacherId, "T-001");
    assert.deepEqual(plan.rows[1].changes, [
      "кредиты 5 → 6",
      "часы 150 → 180",
      "контроль Экзамен → Курсовая работа",
    ]);
    assert.equal(plan.same, 1);
    assert.equal(plan.rows[2].action, "same");
  });

  it("неизвестная дисциплина — будет создана (одна на несколько строк)", () => {
    const plan = planCurriculum(
      db,
      rows(
        line("CS-2401", "2", "Теория вероятностей", "4"),
        line("SE-2402", "3", "теория  вероятностей", "4"),
      ),
    );
    assert.equal(plan.newSubjects.length, 1);
    const subject = plan.newSubjects[0];
    assert.equal(subject.name, "Теория вероятностей");
    assert.equal(subject.credits, 4);
    assert.match(subject.id, /^S-\d{3}$/);
    assert.ok(plan.rows.every((r) => r.newSubject && r.action === "insert"));
    assert.ok(plan.insert.every((c) => c.subjectId === subject.id));
  });

  it("ошибки по строкам; остальные строки готовы", () => {
    const plan = planCurriculum(
      db,
      rows(
        line("НЕТ-ТАКОЙ", "1", "Философия", "3"),
        line("CS-2401", "13", "Философия", "3"),
        line("CS-2401", "2", "Философия", "три"),
        line("CS-2401", "2", "Философия", "3", { "Форма контроля": "Реферат" }),
        line("CS-2401", "2", "Философия", "3", { Преподаватель: "Нет Такого" }),
        line("CS-2401", "2", "Сетевое администрирование", "4", {
          Преподаватель: "b.sarsenbaev@blk.edu",
        }),
        line("CS-2401", "2", "сетевое администрирование", "4"),
      ),
    );
    const errors = plan.rows.map((r) => r.errors.join("; "));
    assert.match(errors[0], /Группы «НЕТ-ТАКОЙ» нет в системе/);
    assert.match(errors[1], /Семестр «13» — номер от 1 до 8/);
    assert.match(errors[2], /Кредиты «три» — целое число от 1 до 15/);
    assert.match(errors[3], /Форма контроля «Реферат» — допустимо: Экзамен/);
    assert.match(errors[4], /Преподаватель «Нет Такого» не найден/);
    assert.equal(errors[5], "");
    assert.equal(plan.insert[0].teacherId, "T-001");
    assert.match(
      errors[6],
      /повторяется в плане CS-2401 на 2 семестр \(строка 7\)/,
    );
    assert.equal(plan.skipped, 6);
    assert.equal(plan.insert.length, 1);
    // Новая дисциплина — только из строк без ошибок
    assert.deepEqual(
      plan.newSubjects.map((s) => s.name),
      ["Сетевое администрирование"],
    );
  });
});

describe("демо-API: импорт записывает строки без ошибок → ИУП", async () => {
  const { createDataApi } = await import("../lib/data/api");
  const { createLocalStore } = await import("../lib/data/store");

  it("ошибочная строка не мешает остальным; у студента группы — ИУП", async () => {
    const store = createLocalStore();
    const api = createDataApi(store);
    const before = store.getSnapshot().curriculum.length;
    const report = await api.importCurriculum(
      rows(
        line("CS-2401", "2", "Теория вероятностей", "4", {
          "Форма контроля": "Экзамен",
          Преподаватель: "Сарсенбаев Б. К.",
        }),
        line("CS-2401", "1", "Алгоритмы и структуры данных", "6"),
        line("CS-2401", "2", "Философия", "много"),
      ),
    );
    assert.equal(report.inserted, 1);
    assert.equal(report.updated, 1);
    assert.deepEqual(report.subjects, ["Теория вероятностей"]);
    assert.deepEqual(
      report.skipped.map((s) => [s.row, s.title]),
      [[4, "Философия · CS-2401 · 2 семестр"]],
    );

    const db = store.getSnapshot();
    assert.equal(db.curriculum.length, before + 1);
    const subject = db.subjects.find((s) => s.name === "Теория вероятностей");
    assert.ok(subject);
    // Повторный импорт того же файла — без дублей
    const again = await api.importCurriculum(
      rows(line("CS-2401", "2", "Теория вероятностей", "4")),
    );
    assert.equal(again.inserted, 0);
    assert.equal(again.same, 1);
    assert.equal(store.getSnapshot().curriculum.length, before + 1);

    // ST-24002 — CS-2401, 1 курс: ИУП — семестры 1 и 2
    const plan = studentStudyPlan(store.getSnapshot(), "ST-24002");
    assert.ok(plan);
    const spring = plan.semesters.find((s) => s.studySemester === 2)!;
    const row = spring.rows.find((r) => r.subjectId === subject.id);
    assert.deepEqual(
      row && [row.subject, row.credits, row.hours, row.control],
      ["Теория вероятностей", 4, 120, "Экзамен"],
    );
    const autumn = plan.semesters.find((s) => s.studySemester === 1)!;
    assert.equal(autumn.rows.find((r) => r.subjectId === "algo")?.credits, 6);
  });
});
