/**
 * Кураторская группа (lib/curator/data.ts, миграция
 * 20261201120000_curator_group): кто куратор, слияние данных группы со
 * снимком, успеваемость и зона риска, оплата группы, проверки контактов
 * (= check базы), строки журнала. Права в базе — раздел curator в
 * scripts/rls-test.sql (npm run db:verify-seed).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createSeed, SEED_TERM } from "../lib/data/seed";
import { activityText } from "../lib/data/supabase-map";
import type { PaymentRecord, TuitionPlan } from "../lib/data";
import {
  CONTACT_PHONE_RE,
  contactErrors,
  curatedGroups,
  curatorRoster,
  groupPayments,
  groupSummary,
  studentProgress,
  withGroupData,
} from "../lib/curator/data";

const MIGRATION = readFileSync("supabase/migrations/20261201120000_curator_group.sql", "utf8");

describe("кто куратор", () => {
  it("T-001 — куратор CS-2401 в демо, у другого — своя группа, у неизвестного — ничего", () => {
    const db = createSeed();
    assert.deepEqual(curatedGroups(db, "T-001").map((g) => g.id), ["CS-2401"]);
    assert.deepEqual(curatedGroups(db, "T-003").map((g) => g.id), ["CS-2402"]);
    assert.deepEqual(curatedGroups(db, "T-NOPE"), []);
    assert.deepEqual(curatedGroups(db, null), []);
  });

  it("несколько групп — все, в естественном порядке кодов", () => {
    const db = createSeed();
    db.groups = db.groups.map((g) => (g.id === "SE-2402" ? { ...g, curatorId: "T-001" } : g));
    assert.deepEqual(curatedGroups(db, "T-001").map((g) => g.id), ["CS-2401", "SE-2402"]);
  });

  it("состав группы: без архивных, обучающиеся первыми", () => {
    const db = createSeed();
    const roster = curatorRoster(db, "CS-2401");
    assert.ok(roster.length > 0);
    assert.ok(roster.every((s) => s.group === "CS-2401" && !s.archivedAt));
    const firstNotActive = roster.findIndex((s) => s.status !== "Активен");
    if (firstNotActive >= 0)
      assert.ok(roster.slice(firstNotActive).every((s) => s.status !== "Активен"));
  });
});

describe("данные группы поверх снимка", () => {
  it("строки без повторов: та же оценка / пара / отметка не задваивается", () => {
    const db = createSeed();
    const lessons = db.lessons.filter((l) => l.group === "CS-2401");
    const merged = withGroupData(
      { ...db, lessons: lessons.slice(0, 1), grades: [], attendance: [] },
      { lessons, grades: db.grades, attendance: db.attendance },
    );
    assert.equal(merged.lessons.length, lessons.length);
    assert.equal(merged.grades.length, db.grades.length);
    assert.equal(merged.attendance.length, db.attendance.length);
    assert.equal(withGroupData(db, null), db);
  });
});

describe("успеваемость и зона риска", () => {
  it("низкий итог — риск «балл», плохая посещаемость — риск «пропуски»", () => {
    const db = createSeed();
    const student = curatorRoster(db, "CS-2401").find((s) => s.status === "Активен")!;
    const ok = studentProgress(db, student, SEED_TERM);
    assert.ok(ok.results.length > 0);

    // Все итоги — ниже порога
    const low = createSeed();
    low.grades = low.grades.map((g) =>
      g.studentId === student.id ? { ...g, rk1: 10, rk2: 10, exam: 10 } : g,
    );
    assert.ok(studentProgress(low, student, SEED_TERM).risk.includes("grade"));

    // Все отметки — отсутствие
    const absent = createSeed();
    absent.attendance = absent.attendance.map((r) =>
      r.studentId === student.id ? { ...r, present: false, status: "absent" as const } : r,
    );
    const p = studentProgress(absent, student, SEED_TERM);
    if (p.attendance.total >= 3) {
      assert.equal(p.attendance.percent, 0);
      assert.ok(p.risk.includes("attendance"));
      assert.equal(p.attendance.absent, p.attendance.total);
    }
  });

  it("сводка группы считает только обучающихся", () => {
    const db = createSeed();
    const rows = curatorRoster(db, "CS-2401").map((s) => studentProgress(db, s, SEED_TERM));
    const summary = groupSummary(rows);
    assert.equal(summary.students, rows.filter((r) => r.student.status === "Активен").length);
    assert.ok(summary.risk <= summary.students);
  });
});

describe("оплата группы", () => {
  it("только платная основа или есть план; просроченные — первыми", () => {
    const db = createSeed();
    const roster = curatorRoster(db, "CS-2401");
    const paid = roster.filter((s) => s.funding === "Платное");
    assert.ok(paid.length >= 2, "в демо-группе есть студенты на платной основе");
    const plan = (id: string, studentId: string, date: string): TuitionPlan => ({
      id,
      studentId,
      academicYear: 2026,
      total: 100000,
      discount: 0,
      comment: "",
      schedule: [{ dueDate: date, amount: 100000 }],
    } as TuitionPlan);
    const plans = [plan("p1", paid[0].id, "2026-12-31"), plan("p2", paid[1].id, "2026-09-01")];
    const payments: PaymentRecord[] = [];
    const rows = groupPayments(roster, plans, payments, 2026, "2026-11-29");
    assert.equal(rows[0].student.id, paid[1].id, "с просрочкой — первым");
    assert.equal(rows[0].summary?.overdueAmount, 100000);
    assert.ok(rows.every((r) => r.student.funding === "Платное" || plans.some((p) => p.studentId === r.student.id)));
  });
});

describe("контакты", () => {
  it("телефон и email — как check student_contacts_* в базе", () => {
    assert.deepEqual(contactErrors("+7 700 000 00 00", "parent@example.com"), {});
    assert.deepEqual(contactErrors("", ""), {});
    assert.deepEqual(contactErrors("звоните мне", ""), { phone: true });
    assert.deepEqual(contactErrors("", "не-почта"), { email: true });
    assert.ok(MIGRATION.includes(String.raw`'^\+?[0-9][0-9 ()-]{4,22}$'`));
    assert.equal(CONTACT_PHONE_RE.source, String.raw`^\+?[0-9][0-9 ()-]{4,22}$`);
  });
});

describe("журнал действий куратора", () => {
  const row = (table_name: string, action: string, new_data: Record<string, unknown>, old_data?: Record<string, unknown>) =>
    ({ id: 1, actor_id: null, action, table_name, record_id: null, old_data: old_data ?? null, new_data, created_at: "" }) as never;

  it("подтверждение справки, контакты, объявление, выгрузка", () => {
    assert.match(
      activityText(row("certificates", "UPDATE",
        { number: "2026/000001", student_name: "Тест", status: "valid", curator_confirmed_at: "2026-11-29" },
        { number: "2026/000001", student_name: "Тест", status: "valid", curator_confirmed_at: null }), [])!,
      /подтверждена куратором/,
    );
    assert.match(activityText(row("student_contacts", "INSERT", { student_id: "ST-1", phone: "+7 700" }), [])!, /Контакты студента ST-1 добавлены/);
    assert.doesNotMatch(activityText(row("student_contacts", "UPDATE", { student_id: "ST-1", phone: "+7 700 111" }), [])!, /700/);
    assert.match(activityText(row("notifications", "INSERT", { audience: "group", group_id: "CS-2401", title: "Собрание" }), [])!, /CS-2401.*Собрание/);
    assert.match(activityText(row("curator_group", "EXPORT", { group: "CS-2401", count: 3 }), [])!, /CS-2401/);
  });
});

describe("миграция: права строго по списку", () => {
  it("помощники — SECURITY DEFINER, политики куратора — только select (кроме контактов и объявлений)", () => {
    for (const fn of ["my_curated_groups", "is_group_curator", "my_curated_students", "curates_student"])
      assert.match(MIGRATION, new RegExp(`create function public\\.${fn}\\([^)]*\\)[\\s\\S]*?security definer`));
    const policies = [...MIGRATION.matchAll(/create policy "curator: [^"]+" on public\.(\w+)\s+for (\w+)/g)].map(
      (m) => `${m[1]}:${m[2]}`,
    );
    assert.deepEqual(policies.filter((p) => !p.endsWith(":select")).sort(), ["notifications:insert", "student_contacts:all"]);
    for (const t of ["grades", "attendance", "payments", "tuition_plans", "students", "groups"])
      assert.ok(!policies.includes(`${t}:update`) && !policies.includes(`${t}:all`), t);
  });
});
