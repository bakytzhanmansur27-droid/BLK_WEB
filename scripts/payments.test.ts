/**
 * Оплата обучения (lib/data/payments.ts): расчёт оплаченного, остатка и
 * закрытых платежей графика (FIFO), проверки плана и чека, тип файла по
 * содержимому, импорт из Excel, должники.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  debtorRows,
  dueInText,
  isOwnReceiptPath,
  moneyText,
  monthlyDates,
  parseAcademicYear,
  parseMoney,
  parsePaymentDate,
  parseTuitionTable,
  planTuitionImport,
  receiptInputErrors,
  receiptPath,
  receiptTypeOf,
  splitEvenly,
  tuitionPlanErrors,
  tuitionSummary,
  type PaymentRecord,
  type PaymentStatus,
  type TuitionPlan,
} from "../lib/data/payments";

const plan = (
  total: number,
  schedule: [string, number][],
  discount = 0,
): TuitionPlan => ({
  id: "p1",
  studentId: "ST-1",
  academicYear: 2026,
  total,
  discount,
  comment: "",
  updatedAt: null,
  schedule: schedule.map(([dueDate, amount]) => ({ dueDate, amount })),
});

let n = 0;
const pay = (
  amount: number,
  status: PaymentStatus = "confirmed",
  confirmedAmount: number | null = status === "confirmed" ? amount : null,
): PaymentRecord => ({
  id: `pay-${++n}`,
  studentId: "ST-1",
  planId: "p1",
  amount,
  paidOn: "2026-09-01",
  fileName: "чек.pdf",
  sizeBytes: 1000,
  mimeType: "application/pdf",
  storagePath: "x",
  status,
  confirmedAmount,
  rejectReason: status === "rejected" ? "нет суммы" : null,
  reviewedAt: status === "pending" ? null : "2026-09-02T00:00:00Z",
  reviewedBy: null,
  annulReason: status === "annulled" ? "ошибка" : null,
  annulledAt: status === "annulled" ? "2026-09-03T00:00:00Z" : null,
  createdAt: "2026-09-01T00:00:00Z",
});

const FOUR = plan(600_000, [
  ["2026-09-10", 150_000],
  ["2026-11-10", 150_000],
  ["2027-01-10", 150_000],
  ["2027-03-10", 150_000],
]);

describe("tuitionSummary: оплачено, остаток, график (FIFO)", () => {
  it("ничего не оплачено: остаток — вся сумма, следующий — первый", () => {
    const s = tuitionSummary(FOUR, [], "2026-09-01");
    assert.equal(s.due, 600_000);
    assert.equal(s.paid, 0);
    assert.equal(s.remaining, 600_000);
    assert.equal(s.progress, 0);
    assert.equal(s.next?.dueDate, "2026-09-10");
    assert.deepEqual(
      s.lines.map((l) => l.status),
      ["pending", "pending", "pending", "pending"],
    );
    assert.equal(s.overdue.length, 0);
  });

  it("недоплата: платёж закрыт частично, срок прошёл — просрочен на остаток", () => {
    const s = tuitionSummary(FOUR, [pay(100_000)], "2026-09-15");
    assert.equal(s.paid, 100_000);
    assert.equal(s.remaining, 500_000);
    assert.equal(s.lines[0].covered, 100_000);
    assert.equal(s.lines[0].left, 50_000);
    assert.equal(s.lines[0].status, "overdue");
    assert.equal(s.overdueAmount, 50_000);
    assert.equal(s.next?.dueDate, "2026-09-10");
  });

  it("несколько чеков закрывают платежи по порядку дат", () => {
    const s = tuitionSummary(
      FOUR,
      [pay(100_000), pay(120_000), pay(80_000)],
      "2026-12-01",
    );
    assert.equal(s.paid, 300_000);
    assert.deepEqual(
      s.lines.map((l) => [l.status, l.covered]),
      [
        ["paid", 150_000],
        ["paid", 150_000],
        ["pending", 0],
        ["pending", 0],
      ],
    );
    assert.equal(s.next?.dueDate, "2027-01-10");
    assert.equal(s.overdue.length, 0);
  });

  it("переплата: остаток 0, переплата видна, всё закрыто", () => {
    const s = tuitionSummary(FOUR, [pay(500_000), pay(150_000)], "2027-04-01");
    assert.equal(s.remaining, 0);
    assert.equal(s.overpaid, 50_000);
    assert.equal(s.progress, 1);
    assert.equal(s.next, null);
    assert.ok(s.lines.every((l) => l.status === "paid"));
  });

  it("скидка уменьшает сумму к оплате", () => {
    const p = plan(
      600_000,
      [
        ["2026-09-10", 270_000],
        ["2027-02-10", 270_000],
      ],
      60_000,
    );
    const s = tuitionSummary(p, [pay(270_000)], "2026-10-01");
    assert.equal(s.due, 540_000);
    assert.equal(s.remaining, 270_000);
    assert.equal(s.progress, 0.5);
    assert.equal(s.lines[0].status, "paid");
  });

  it("считаются только подтверждённые; исправленная админом сумма — главнее заявленной", () => {
    const s = tuitionSummary(
      FOUR,
      [
        pay(150_000, "confirmed", 140_000),
        pay(150_000, "pending"),
        pay(150_000, "rejected"),
        pay(150_000, "annulled", 150_000),
      ],
      "2026-09-01",
    );
    assert.equal(s.paid, 140_000);
    assert.equal(s.pending, 150_000);
    assert.equal(s.lines[0].left, 10_000);
  });

  it("копейки без хвостов: 0,10 + 0,20 = 0,30", () => {
    const p = plan(0.3, [["2026-09-10", 0.3]]);
    const s = tuitionSummary(p, [pay(0.1), pay(0.2)], "2026-09-01");
    assert.equal(s.remaining, 0);
    assert.equal(s.lines[0].status, "paid");
  });

  it("просрочка — дата раньше сегодня; в день платежа ещё не просрочен", () => {
    assert.equal(
      tuitionSummary(FOUR, [], "2026-09-10").lines[0].status,
      "pending",
    );
    assert.equal(
      tuitionSummary(FOUR, [], "2026-09-11").lines[0].status,
      "overdue",
    );
  });

  it("скоро платёж — за 3 дня и меньше", () => {
    assert.equal(tuitionSummary(FOUR, [], "2026-09-06").dueSoon, false);
    assert.equal(tuitionSummary(FOUR, [], "2026-09-07").dueSoon, true);
    assert.equal(tuitionSummary(FOUR, [], "2026-09-11").dueSoon, false);
  });

  it("dueInText", () => {
    assert.equal(dueInText("2026-09-10", "2026-09-10"), "сегодня");
    assert.equal(dueInText("2026-09-11", "2026-09-10"), "завтра");
    assert.equal(dueInText("2026-09-13", "2026-09-10"), "через 3 дня");
    assert.equal(dueInText("2026-09-05", "2026-09-10"), "5 дней назад");
    assert.equal(dueInText("2026-09-30", "2026-09-09"), "через 21 день");
  });
});

describe("план: сумма, скидка, график (= tuition_schedule_error)", () => {
  it("верный план", () => {
    assert.equal(
      tuitionPlanErrors({
        total: 600_000,
        discount: 0,
        schedule: FOUR.schedule,
      }),
      null,
    );
    assert.equal(
      tuitionPlanErrors({ total: 600_000, discount: 0, schedule: [] }),
      null,
    );
  });
  it("сумма графика ≠ сумма со скидкой — текст как в базе", () => {
    assert.equal(
      tuitionPlanErrors({
        total: 300_000,
        discount: 10_000,
        schedule: [{ dueDate: "2026-09-01", amount: 150_000 }],
      }),
      "Сумма платежей графика (150 000 ₸) должна быть равна сумме к оплате со скидкой (290 000 ₸)",
    );
  });
  it("скидка больше суммы, ноль, копейки, дубль даты, 25 платежей", () => {
    assert.match(
      tuitionPlanErrors({ total: 100, discount: 200, schedule: [] })!,
      /Скидка/,
    );
    assert.match(
      tuitionPlanErrors({ total: 0, discount: 0, schedule: [] })!,
      /больше 0/,
    );
    assert.match(
      tuitionPlanErrors({ total: 100.123, discount: 0, schedule: [] })!,
      /двух знаков/,
    );
    assert.match(
      tuitionPlanErrors({
        total: 200,
        discount: 0,
        schedule: [
          { dueDate: "2026-09-01", amount: 100 },
          { dueDate: "2026-09-01", amount: 100 },
        ],
      })!,
      /уже есть платёж/,
    );
    assert.match(
      tuitionPlanErrors({
        total: 25,
        discount: 0,
        schedule: monthlyDates("2026-01-01", 25).map((d) => ({
          dueDate: d,
          amount: 1,
        })),
      })!,
      /Не больше 24/,
    );
  });
  it("splitEvenly: поровну, остаток — в последний; сумма сходится", () => {
    assert.deepEqual(
      splitEvenly(600_000, 4),
      [150_000, 150_000, 150_000, 150_000],
    );
    assert.deepEqual(splitEvenly(100_000, 3), [33_333, 33_333, 33_334]);
    assert.deepEqual(splitEvenly(100.5, 2), [50.25, 50.25]);
    const parts = splitEvenly(1_000_000.01, 7);
    assert.equal(
      Math.round(parts.reduce((a, b) => a + b, 0) * 100),
      100_000_001,
    );
  });
  it("monthlyDates: 31-е → последний день месяца", () => {
    assert.deepEqual(monthlyDates("2026-01-31", 3), [
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
    ]);
    assert.deepEqual(monthlyDates("2026-09-10", 3, 2), [
      "2026-09-10",
      "2026-11-10",
      "2027-01-10",
    ]);
  });
});

describe("деньги и даты", () => {
  it("moneyText — как money_text() в базе", () => {
    assert.equal(moneyText(150_000), "150 000 ₸");
    assert.equal(moneyText(1_234_567.5), "1 234 567,50 ₸");
    assert.equal(moneyText(99.05), "99,05 ₸");
  });
  it("parseMoney", () => {
    assert.equal(parseMoney("150 000"), 150_000);
    assert.equal(parseMoney("150000,50"), 150_000.5);
    assert.equal(parseMoney("150 000 ₸"), 150_000);
    assert.equal(parseMoney("150 000 тг"), 150_000);
    assert.equal(parseMoney(""), null);
    assert.ok(Number.isNaN(parseMoney("сто")));
    assert.ok(Number.isNaN(parseMoney("1,234")));
  });
  it("parsePaymentDate: ДД.ММ.ГГГГ, ISO, число Excel; не дата — пусто", () => {
    assert.equal(parsePaymentDate("01.09.2026"), "2026-09-01");
    assert.equal(parsePaymentDate("1.9.2026"), "2026-09-01");
    assert.equal(parsePaymentDate("2026-09-01"), "2026-09-01");
    assert.equal(parsePaymentDate("46266"), "2026-09-01");
    assert.equal(parsePaymentDate("31.02.2026"), "");
    assert.equal(parsePaymentDate(""), null);
  });
  it("parseAcademicYear", () => {
    assert.equal(parseAcademicYear("2026"), 2026);
    assert.equal(parseAcademicYear("2026–2027"), 2026);
    assert.equal(parseAcademicYear("2026/27"), 2026);
    assert.equal(parseAcademicYear("26"), null);
  });
});

describe("чек", () => {
  const bytes = (...b: number[]) =>
    new Uint8Array([...b, 0, 0, 0, 0, 0, 0, 0, 0]);
  it("тип — по содержимому: PDF, JPEG, PNG; остальное — нет", () => {
    assert.equal(
      receiptTypeOf(new TextEncoder().encode("%PDF-1.7\n")),
      "application/pdf",
    );
    assert.equal(receiptTypeOf(bytes(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg");
    assert.equal(
      receiptTypeOf(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
      "image/png",
    );
    // HTML, переименованный в .pdf, и SVG — нет
    assert.equal(
      receiptTypeOf(new TextEncoder().encode("<html><script>")),
      null,
    );
    assert.equal(receiptTypeOf(new TextEncoder().encode("<svg xmlns=")), null);
    assert.equal(receiptTypeOf(bytes(0x47, 0x49, 0x46, 0x38)), null); // GIF
    assert.equal(receiptTypeOf(new Uint8Array()), null);
  });
  it("путь — папка учреждения и uid студента, имя — uuid", () => {
    const inst = "11111111-1111-4111-8111-111111111111";
    const uid = "22222222-2222-4222-8222-222222222222";
    const id = "33333333-3333-4333-8333-333333333333";
    const path = receiptPath(inst, uid, id, "image/png");
    assert.equal(path, `${inst}/${uid}/${id}.png`);
    assert.ok(isOwnReceiptPath(path, inst, uid));
    assert.ok(!isOwnReceiptPath(path, inst, id), "чужая папка");
    assert.ok(!isOwnReceiptPath(`${inst}/${uid}/../x/${id}.png`, inst, uid));
    assert.ok(!isOwnReceiptPath(`${inst}/${uid}/${id}.html`, inst, uid));
  });
  it("сумма и дата: будущее — нет", () => {
    assert.deepEqual(
      receiptInputErrors(
        { amount: 150_000, paidOn: "2026-10-01" },
        "2026-10-31",
      ),
      {},
    );
    assert.match(
      receiptInputErrors(
        { amount: 150_000, paidOn: "2026-11-01" },
        "2026-10-31",
      ).paidOn!,
      /в будущем/,
    );
    assert.match(
      receiptInputErrors({ amount: 0, paidOn: "" }, "2026-10-31").amount!,
      /больше 0/,
    );
  });
});

describe("импорт плана из Excel", () => {
  const ctx = {
    students: [
      { id: "ST-1", name: "Первый", funding: "Платное", archived: false },
      { id: "ST-2", name: "Грантник", funding: "Грант", archived: false },
      { id: "СТ-3", name: "Кириллица", funding: "Платное", archived: false },
    ],
    plans: [{ studentId: "ST-1", academicYear: 2026 }],
  };
  const table = [
    [
      "Студент (ID)",
      "Учебный год",
      "Сумма",
      "Скидка",
      "Дата 1",
      "Сумма 1",
      "Дата 2",
      "Сумма 2",
    ],
    [
      "st-1",
      "2026–2027",
      "600 000",
      "",
      "10.09.2026",
      "300000",
      "10.02.2027",
      "300 000",
    ],
    ["ST-2", "2026", "600000", "", "", "", "", ""],
    ["СТ-3", "2026", "500000", "50000", "10.09.2026", "450000", "", ""],
    ["ST-9", "2026", "500000", "", "", "", "", ""],
    ["СТ-3", "2026", "500000", "", "", "", "", ""],
    ["ST-1", "2027", "600000", "", "31.02.2027", "600000", "", ""],
    ["", "", "", "", "", "", "", ""],
  ];
  const parsed = parseTuitionTable(table);
  assert.ok(parsed.ok);
  const rows = planTuitionImport(ctx, parsed.ok ? parsed.rows : []);

  it("пустые строки пропускаются, номера строк — как в файле", () => {
    assert.deepEqual(
      rows.map((r) => r.row),
      [2, 3, 4, 5, 6, 7],
    );
  });
  it("существующий план — обновление, новый — добавление; ID без учёта регистра", () => {
    assert.equal(rows[0].action, "update");
    assert.equal(rows[0].studentId, "ST-1");
    assert.deepEqual(rows[0].schedule, [
      { dueDate: "2026-09-10", amount: 300_000 },
      { dueDate: "2027-02-10", amount: 300_000 },
    ]);
    assert.equal(rows[2].action, "insert");
    assert.equal(rows[2].discount, 50_000);
  });
  it("строки с ошибками не валят файл: грант, нет студента, повтор, плохая дата", () => {
    assert.match(rows[1].errors.join(), /не на платной основе/);
    assert.match(rows[3].errors.join(), /нет в системе/);
    assert.match(rows[4].errors.join(), /Повтор/);
    assert.match(rows[5].errors.join(), /ДД\.ММ\.ГГГГ/);
    assert.equal(rows.filter((r) => !r.errors.length).length, 2);
  });
  it("нет обязательной колонки — понятная ошибка", () => {
    const r = parseTuitionTable([
      ["ID", "Сумма"],
      ["ST-1", "1"],
    ]);
    assert.ok(!r.ok && /Учебный год/.test(r.error));
  });
});

describe("должники", () => {
  it("только с остатком, сначала с давней просрочкой", () => {
    const a = { ...FOUR, id: "a", studentId: "A" };
    const b = { ...FOUR, id: "b", studentId: "B" };
    const c = { ...FOUR, id: "c", studentId: "C" };
    const paidAll = { ...pay(600_000), planId: "c" };
    const paidFirst = { ...pay(150_000), planId: "b" };
    const rows = debtorRows(
      [a, b, c, { ...FOUR, id: "old", studentId: "A", academicYear: 2025 }],
      [paidAll, paidFirst],
      [
        { id: "A", name: "Алия", group: "G1" },
        { id: "B", name: "Бек", group: "G1" },
        { id: "C", name: "Сая", group: "G2" },
      ],
      2026,
      "2026-12-01",
    );
    assert.deepEqual(
      rows.map((r) => [r.studentId, r.summary.remaining, r.overdueDays]),
      [
        ["A", 600_000, 82],
        ["B", 450_000, 21],
      ],
    );
  });
});
