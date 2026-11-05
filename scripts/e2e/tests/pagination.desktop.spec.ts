import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readSpreadsheet } from "../../../lib/xlsx";
import { E2E_INSTITUTION } from "../config";
import { E2E } from "../seed";
import { accounts, adminDb, login } from "../helpers";

/**
 * Списки админа больше потолка PostgREST (1000 строк) на настоящем Supabase:
 * страницы до конца без дублей, count, поиск по связанной таблице (.or +
 * students!inner), спецсимволы в поиске, фильтры, итоги в базе, Excel пакетами.
 * Данные — своя группа и свой учебный год в учреждении E2E, после — удаляются.
 */

const INST = E2E_INSTITUTION;
const GROUP = "E2E-PAGES";
const YEAR = 2090;
const WITH_PLAN = 1100;
const NO_PLAN = 3;
const CERTIFICATES = 1050;
const SPECIAL_NAME = 'Кавычкин "Тест", 100%_(особый)';
const SPECIAL_ID = "PG-SPECIAL";
const NAME = "Постраничный Студент";

type Listed<T> = { rows: T[]; total: number; page: number; pageSize: number };
type PlanRow = { student: { id: string; name: string } };
type ReceiptRow = {
  payment: { id: string; createdAt: string };
  studentName: string;
  group: string;
  summary: { remaining: number } | null;
};
type CertificateRow = { id: string; number: string; studentId: string };

const db = adminDb();
let templateCreated = false;

const inBatches = async (table: string, rows: object[]) => {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from(table).insert(rows.slice(i, i + 500));
    expect(error, table).toBeNull();
  }
};

async function cleanUp() {
  await db
    .from("certificates")
    .delete()
    .eq("institution_id", INST)
    .eq("group_id", GROUP);
  await db
    .from("payments")
    .delete()
    .eq("institution_id", INST)
    .eq("student_id", E2E.students.me);
  await db
    .from("tuition_plans")
    .delete()
    .eq("institution_id", INST)
    .eq("academic_year", YEAR);
  await db
    .from("students")
    .delete()
    .eq("institution_id", INST)
    .eq("group_id", GROUP);
  await db.from("groups").delete().eq("institution_id", INST).eq("id", GROUP);
  if (templateCreated)
    await db.from("certificate_templates").delete().eq("institution_id", INST);
}

test.beforeAll(async () => {
  test.setTimeout(300_000);
  await cleanUp();
  const { error: groupError } = await db
    .from("groups")
    .insert({ institution_id: INST, id: GROUP, course: 1 });
  expect(groupError).toBeNull();

  const ids = Array.from(
    { length: WITH_PLAN - 1 + NO_PLAN },
    (_, i) => `PG-${String(i + 1).padStart(4, "0")}`,
  );
  await inBatches("students", [
    ...ids.map((id) => ({
      institution_id: INST,
      id,
      full_name: NAME,
      email: `${id.toLowerCase()}@example.com`,
      group_id: GROUP,
    })),
    {
      institution_id: INST,
      id: SPECIAL_ID,
      full_name: SPECIAL_NAME,
      email: "pg-special@example.com",
      group_id: GROUP,
    },
  ]);
  const all = [...ids, SPECIAL_ID];
  await inBatches(
    "student_funding",
    all.map((student_id) => ({
      institution_id: INST,
      student_id,
      funding: "paid",
    })),
  );
  // Последние NO_PLAN студентов из ids — без плана
  const planned = [...ids.slice(0, WITH_PLAN - 1), SPECIAL_ID];
  await inBatches(
    "tuition_plans",
    planned.map((student_id) => ({
      institution_id: INST,
      student_id,
      academic_year: YEAR,
      total: 100000,
    })),
  );

  // Два чека на проверке у студента с аккаунтом: файл — в его папке
  const uid = accounts().uids.student;
  const { error: fundingError } = await db.from("student_funding").upsert(
    {
      institution_id: INST,
      student_id: E2E.students.me,
      funding: "paid",
    },
    { onConflict: "institution_id,student_id" },
  );
  expect(fundingError).toBeNull();
  const { data: plan, error: planError } = await db
    .from("tuition_plans")
    .insert({
      institution_id: INST,
      student_id: E2E.students.me,
      academic_year: YEAR,
      total: 300000,
    })
    .select("id")
    .single();
  expect(planError).toBeNull();
  const pdf = Buffer.from("%PDF-1.4\n%%EOF\n", "latin1");
  for (const n of [1, 2]) {
    const path = `${INST}/${uid}/${randomUUID()}.pdf`;
    const { error: uploadError } = await db.storage
      .from("payment-receipts")
      .upload(path, pdf, { contentType: "application/pdf" });
    expect(uploadError).toBeNull();
    const { error } = await db.from("payments").insert({
      institution_id: INST,
      student_id: E2E.students.me,
      plan_id: plan!.id,
      amount: 1000 * n,
      paid_on: "2026-10-01",
      storage_path: path,
      file_name: `чек-${n}.pdf`,
      size_bytes: pdf.length,
      mime_type: "application/pdf",
    });
    expect(error).toBeNull();
  }

  // Справки: шаблон (если его нет) и по одной на студента
  const { data: template } = await db
    .from("certificate_templates")
    .select("institution_id")
    .eq("institution_id", INST)
    .maybeSingle();
  if (!template) {
    const { error } = await db
      .from("certificate_templates")
      .insert({ institution_id: INST, body: "Справка: {ФИО}" });
    expect(error).toBeNull();
    templateCreated = true;
  }
  await inBatches(
    "certificates",
    all.slice(0, CERTIFICATES).map((student_id) => ({
      institution_id: INST,
      student_id,
    })),
  );
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await cleanUp();
});

async function api<T>(page: Page, path: string) {
  // Глубокая страница на 1000+ строк: лимит базы 8 с плюс запас
  const res = await page.request.get(path, { timeout: 45_000 });
  expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
  return (await res.json()) as Listed<T>;
}

/** Все страницы списка: не больше pageSize на странице, count один. */
async function walk<T>(page: Page, path: string, pageSize = 200) {
  const out: T[] = [];
  const first = await api<T>(page, `${path}&page=1&pageSize=${pageSize}`);
  const pages = Math.ceil(first.total / pageSize);
  for (let n = 1; n <= pages; n++) {
    const r = await api<T>(page, `${path}&page=${n}&pageSize=${pageSize}`);
    expect(r.total).toBe(first.total);
    expect(r.page).toBe(n);
    expect(r.rows.length).toBeLessThanOrEqual(pageSize);
    out.push(...r.rows);
  }
  return { rows: out, total: first.total };
}

/** Excel кнопки: строки листа, включая заголовок. */
async function excelRows(page: Page, button: () => Promise<void>) {
  const wait = page.waitForEvent("download");
  await button();
  const file = await (await wait).path();
  const bytes = readFileSync(file);
  return readSpreadsheet({
    name: "export.xlsx",
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  });
}

const encoded = encodeURIComponent;

test("списки больше 1000 строк: страницы, поиск, фильтры, итоги и Excel на настоящем PostgREST", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await login(page, "admin");

  const plans = `/api/admin/payments/plans?year=${YEAR}&group=${GROUP}`;
  const receipts = "/api/admin/payments/receipts?";
  const certificates = `/api/admin/certificates?group=${GROUP}`;

  await test.step("планы: страницы до конца, порядок стабилен, фильтры в базе", async () => {
    const total = WITH_PLAN + NO_PLAN;
    const { rows } = await walk<PlanRow>(page, plans);
    expect(rows.length).toBe(total);
    expect(new Set(rows.map((r) => r.student.id)).size).toBe(total);

    const first = await api<PlanRow>(page, plans);
    expect(first.pageSize).toBe(50);
    expect(first.rows.length).toBe(50);
    const again = await api<PlanRow>(page, plans);
    expect(again.rows.map((r) => r.student.id)).toEqual(
      first.rows.map((r) => r.student.id),
    );

    const beyond = await api<PlanRow>(page, `${plans}&page=999`);
    expect(beyond.page).toBe(Math.ceil(total / 50));
    expect(beyond.rows.length).toBeGreaterThan(0);

    const tooBig = await page.request.get(`${plans}&pageSize=201`);
    expect(tooBig.status()).toBe(400);

    const count = async (query: string) =>
      (await api<PlanRow>(page, `${plans}&${query}`)).total;
    expect(await count("show=noplan")).toBe(NO_PLAN);
    expect(await count("show=debt")).toBe(WITH_PLAN);
    expect(await count("q=pg-0007")).toBe(1);
    expect(await count(`q=${encoded(SPECIAL_NAME)}`)).toBe(1);
    expect(await count(`q=${encoded("%")}`)).toBe(1);
    expect(await count(`q=${encoded("нет такого")}`)).toBe(0);
  });

  await test.step("чеки: students!inner, .or по связанной таблице, группа", async () => {
    const all = await api<ReceiptRow>(page, receipts);
    expect(all.total).toBe(2);
    expect(all.rows[0].studentName).toBe(E2E.names.me);
    expect(all.rows[0].group).toBe(E2E.group);
    expect(all.rows[0].summary?.remaining).toBe(300000);
    expect(all.rows[0].payment.createdAt <= all.rows[1].payment.createdAt).toBe(
      true,
    );

    const count = async (query: string) =>
      (await api<ReceiptRow>(page, `${receipts}${query}`)).total;
    expect(await count(`q=${encoded(E2E.names.me.slice(0, 6))}`)).toBe(2);
    expect(await count(`q=${E2E.students.me.toLowerCase()}`)).toBe(2);
    expect(await count(`q=${encoded("нет такого")}`)).toBe(0);
    expect(await count(`q=${encoded('a"b,c)%_*\\(')}`)).toBe(0);
    expect(await count(`group=${E2E.group}`)).toBe(2);
    expect(await count(`group=${GROUP}`)).toBe(0);
    expect(
      await count(`group=${E2E.group}&q=${E2E.students.me.toLowerCase()}`),
    ).toBe(2);
    expect(
      await count(`group=${GROUP}&q=${E2E.students.me.toLowerCase()}`),
    ).toBe(0);

    const second = await api<ReceiptRow>(page, `${receipts}page=2&pageSize=1`);
    expect(second.rows.length).toBe(1);
    expect(second.rows[0].payment.id).toBe(all.rows[1].payment.id);
    const beyond = await api<ReceiptRow>(page, `${receipts}page=9&pageSize=1`);
    expect(beyond.page).toBe(2);
  });

  await test.step("справки: страницы до конца, фильтры, поиск", async () => {
    const { rows, total } = await walk<CertificateRow>(page, certificates);
    expect(total).toBe(CERTIFICATES);
    expect(new Set(rows.map((r) => r.id)).size).toBe(CERTIFICATES);

    const count = async (query: string) =>
      (await api<CertificateRow>(page, `${certificates}&${query}`)).total;
    const year = new Date().getFullYear();
    expect(await count("status=valid")).toBe(CERTIFICATES);
    expect(await count("status=revoked")).toBe(0);
    expect(await count(`year=${year}`)).toBe(CERTIFICATES);
    expect(await count("year=2001")).toBe(0);
    expect(await count(`q=${encoded(rows[0].number)}`)).toBe(1);
    expect(await count(`q=${encoded(rows[0].studentId)}`)).toBe(1);
    expect(await count(`q=${encoded(SPECIAL_NAME)}`)).toBe(0);
    expect(await count(`q=${encoded('a"b,c)%_*\\(')}`)).toBe(0);
    expect(await count(`q=${encoded(NAME.slice(0, 8))}`)).toBe(CERTIFICATES);
  });

  await test.step("«Оплата»: шапка из базы, страницы, поиск, «Применить к группе»", async () => {
    await page.goto("/payments#plans");
    await page.getByLabel("Учебный год").selectOption(String(YEAR));
    await expect(page.getByText(`Планов: ${WITH_PLAN + 1} `)).toBeVisible();

    const panel = page.locator("#panel-plans");
    await panel.getByLabel("Группа").selectOption(GROUP);
    const total = WITH_PLAN + NO_PLAN;
    await expect(panel.getByText(`1–50 из ${total}`)).toBeVisible();
    await expect(panel.locator("tbody tr")).toHaveCount(50);
    await panel.getByRole("button", { name: "Следующая страница" }).click();
    await expect(panel.getByText(`51–100 из ${total}`)).toBeVisible();

    await panel.getByLabel("Поиск студента").fill("pg-0007");
    await expect(panel.getByText("1–1 из 1")).toBeVisible();
    await expect(panel.locator("tbody tr")).toHaveCount(1);
    await panel.getByLabel("Поиск студента").fill("");
    await expect(panel.getByText(`1–50 из ${total}`)).toBeVisible();

    await panel.getByRole("button", { name: "Применить к группе" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Отмена" })
      .click();
  });

  await test.step("«Должники»: все 1000+ планов, Excel — целиком", async () => {
    await page.getByRole("tab", { name: "Должники" }).click();
    const panel = page.locator("#panel-debtors");
    await panel.getByLabel("Группа").selectOption(GROUP);
    await expect(panel.getByText(`Должников: ${WITH_PLAN} `)).toBeVisible();
    const sheet = await excelRows(page, () =>
      panel.getByRole("button", { name: "Скачать Excel" }).click(),
    );
    expect(sheet.length).toBe(WITH_PLAN + 1);
  });

  await test.step("журнал справок: страницы, Excel по фильтру — целиком", async () => {
    await page.goto("/certificates");
    await page.getByLabel("Группа").selectOption(GROUP);
    await expect(page.getByText(`1–50 из ${CERTIFICATES}`)).toBeVisible();
    await page.getByRole("button", { name: "Следующая страница" }).click();
    await expect(page.getByText(`51–100 из ${CERTIFICATES}`)).toBeVisible();
    const sheet = await excelRows(page, () =>
      page.getByRole("button", { name: "Скачать Excel" }).click(),
    );
    expect(sheet.length).toBe(CERTIFICATES + 1);
  });
});
