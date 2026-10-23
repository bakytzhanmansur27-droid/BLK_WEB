/**
 * Коды студентов и преподавателей: автонумерация без предела 999 и
 * свободные ID в импорте (lib/data/codes.ts, lib/data/import.ts).
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignIds, codeError } from "../lib/data/codes";
import {
  validateStudents,
  validateTeachers,
  type ImportContext,
  type RawRow,
} from "../lib/data/import";
import { nextStudentId, nextTeacherId } from "../lib/data/selectors";
import type { Database, Teacher } from "../lib/data/types";

const now = new Date("2026-10-11T10:00:00+05:00");
const range = <T>(n: number, f: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => f(i + 1));

describe("автонумерация студентов: ST-{год}{4+ цифры}", () => {
  it("1000-й студент после ST-24001…ST-24999 — ST-261000", () => {
    const taken = range(999, (i) => `ST-24${String(i).padStart(3, "0")}`);
    assert.deepEqual(assignIds("students", taken, 2, now), [
      "ST-261000",
      "ST-261001",
    ]);
  });
  it("новый номер — 4 цифры, продолжает прежние 3-значные", () => {
    assert.equal(
      assignIds("students", ["ST-24002", "ST-24023"], 1, now)[0],
      "ST-260024",
    );
  });
  it("после 4-значных — дальше, 10000-й — 5 цифр", () => {
    assert.equal(assignIds("students", ["ST-259999"], 1, now)[0], "ST-2610000");
  });
  it("свободные коды из импорта не сбивают счётчик, занятые без учёта регистра пропускаются", () => {
    assert.deepEqual(
      assignIds("students", ["2024/017", "ИС-5", "st-260001"], 2, now),
      ["ST-260002", "ST-260003"],
    );
  });
  it("nextStudentId — тот же счётчик", () => {
    const db = {
      students: range(999, (i) => ({
        id: `ST-24${String(i).padStart(3, "0")}`,
      })),
    } as unknown as Database;
    assert.equal(nextStudentId(db, now), "ST-261000");
  });
});

describe("автонумерация преподавателей: T-{номер} без предела 999", () => {
  it("1000-й преподаватель после T-001…T-999 — T-1000", () => {
    const taken = range(999, (i) => `T-${String(i).padStart(3, "0")}`);
    assert.deepEqual(assignIds("teachers", taken, 2), ["T-1000", "T-1001"]);
    assert.equal(
      nextTeacherId(taken.map((id) => ({ id }) as Teacher)),
      "T-1000",
    );
  });
  it("первый — T-001, свободные коды не считаются", () => {
    assert.deepEqual(assignIds("teachers", ["Т-Иванов", "KZ-17"], 1), [
      "T-001",
    ]);
  });
});

describe("codeError: любой непустой код до 30 символов, без учёта регистра", () => {
  const taken = [{ id: "ST-24002" }];
  for (const ok of [
    "ST-261000",
    "2024/017",
    "Студент 17 (каз)",
    "Я".repeat(30),
  ])
    it(`можно: ${ok}`, () => assert.equal(codeError("ID", taken, ok), null));
  it("занят в другом регистре", () =>
    assert.match(
      codeError("ID", taken, "st-24002") ?? "",
      /ST-24002 уже занят/,
    ));
  it("длиннее 30", () =>
    assert.match(
      codeError("ID", taken, "Я".repeat(31)) ?? "",
      /не длиннее 30/,
    ));
});

// ─── Импорт ─────────────────────────────────────────────────────────────────

const ctx: ImportContext = {
  groups: [{ id: "ИС 2-23 (каз)", course: 2 }],
  subjects: [],
  students: [
    { id: "ST-24002", email: "d@blk.edu", iin: null, archivedAt: null },
  ],
  teachers: [{ id: "T-001", email: "t@blk.edu", archivedAt: null }],
  departments: [{ name: "Информационные системы" }],
  specialties: [],
};
const row = (n: number, values: Record<string, string>): RawRow => ({
  row: n,
  values,
});
const student = (n: number, id: string) =>
  row(n, {
    ФИО: `Студент Номер${n}`,
    Email: `s${n}@blk.edu`,
    Группа: "ис 2-23 (КАЗ)",
    ID: id,
  });

describe("импорт: свободные ID студентов и преподавателей", () => {
  const checked = validateStudents(ctx, [
    student(2, "  2024/017  "),
    student(3, "ST-261000"),
    student(4, "st-24002"),
    student(5, "2024/017"),
    student(6, "Я".repeat(31)),
    student(7, ""),
  ]);
  const errorsOf = (n: number) =>
    checked.find((r) => r.row === n)!.errors.join(" ");
  it("любой код принимается как есть (без пробелов по краям), группа — без учёта регистра", () => {
    assert.equal(checked[0].input?.id, "2024/017");
    assert.equal(checked[0].input?.group, "ИС 2-23 (каз)");
    assert.equal(checked[1].input?.id, "ST-261000");
  });
  it("занятый в базе (другой регистр), повтор в файле, > 30 — ошибка", () => {
    assert.match(errorsOf(4), /ST-24002 уже занят/);
    assert.match(errorsOf(5), /повторяется \(строка 2\)/);
    assert.match(errorsOf(6), /не длиннее 30/);
  });
  it("пустой ID — выдаст система", () =>
    assert.equal(checked[5].input?.id, null));

  it("преподаватель: T-1000 и свободный код — можно, t-001 — занят", () => {
    const teacher = (n: number, id: string) =>
      row(n, {
        ФИО: `Преподаватель Номер${n}`,
        Email: `t${n}@blk.edu`,
        Кафедра: "Информационные системы",
        Должность: "Преподаватель",
        ID: id,
      });
    const [a, b, c] = validateTeachers(ctx, [
      teacher(2, "T-1000"),
      teacher(3, "Каф-ИС/12"),
      teacher(4, "t-001"),
    ]);
    assert.equal(a.input?.id, "T-1000", a.errors.join(" "));
    assert.equal(b.input?.id, "Каф-ИС/12", b.errors.join(" "));
    assert.match(c.errors.join(" "), /T-001 уже занят/);
  });

  it("кафедра — из справочника учреждения (регистр не важен), пусто — без кафедры", () => {
    const teacher = (n: number, department: string) =>
      row(n, {
        ФИО: `Преподаватель Кафедры${n}`,
        Email: `dep${n}@blk.edu`,
        Кафедра: department,
        Должность: "Преподаватель",
      });
    const [a, b, c] = validateTeachers(ctx, [
      teacher(2, "  информационные   системы "),
      teacher(3, ""),
      teacher(4, "Математика"),
    ]);
    assert.equal(a.input?.department, "Информационные системы");
    assert.equal(b.input?.department, "", b.errors.join(" "));
    assert.match(c.errors.join(" "), /Кафедры «Математика» нет в справочнике/);
  });
});
