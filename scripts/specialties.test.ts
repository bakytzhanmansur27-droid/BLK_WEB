/**
 * Справочник «Специальности»: срок обучения, уровень, поиск, правила полей,
 * импорт из Excel (validateSpecialties) — те же правила, что check и
 * уникальные индексы specialties_* в базе (миграция 20261107120100).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findSpecialty,
  formatDuration,
  parseDuration,
  parseLevel,
  specialtyErrors,
  validateSpecialties,
  type RawRow,
  type SpecialtyInput,
} from "../lib/data";

describe("срок обучения", () => {
  it("годы, дробные годы, годы и месяцы, месяцы", () => {
    assert.equal(parseDuration("4"), 48);
    assert.equal(parseDuration("4 года"), 48);
    assert.equal(parseDuration("3,5"), 42);
    assert.equal(parseDuration("3 г. 10 мес."), 46);
    assert.equal(parseDuration("3 года 10 месяцев"), 46);
    assert.equal(parseDuration("2г10м"), 34);
    assert.equal(parseDuration("46 мес"), 46);
    assert.equal(parseDuration("3 жыл 10 ай"), 46);
  });
  it("пусто — null, не разобрать или вне 6 мес.…6 лет — NaN", () => {
    assert.equal(parseDuration("  "), null);
    assert.ok(Number.isNaN(parseDuration("четыре")));
    assert.ok(Number.isNaN(parseDuration("5 мес")));
    assert.ok(Number.isNaN(parseDuration("10")));
    assert.ok(Number.isNaN(parseDuration("4 г 2")));
  });
  it("показ: «4 г.», «3 г. 10 мес.», «10 мес.», нет — «—»", () => {
    assert.equal(formatDuration(48), "4 г.");
    assert.equal(formatDuration(46), "3 г. 10 мес.");
    assert.equal(formatDuration(10), "10 мес.");
    assert.equal(formatDuration(null), "—");
  });
});

describe("уровень и поиск", () => {
  it("уровень — без учёта регистра и окончания", () => {
    assert.equal(parseLevel("колледж"), "Колледж");
    assert.equal(parseLevel("Бакалавр"), "Бакалавриат");
    assert.equal(parseLevel("Магистратура"), null);
  });
  const list = [
    { id: "a", code: "6B06102", name: "Программная инженерия" },
    { id: "b", code: "", name: "Информационные системы" },
  ];
  it("по коду или названию, регистр и пробелы не важны", () => {
    assert.equal(findSpecialty(list, "6b06102")?.id, "a");
    assert.equal(findSpecialty(list, " информационные  системы ")?.id, "b");
    assert.equal(findSpecialty(list, "Нет такой"), undefined);
    assert.equal(findSpecialty(list, ""), undefined);
  });
});

describe("поля специальности", () => {
  const list = [
    {
      id: "a",
      code: "6B06102",
      name: "Программная инженерия",
      level: "Бакалавриат" as const,
    },
  ];
  const input = (patch: Partial<SpecialtyInput>): SpecialtyInput => ({
    code: "",
    name: "Новая",
    departmentId: null,
    level: "Бакалавриат",
    durationMonths: 48,
    ...patch,
  });
  it("код и название (на том же уровне) не повторяются, свои — можно", () => {
    assert.match(
      specialtyErrors(list, [], input({ code: "6b06102" })).code ?? "",
      /уже у «Программная инженерия»/,
    );
    assert.match(
      specialtyErrors(list, [], input({ name: "программная инженерия" }))
        .name ?? "",
      /уже есть/,
    );
    assert.deepEqual(
      specialtyErrors(
        list,
        [],
        input({ name: "Программная инженерия", level: "Колледж" }),
      ),
      {},
    );
    assert.deepEqual(
      specialtyErrors(
        list,
        [],
        input({ code: "6B06102", name: "Программная инженерия" }),
        "a",
      ),
      {},
    );
  });
  it("срок обязателен, кафедра — из справочника", () => {
    assert.ok(
      specialtyErrors(list, [], input({ durationMonths: null })).duration,
    );
    assert.ok(
      specialtyErrors(list, [{ id: "d1" }], input({ departmentId: "d2" }))
        .department,
    );
  });
});

describe("импорт специальностей", () => {
  const ctx = {
    specialties: [
      {
        id: "a",
        code: "6B06102",
        name: "Программная инженерия",
        level: "Бакалавриат" as const,
      },
    ],
    departments: [{ id: "d1", name: "Информационные системы" }],
  };
  let line = 1;
  const row = (values: Record<string, string>): RawRow => ({
    row: ++line,
    values,
  });
  const checked = validateSpecialties(ctx, [
    row({
      Код: "6B06101",
      Специальность: " Информационные  системы ",
      Уровень: "бакалавриат",
      "Срок обучения": "4 года",
      Кафедра: "информационные системы",
    }),
    row({
      Специальность: "Программное обеспечение",
      Уровень: "Колледж",
      "Срок обучения": "3 г. 10 мес.",
    }),
    row({
      Код: "6b06102",
      Специальность: "Дубль кода",
      Уровень: "Бакалавриат",
      "Срок обучения": "4",
    }),
    row({
      Код: "6B06101",
      Специальность: "Повтор в файле",
      Уровень: "Бакалавриат",
      "Срок обучения": "4",
    }),
    row({
      Специальность: "Без уровня",
      Уровень: "Магистратура",
      "Срок обучения": "сорок",
      Кафедра: "Нет такой",
    }),
  ]);
  it("строка — запись справочника (название, кафедра — как в справочнике)", () => {
    assert.deepEqual(checked[0].input, {
      code: "6B06101",
      name: "Информационные системы",
      departmentId: "d1",
      level: "Бакалавриат",
      durationMonths: 48,
    });
    assert.deepEqual(checked[1].input, {
      code: "",
      name: "Программное обеспечение",
      departmentId: null,
      level: "Колледж",
      durationMonths: 46,
    });
  });
  it("код занят в базе или в файле — ошибка", () => {
    assert.match(checked[2].errors.join(" "), /уже у «Программная инженерия»/);
    assert.match(checked[3].errors.join(" "), /повторяется \(строка 2\)/);
  });
  it("уровень, срок и кафедра проверяются", () => {
    const errors = checked[4].errors.join(" ");
    assert.match(errors, /Уровень «Магистратура»/);
    assert.match(errors, /Срок «сорок»/);
    assert.match(errors, /Кафедры «Нет такой» нет в справочнике/);
  });
});
