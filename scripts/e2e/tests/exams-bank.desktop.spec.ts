import { expect, test } from "@playwright/test";
import { E2E } from "../seed";
import { E2E_EXAMS } from "../seed-exams";
import { E2E_EMAIL } from "../config";
import { accounts, adminDb, login, sessionClient } from "../helpers";

/**
 * Банк вопросов к экзамену (миграция 20261130120000_exam_bank), веб:
 * админ создаёт экзамен и назначает преподавателя; преподаватель экзамен
 * создать не может; преподаватель загружает файл с одним битым вопросом,
 * импортирует валидные, «Найти ответы с помощью ИИ» (мок Gemini —
 * детерминированная заглушка scripts/e2e/server.ts), подтверждает, публикует
 * — группе приходит уведомление; черновик с неподтверждёнными ответами ИИ
 * опубликовать нельзя.
 */
const SUBJECT = "E2E: экзамен с банком";

test.beforeEach(() => {
  test.skip(!accounts().examBank, "на стенде нет таблицы exam_banks — миграция 20261130120000 не применена");
});

const cleanup = async () => {
  if (!accounts().examBank) return;
  await adminDb().from("exams").delete().eq("subject", SUBJECT);
};
test.beforeAll(cleanup);
test.afterAll(cleanup);

test("админ создаёт экзамен и назначает преподавателя; преподаватель создать не может", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "admin");
  await page.goto("/exams");
  await page.getByRole("button", { name: "Добавить экзамен" }).click();
  const dialog = page.getByRole("dialog", { name: "Добавить экзамен" });
  await dialog.getByLabel("Группа").selectOption(E2E.group);
  await dialog.getByLabel("Дисциплина").fill(SUBJECT);
  await dialog.getByLabel("Дата").fill("2026-12-26");
  await dialog.getByLabel("Начало").fill("10:00");
  await dialog.getByLabel("Конец").fill("11:30");
  await dialog.getByLabel("Преподаватель").selectOption({ label: E2E.names.teacher });
  await expect(dialog.getByText("Модуль для подготовки")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(dialog).toBeHidden();
  const card = page.getByRole("article", { name: SUBJECT });
  await expect(card).toBeVisible();
  const { data } = await adminDb().from("exams").select("teacher_id").eq("subject", SUBJECT).single();
  expect(data).toEqual({ teacher_id: E2E.teacher });

  // Преподаватель: кнопок создания нет, запись в обход UI — отказ RLS
  const teacher = await sessionClient(E2E_EMAIL.teacher);
  const ins = await teacher
    .from("exams")
    .insert({ group_id: E2E.group, subject: "E2E: взлом", date: "2026-12-30", starts_at: "09:00", ends_at: "10:00" })
    .select("id");
  expect(ins.error ?? ins.data?.length === 0).toBeTruthy();
  const upd = await teacher.from("exams").update({ room: "x" }).eq("subject", SUBJECT).select("id");
  expect(upd.data ?? []).toEqual([]);
});

test("преподаватель: файл с битым вопросом → импорт → ИИ-ответы → подтверждение → публикация", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "teacher");
  await page.goto("/teacher#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  await expect(page.getByRole("heading", { name: "Мои экзамены" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить экзамен" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Массовое добавление" })).toHaveCount(0);
  // Только где назначен: экзамен без преподавателя не виден
  await expect(page.getByRole("article", { name: "Численные методы" })).toHaveCount(0);

  await page.getByRole("button", { name: `Материалы к экзамену «${SUBJECT}»` }).click();
  const editor = page.getByRole("dialog", { name: "Материалы для подготовки" });
  await editor.getByRole("button", { name: "Загрузить файл" }).first().click();
  const upload = page.getByRole("dialog", { name: "Загрузить файл" });
  await upload.getByLabel("Загрузить файл").setInputFiles({
    name: "вопросы.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      [
        "1. Сколько будет 2 + 2?",
        "A) 4",
        "B) 5",
        "",
        "2. Столица Казахстана?",
        "A) Астана",
        "B) Алматы",
        "",
        "3. Битый вопрос с одним вариантом",
        "A) только один",
        "",
        "4. Неоднозначный вопрос E2E?",
        "A) первый",
        "B) второй",
      ].join("\r\n"),
    ),
  });
  await expect(upload.locator("tr[data-row-error]")).toHaveCount(1);
  await expect(upload.getByText("Меньше 2 вариантов ответа")).toBeVisible();
  await expect(upload.locator("[data-bank-preview]").getByText("Ответ не указан")).toHaveCount(3);
  await upload.getByRole("button", { name: "Найти ответы с помощью ИИ" }).click();
  await expect(upload).toBeHidden();

  // ИИ: два ответа с высокой уверенностью, неоднозначный — без ответа
  await expect(editor.locator("[data-pending=high]")).toHaveCount(2, { timeout: 60_000 });
  await expect(editor.getByText("ИИ не уверен — укажите ответ")).toBeVisible();
  await expect(editor.getByText("Предложено ИИ · уверенность высокая").first()).toBeVisible();
  const publish = editor.getByRole("button", { name: "Опубликовать" });
  await expect(publish).toBeDisabled();
  await expect(editor.getByText(/Чтобы опубликовать: укажите ответы \(1\) и подтвердите ответы ИИ \(2\)/)).toBeVisible();

  // В базе: ответы ИИ не подтверждены, публикация — отказ
  const bank = await adminDb()
    .from("exams")
    .select("id, exam_banks(id, status)")
    .eq("subject", SUBJECT)
    .single();
  // Связь один к одному (exam_banks_exam_key) — PostgREST отдаёт объект, не массив
  const embedded = (bank.data as unknown as { exam_banks: { id: string } | { id: string }[] }).exam_banks;
  const bankId = Array.isArray(embedded) ? embedded[0].id : embedded.id;
  const teacher = await sessionClient(E2E_EMAIL.teacher);
  const early = await teacher.from("exam_banks").update({ status: "published" }).eq("id", bankId);
  expect(early.error?.message).toMatch(/без правильного ответа|ждут подтверждения/);

  await editor.getByRole("button", { name: /Подтвердить все с высокой уверенностью/ }).click();
  await expect(editor.locator("[data-pending]")).toHaveCount(0);
  // Неоднозначный — ответ преподавателя
  await editor.getByRole("button", { name: "Изменить вопрос 3" }).click();
  const form = page.getByRole("dialog", { name: "Изменить вопрос" });
  await form.getByLabel("Правильный — B").check();
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form).toBeHidden();

  await adminDb().from("inbox").delete().eq("kind", "exam").like("title", "Преподаватель загрузил материалы%");
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(editor.getByRole("button", { name: "Снять с публикации" })).toBeVisible();

  const { data: notes } = await adminDb()
    .from("inbox")
    .select("title")
    .eq("profile_id", accounts().uids.student)
    .eq("kind", "exam")
    .like("title", `Преподаватель загрузил материалы к экзамену ${SUBJECT}`);
  expect(notes).toHaveLength(1);
});

test("черновик с неподтверждёнными ответами ИИ — «Опубликовать» недоступна", async ({ page }) => {
  await login(page, "teacher");
  await page.goto("/teacher#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  await page.getByRole("button", { name: `Материалы к экзамену «${E2E_EXAMS.draftSubject}»` }).click();
  const editor = page.getByRole("dialog", { name: "Материалы для подготовки" });
  await expect(editor.locator("[data-bank-counts]")).toHaveText(
    "Вопросов: 4 · без ответа: 2 · ждут подтверждения: 2",
  );
  await expect(editor.locator("[data-pending=medium]")).toHaveCount(1);
  await expect(editor.getByRole("button", { name: "Опубликовать" })).toBeDisabled();
  await page.screenshot({ path: "docs/design/screens/exams/bank-review-live.png" });
});
