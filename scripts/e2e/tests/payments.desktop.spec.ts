import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { E2E_INSTITUTION, TURNSTILE_DUMMY_TOKEN, e2eTarget } from "../config";
import { E2E } from "../seed";
import {
  accounts,
  adminDb,
  login,
  simulatePendingSchema,
} from "../helpers";

/**
 * Оплата обучения (миграция 20261112120000_tuition_payments): админ ставит
 * план (300 000 ₸, два платежа) → студент на платной основе грузит два чека
 * → админ подтверждает первый (остаток и график обновились) и отклоняет
 * второй с причиной (студент видит причину) → другой студент (свой аккаунт)
 * не видит чужих чеков и не получает ссылку на чужой файл.
 * Без миграции на staging — проверяется код раньше SQL: понятное сообщение
 * вместо ошибки, полный сценарий пропускается.
 */

const OTHER_EMAIL = "e2e.payer2@example.com";
/** Реквизиты учреждения E2E (миграция 20261113120000_payment_details) */
const DETAILS = [
  "Получатель: Колледж E2E",
  "Kaspi: +7 700 000 00 00",
  "Назначение: оплата обучения, ФИО, группа",
].join(String.fromCharCode(10));

/** Колонки реквизитов ещё нет (миграция 20261113120000 не применена). */
const detailsPending = async () => {
  const { error } = await adminDb()
    .from("institution_settings")
    .select("payment_details")
    .limit(1);
  return ["42703", "PGRST204"].includes(error?.code ?? "");
};

const pending = async () => {
  const { error } = await adminDb().from("payments").select("id").limit(1);
  return ["PGRST205", "42P01"].includes(error?.code ?? "");
};

const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

/** Минимальный PDF: тип проверяется по содержимому (%PDF-). */
const pdf = (label: string) =>
  Buffer.from(
    `%PDF-1.4\n1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj\n2 0 obj <</Type /Pages /Count 0 /Kids []>> endobj\n% ${label}\ntrailer <</Root 1 0 R>>\n%%EOF\n`,
    "latin1",
  );

/** Только платная основа у студентов сценария, без планов и чеков. */
async function cleanStart() {
  const db = adminDb();
  await db.from("payments").delete().eq("institution_id", E2E_INSTITUTION);
  await db.from("tuition_plans").delete().eq("institution_id", E2E_INSTITUTION);
  await db
    .from("institution_settings")
    .update({ payment_details: "" })
    .eq("institution_id", E2E_INSTITUTION);
  // Файлы чеков прошлых прогонов: {учреждение}/{uid}/<файл>
  const { data: dirs } = await db.storage
    .from("payment-receipts")
    .list(E2E_INSTITUTION);
  for (const d of dirs ?? []) {
    const folder = `${E2E_INSTITUTION}/${d.name}`;
    const { data: files } = await db.storage
      .from("payment-receipts")
      .list(folder);
    const paths = (files ?? []).map((f) => `${folder}/${f.name}`);
    if (paths.length) await db.storage.from("payment-receipts").remove(paths);
  }
  const { error } = await db.from("student_funding").upsert(
    [E2E.students.me, E2E.students.second].map((id) => ({
      institution_id: E2E_INSTITUTION,
      student_id: id,
      funding: "paid",
    })),
    { onConflict: "institution_id,student_id" },
  );
  expect(error).toBeNull();
}

test("оплата до миграции: вместо ошибки — «появится после обновления базы данных»", async ({
  page,
}, testInfo) => {
  await simulatePendingSchema(page, {
    tables: ["tuition_plans", "payment_schedule", "payments"],
  });
  await adminDb().from("student_funding").upsert(
    {
      institution_id: E2E_INSTITUTION,
      student_id: E2E.students.me,
      funding: "paid",
    },
    { onConflict: "institution_id,student_id" },
  );
  await login(page, "student");
  await page.goto("/student#payment");
  await expect(
    page.getByText(/Функция появится после обновления базы данных/),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("payments-before-migration.png"),
  });
});

test("оплата: план → два чека → подтвердить и отклонить → остаток и график; чужой студент чеков не видит", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(
    await pending(),
    "на staging не применена миграция 20261112120000_tuition_payments",
  );
  test.setTimeout(300_000);
  const db = adminDb();
  await cleanStart();

  const noDetails = await detailsPending();
  await test.step("админ: реквизиты для оплаты в «Учреждение» → «Оплата»", async () => {
    await login(page, "admin");
    await page.goto("/institution#payment");
    if (noDetails) {
      // Код раньше SQL: понятное сообщение вместо ошибки
      await expect(
        page.getByText(/Функция появится после обновления базы данных/),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(
          "payments-admin-details-before-migration.png",
        ),
      });
      return;
    }
    const field = page.getByLabel("Реквизиты для оплаты");
    await expect(field).toHaveValue("");
    await field.fill(DETAILS);
    await page.getByRole("button", { name: "Сохранить реквизиты" }).click();
    await expect(toast(page, /Реквизиты сохранены/)).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("payments-admin-details.png"),
      fullPage: true,
    });
    const { data: audit } = await db
      .from("audit_log")
      .select("new_data")
      .eq("institution_id", E2E_INSTITUTION)
      .eq("table_name", "institution_settings")
      .order("id", { ascending: false })
      .limit(1)
      .single();
    expect(
      (audit?.new_data as { payment_details?: string })?.payment_details,
    ).toBe(DETAILS);
  });

  await test.step("админ: план студента — 300 000 ₸ двумя платежами", async () => {
    await page.goto("/payments#plans");
    await page
      .getByRole("button", { name: `Задать план: ${E2E.names.me}` })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Всего к оплате за год").fill("300 000");
    await dialog.getByLabel("Платежей").selectOption("2");
    await dialog.getByLabel("Шаг").selectOption("2");
    await dialog.getByRole("button", { name: "Разделить поровну" }).click();
    await expect(
      dialog.getByText("Сумма графика 300 000 ₸ из 300 000 ₸"),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(toast(page, /План оплаты сохранён/)).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("payments-admin-plan.png"),
      fullPage: true,
    });
  });

  const studentContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    reducedMotion: "reduce",
  });
  const student = await studentContext.newPage();
  const upload = async (amount: string, label: string) => {
    await student.getByRole("button", { name: "Загрузить чек" }).click();
    const dialog = student.getByRole("dialog");
    await dialog.getByLabel("Сумма по чеку").fill(amount);
    await dialog.locator('input[type="file"]').setInputFiles({
      name: `${label}.pdf`,
      mimeType: "application/pdf",
      buffer: pdf(label),
    });
    // Ответ сервера, а не таймер тоста: файл идёт в Storage, затем /api/payments
    // скачивает и проверяет его. Отказ — в сообщении теста со статусом и текстом
    const saved = student.waitForResponse(
      (r) =>
        r.url().endsWith("/api/payments") && r.request().method() === "POST",
      { timeout: 60_000 },
    );
    await dialog.getByRole("button", { name: "Отправить на проверку" }).click();
    const response = await saved;
    expect(response.ok(), await response.text()).toBe(true);
    await expect(toast(student, "Чек отправлен на проверку")).toBeVisible();
  };

  await test.step("студент: вкладка «Оплата», два чека на проверке", async () => {
    await login(student, "student");
    await student.goto("/student#payment");
    await expect(
      student.getByRole("heading", { name: "Оплата обучения" }),
    ).toBeVisible();
    await expect(student.getByText("300 000 ₸").first()).toBeVisible();
    const howTo = student.getByRole("region", { name: "Как оплатить" });
    if (noDetails) {
      await expect(howTo).toHaveCount(0);
      await expect(
        student.getByText(/Оплата — по реквизитам учебной части/),
      ).toBeVisible();
    } else {
      await expect(howTo).toContainText("Kaspi: +7 700 000 00 00");
      await expect(
        howTo.getByRole("button", { name: "Скопировать" }),
      ).toBeVisible();
    }
    await upload("150 000", "first");
    await upload("42 000", "second");
    const receipts = student.getByRole("region", { name: "Мои чеки" });
    await expect(receipts.getByText("На проверке")).toHaveCount(2);
  });

  // Чеки этого прогона — по ID из базы (не по сумме: текст карточки склеивается,
  // «…15:01» + «50 000 ₸» содержит «150 000 ₸»)
  const { data: uploaded } = await db
    .from("payments")
    .select("id, amount")
    .eq("institution_id", E2E_INSTITUTION)
    .eq("student_id", E2E.students.me)
    .eq("status", "pending");
  expect(uploaded?.length).toBe(2);
  const idOf = (amount: number) =>
    String(uploaded!.find((r) => Number(r.amount) === amount)!.id);
  const firstId = idOf(150000);
  const secondId = idOf(42000);
  const card = (id: string) => page.locator(`li[data-payment-id="${id}"]`);

  await test.step("админ: подтвердить первый, отклонить второй с причиной", async () => {
    await page.goto("/payments");
    const first = card(firstId);
    // Страница ждёт полный снимок админа — как загрузка страницы, а не действие
    await expect(
      first.getByRole("button", { name: "Подтвердить" }),
    ).toBeVisible({ timeout: 45_000 });
    await first.getByRole("button", { name: "Подтвердить" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Засчитать в оплату")).toHaveValue(
      "150 000",
    );
    await page.screenshot({
      path: testInfo.outputPath("payments-admin-confirm.png"),
    });
    await dialog.getByRole("button", { name: "Подтвердить" }).click();
    await expect(toast(page, "Оплата подтверждена: 150 000 ₸")).toBeVisible();

    await expect(first).toHaveCount(0);
    const second = card(secondId);
    await second.getByRole("button", { name: "Отклонить" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(dialog.getByText(/Укажите причину отклонения/)).toBeVisible();
    await dialog
      .getByLabel("Причина (увидит студент)")
      .fill("На чеке не видна сумма");
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(toast(page, "Чек отклонён")).toBeVisible();
    await expect(page.getByText("Чеков на проверке нет")).toBeVisible();

    const { data: rows } = await db
      .from("payments")
      .select("status, amount, confirmed_amount, reject_reason")
      .eq("institution_id", E2E_INSTITUTION)
      .order("amount", { ascending: false });
    expect(rows).toEqual([
      expect.objectContaining({
        status: "confirmed",
        confirmed_amount: 150000,
      }),
      expect.objectContaining({
        status: "rejected",
        reject_reason: "На чеке не видна сумма",
      }),
    ]);
    const { data: audit } = await db
      .from("audit_log")
      .select("id")
      .eq("institution_id", E2E_INSTITUTION)
      .eq("table_name", "payments")
      .eq("action", "UPDATE")
      .in("record_id", [firstId, secondId]);
    expect(audit?.length).toBe(2);
  });

  await test.step("студент: остаток 150 000 ₸, первый платёж оплачен, причина отказа видна", async () => {
    await student.reload();
    const summary = student.getByText("Остаток", { exact: true }).locator("..");
    await expect(summary).toContainText("150 000 ₸");
    const schedule = student.getByRole("region", { name: "График платежей" });
    await expect(schedule.getByText("Оплачен", { exact: true })).toHaveCount(1);
    const receipts = student.getByRole("region", { name: "Мои чеки" });
    await expect(receipts.getByText("Подтверждён")).toBeVisible();
    await expect(
      receipts.getByText("Отклонён: На чеке не видна сумма"),
    ).toBeVisible();
    await student.screenshot({
      path: testInfo.outputPath("payments-student.png"),
      fullPage: true,
    });
  });

  await test.step("другой студент: чужие чеки и файлы не видны", async () => {
    // Второй студент сценария — свой аккаунт на время шага
    const { data: created, error } = await db.auth.admin.createUser({
      email: OTHER_EMAIL,
      password: accounts().password,
      email_confirm: true,
    });
    expect(error).toBeNull();
    const uid = created.user!.id;
    try {
      await db
        .from("profiles")
        .update({ institution_id: E2E_INSTITUTION, role: "student" })
        .eq("id", uid);
      await db
        .from("students")
        .update({ profile_id: uid })
        .eq("institution_id", E2E_INSTITUTION)
        .eq("id", E2E.students.second);
      const t = e2eTarget();
      const other = createClient(t.supabaseUrl, t.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: signIn } = await other.auth.signInWithPassword({
        email: OTHER_EMAIL,
        password: accounts().password,
        options: { captchaToken: TURNSTILE_DUMMY_TOKEN },
      });
      expect(signIn).toBeNull();
      const { data: seen } = await other.from("payments").select("id");
      expect(seen).toEqual([]);
      const { data: plans } = await other.from("tuition_plans").select("id");
      expect(plans).toEqual([]);
      const { data: mine } = await db
        .from("payments")
        .select("storage_path")
        .eq("institution_id", E2E_INSTITUTION)
        .limit(1)
        .single();
      const { data: link } = await other.storage
        .from("payment-receipts")
        .createSignedUrl(mine!.storage_path as string, 60);
      expect(link?.signedUrl ?? null).toBeNull();
    } finally {
      await db
        .from("students")
        .update({ profile_id: null })
        .eq("institution_id", E2E_INSTITUTION)
        .eq("id", E2E.students.second);
      await db.auth.admin.deleteUser(uid);
    }
  });

  await studentContext.close();
});
