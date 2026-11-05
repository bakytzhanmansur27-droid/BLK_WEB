/**
 * «Пройденные тесты» студента (studentTestResults в components/student/data.ts):
 * только свои результаты, группы по дисциплинам, свежие сверху, тесты прежней
 * группы — без дисциплины и названия, ключи — только у завершённых. Один
 * тест для разбора — passedTest; фильтр по дисциплине — filterPassedTests,
 * пометка «ключи после завершения» — keysPending.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALL_SUBJECTS,
  filterPassedTests,
  KEYS_PENDING,
  keysPending,
  OTHER_GROUP_FILTER,
  OTHER_GROUP_TEST,
  OTHER_GROUP_TESTS,
  passedTest,
  passedTestGroupLabel,
  studentTestResults,
} from "../components/student/data";
import type { Database, Test, TestResult } from "../lib/data";
import { createSeed } from "../lib/data/seed";

const STUDENT = "ST-24002";

function fixture() {
  const db: Database = structuredClone(createSeed());
  const me = db.students.find((s) => s.id === STUDENT)!;
  const other = db.students.find((s) => s.group !== me.group)!;
  const classmate = db.students.find(
    (s) => s.group === me.group && s.id !== STUDENT,
  )!;
  const [a, b] = db.subjects;
  const teacher = db.teachers[0];
  const test = (
    id: string,
    subjectId: string,
    status: Test["status"],
    group = me.group,
  ): Test => ({
    id,
    title: `Тест ${id}`,
    subjectId,
    group,
    teacherId: teacher.id,
    timeLimit: 20,
    status,
    kind: "Обычный",
    startedAt: "2026-10-01T04:00:00.000Z",
  });
  const result = (
    testId: string,
    studentId: string,
    submittedAt: string,
    score = 80,
  ): TestResult => ({
    id: `r-${testId}-${studentId}`,
    testId,
    studentId,
    answers: {},
    correct: 4,
    total: 5,
    score,
    timedOut: false,
    submittedAt,
  });
  db.tests = [
    test("a1", a.id, "Завершен"),
    test("a2", a.id, "Активен"),
    test("b1", b.id, "Завершен"),
    test("old", a.id, "Завершен", other.group),
    test("none", b.id, "Завершен"),
  ];
  db.testResults = [
    result("a1", STUDENT, "2026-10-02T05:00:00.000Z", 60),
    result("a2", STUDENT, "2026-10-20T05:00:00.000Z", 90),
    result("b1", STUDENT, "2026-10-10T05:00:00.000Z"),
    result("old", STUDENT, "2026-09-15T05:00:00.000Z"),
    // Тест, которого нет в снимке (RLS отрезал по группе)
    result("gone", STUDENT, "2026-09-20T05:00:00.000Z"),
    // Чужие результаты
    result("none", classmate.id, "2026-10-21T05:00:00.000Z"),
    result("a1", classmate.id, "2026-10-03T05:00:00.000Z"),
  ];
  return { db, a, b, teacher };
}

describe("пройденные тесты студента", () => {
  it("только свои результаты", () => {
    const { db } = fixture();
    const ids = studentTestResults(db, STUDENT).flatMap((g) =>
      g.tests.map((t) => t.testId),
    );
    assert.deepEqual(ids.sort(), ["a1", "a2", "b1", "gone", "old"]);
    assert.ok(!ids.includes("none"), "результат одногруппника не виден");
  });

  it("группы по дисциплинам: свежие сверху, и внутри группы, и сами группы", () => {
    const { db, a, b } = fixture();
    const groups = studentTestResults(db, STUDENT);
    assert.deepEqual(
      groups.map((g) => g.subjectId),
      [a.id, b.id, null],
    );
    assert.equal(groups[0].subject, a.name);
    assert.deepEqual(
      groups[0].tests.map((t) => t.testId),
      ["a2", "a1"],
    );
    assert.equal(groups[0].tests[0].score, 90);
  });

  it("тест прежней группы и отсутствующий в снимке — одной группой в конце, без дисциплины", () => {
    const { db } = fixture();
    const last = studentTestResults(db, STUDENT).at(-1)!;
    assert.equal(last.subjectId, null);
    assert.equal(last.subject, "");
    assert.deepEqual(
      last.tests.map((t) => [t.testId, t.title, t.teacher, t.finished]),
      [
        ["gone", OTHER_GROUP_TEST(), "", null],
        ["old", OTHER_GROUP_TEST(), "", null],
      ],
    );
  });

  it("ключи — только у завершённых; дата и балл — из результата", () => {
    const { db, teacher } = fixture();
    const tests = studentTestResults(db, STUDENT).flatMap((g) => g.tests);
    const byId = Object.fromEntries(tests.map((t) => [t.testId, t]));
    assert.equal(byId.a1.finished, true);
    assert.equal(byId.a2.finished, false);
    assert.equal(byId.a1.date, "2 окт.");
    assert.equal(byId.a1.score, 60);
    assert.equal(byId.a1.correct, 4);
    assert.equal(byId.a1.total, 5);
    assert.equal(byId.a1.title, "Тест a1");
    assert.ok(byId.a1.teacher.startsWith(teacher.name.split(" ")[0]));
  });

  it("один тест для разбора: свой — с дисциплиной, чужой и несданный — null", () => {
    const { db, b } = fixture();
    const own = passedTest(db, STUDENT, "b1")!;
    assert.equal(own.subjectId, b.id);
    assert.equal(own.subject, b.name);
    assert.equal(own.finished, true);
    // Тест сдал только одногруппник — студенту его результата нет
    assert.equal(passedTest(db, STUDENT, "none"), null);
    assert.equal(passedTest(db, STUDENT, "missing"), null);
  });

  it("фильтр по дисциплине: одна дисциплина, прежняя группа, все", () => {
    const { db, a, b } = fixture();
    const groups = studentTestResults(db, STUDENT);

    const onlyB = filterPassedTests(groups, b.id);
    assert.equal(onlyB.filter, b.id);
    assert.deepEqual(
      onlyB.groups.flatMap((g) => g.tests.map((t) => t.testId)),
      ["b1"],
    );

    const old = filterPassedTests(groups, OTHER_GROUP_FILTER);
    assert.deepEqual(
      old.groups.map((g) => [g.subjectId, passedTestGroupLabel(g)]),
      [[null, OTHER_GROUP_TESTS()]],
    );

    const all = filterPassedTests(groups, ALL_SUBJECTS);
    assert.equal(all.filter, ALL_SUBJECTS);
    assert.deepEqual(
      all.groups.map((g) => g.subjectId),
      [a.id, b.id, null],
    );
  });

  it("фильтр, которого больше нет в списке, — как «Все дисциплины»", () => {
    const { db, a } = fixture();
    // У студента остались только тесты прежней группы — дисциплины a в списке нет
    db.testResults = db.testResults.filter(
      (r) => r.studentId !== STUDENT || r.testId === "old",
    );
    const res = filterPassedTests(studentTestResults(db, STUDENT), a.id);
    assert.equal(res.filter, ALL_SUBJECTS);
    assert.equal(res.groups.length, 1);
  });

  it("пометка «ключи после завершения» — у незавершённых и тестов прежней группы", () => {
    const { db } = fixture();
    const marks = Object.fromEntries(
      studentTestResults(db, STUDENT)
        .flatMap((g) => g.tests)
        .map((t) => [t.testId, keysPending(t)]),
    );
    assert.deepEqual(marks, {
      a1: false,
      a2: true,
      b1: false,
      old: true,
      gone: true,
    });
    assert.equal(KEYS_PENDING(), "ключи после завершения");
  });

  it("нет сданных тестов — пустой список", () => {
    const { db } = fixture();
    db.testResults = db.testResults.filter((r) => r.studentId !== STUDENT);
    assert.deepEqual(studentTestResults(db, STUDENT), []);
  });
});
