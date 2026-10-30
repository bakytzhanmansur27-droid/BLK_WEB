/**
 * Кабинет студента: основа обучения (импорт, подписи), ИУП, транскрипт,
 * тип теста и подсказка в ведомости.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fundingText,
  parseFunding,
  studentImportPlan,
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
