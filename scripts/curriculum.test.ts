/**
 * «Скопировать план из группы» (curriculumCopyPlan): дисциплины, часы и
 * кредиты — без ведущего преподавателя; уже запланированное пропускается.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { curriculumCopyPlan } from "../lib/data";
import { createSeed } from "../lib/data/seed";

describe("копирование учебного плана", () => {
  const db = createSeed();
  const source = "CS-2401";
  const plan = db.curriculum.filter((c) => c.group === source);

  it("в группу без плана — все строки, без ведущего", () => {
    const empty = {
      curriculum: db.curriculum.filter((c) => c.group !== "SE-2303"),
    };
    const copy = curriculumCopyPlan(empty, source, ["SE-2303"]);
    assert.equal(copy.insert.length, plan.length);
    assert.equal(copy.existing, 0);
    assert.ok(
      copy.insert.every((c) => c.group === "SE-2303" && c.teacherId === null),
    );
    assert.deepEqual(
      copy.insert
        .map((c) => [c.subjectId, c.semester, c.hours, c.credits])
        .sort(),
      plan.map((c) => [c.subjectId, c.semester, c.hours, c.credits]).sort(),
    );
    // Форма контроля копируется вместе со строкой
    assert.deepEqual(
      copy.insert.map((c) => c.control).sort(),
      plan.map((c) => c.control).sort(),
    );
  });

  it("уже есть в плане (дисциплина × семестр) — пропуск; в себя — ничего", () => {
    const copy = curriculumCopyPlan(db, source, [source, "CS-2402"]);
    const shared = plan.filter((c) =>
      db.curriculum.some(
        (x) =>
          x.group === "CS-2402" &&
          x.subjectId === c.subjectId &&
          x.semester === c.semester,
      ),
    ).length;
    assert.equal(copy.existing, shared);
    assert.equal(copy.insert.length, plan.length - shared);
    assert.ok(copy.insert.every((c) => c.group === "CS-2402"));
  });

  it("только выбранный семестр", () => {
    // У IT-2205 (3 курс) план — в 5-м семестре: весенние дисциплины CS-2401 копируются все
    const spring = plan.filter((c) => c.semester === 2);
    assert.ok(spring.length > 0);
    const copy = curriculumCopyPlan(db, source, ["IT-2205"], 2);
    assert.equal(copy.insert.length, spring.length);
    assert.ok(copy.insert.every((c) => c.semester === 2));
    assert.equal(
      curriculumCopyPlan(db, source, ["IT-2205"], 7).insert.length,
      0,
    );
  });
});
