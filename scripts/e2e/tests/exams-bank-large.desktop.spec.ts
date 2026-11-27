import { expect, test, type Page } from "@playwright/test";
import { E2E } from "../seed";
import { E2E_INSTITUTION } from "../config";
import { accounts, adminDb, login } from "../helpers";

/**
 * Большие банки вопросов (формат Платонуса, миграции 20261130130000 и
 * 20261130140000), веб, преподаватель экзамена:
 *   * файл Платонуса на 500 вопросов одной строкой, все ключи в файле:
 *     «Формат: Платонус», точные счётчики, страницы предпросмотра, импорт
 *     порциями, публикация — ИИ не нужен;
 *   * 400 вопросов без ключей: «Найти ответы с помощью ИИ» (мок Gemini) —
 *     все 20 пачек, подтверждение, публикация;
 *   * дневной лимит ИИ учреждения исчерпан — понятное сообщение (нужна
 *     миграция 20261130130000);
 *   * админ меняет лимиты в «Учреждение» → «Банк вопросов».
 * Фикстуры — синтетические.
 */
const KEYS = "E2E: Платонус с ключами";
const NO_KEYS = "E2E: Платонус без ключей";
const LIMITED = "E2E: Платонус лимит ИИ";
const SUBJECTS = [KEYS, NO_KEYS, LIMITED];

/** Платонус одной строкой: n вопросов, правильный — первым или без него. */
const platonus = (n: number, keys: boolean, prefix: string) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<question${(i % 3) + 1}> ${prefix} вопрос ${i + 1}: что верно? ${keys ? "<variantright>" : "<variant>"} Верно ${i + 1} <variant> Неверно ${i + 1}-а <variant> Неверно ${i + 1}-б <variant> Неверно ${i + 1}-в`,
  ).join(" ");

let limitsMigrated = false;

const cleanup = async () => {
  if (!accounts().examBank) return;
  await adminDb().from("exams").delete().in("subject", SUBJECTS);
};

test.beforeAll(async () => {
  if (!accounts().examBank) return;
  await cleanup();
  const probe = await adminDb()
    .from("institution_settings")
    .select("ai_daily_question_limit")
    .eq("institution_id", E2E_INSTITUTION)
    .maybeSingle();
  limitsMigrated = !probe.error;
  const { error } = await adminDb()
    .from("exams")
    .insert(
      SUBJECTS.map((subject, i) => ({
        institution_id: E2E_INSTITUTION,
        group_id: E2E.group,
        subject,
        date: `2026-12-${20 + i}`,
        starts_at: "10:00",
        ends_at: "11:30",
        teacher_id: E2E.teacher,
      })),
    );
  if (error) throw error;
});
test.afterAll(async () => {
  await cleanup();
  if (limitsMigrated)
    await adminDb()
      .from("institution_settings")
      .update({ ai_daily_question_limit: 1500, exam_bank_max_questions: 20000, exam_bank_max_file_mb: 50 })
      .eq("institution_id", E2E_INSTITUTION);
});
test.beforeEach(() => {
  test.skip(!accounts().examBank, "на стенде нет таблицы exam_banks — миграция 20261130120000 не применена");
});

async function openEditor(page: Page, subject: string) {
  await page.goto("/teacher#schedule");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  await page.getByRole("button", { name: `Материалы к экзамену «${subject}»` }).click();
  return page.getByRole("dialog", { name: "Материалы для подготовки" });
}

async function upload(page: Page, editor: ReturnType<Page["getByRole"]>, name: string, text: string) {
  await editor.getByRole("button", { name: "Загрузить файл" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Загрузить файл" });
  await dialog.getByLabel("Загрузить файл").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  return dialog;
}

const bankCount = async (subject: string, filter: "all" | "answered" = "all") => {
  const { data: exam } = await adminDb().from("exams").select("id").eq("subject", subject).single();
  if (!exam) return 0;
  const { data: bank } = await adminDb().from("exam_banks").select("id").eq("exam_id", exam.id).maybeSingle();
  const bankId = bank?.id;
  if (!bankId) return 0;
  let q = adminDb().from("exam_bank_questions").select("id", { count: "exact", head: true }).eq("bank_id", bankId);
  if (filter === "answered") q = q.not("correct", "is", null);
  return (await q).count ?? 0;
};

test("Платонус на 500 вопросов с ключами: предпросмотр, импорт порциями, публикация без ИИ", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page, "teacher");
  const editor = await openEditor(page, KEYS);
  const dialog = await upload(page, editor, "VP_Platonus.txt", platonus(500, true, "Ключ"));

  await expect(dialog.getByText("Формат: Платонус")).toBeVisible();
  await expect(
    dialog.getByText("Вопросов: 500 · без ошибок: 500 · с ошибками: 0 (не импортируются) · ответ не указан: 0"),
  ).toBeVisible();
  // Страница предпросмотра — 200 строк, счётчики — по всему файлу
  await expect(dialog.locator("[data-bank-preview] tbody tr")).toHaveCount(200);
  await expect(dialog.getByText("1–200 из 500").or(dialog.getByText("1-200 из 500"))).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "Только ошибки · 0" })).toBeDisabled();
  await expect(dialog.getByText(/Форматы: Платонус/)).toBeVisible();

  await dialog.getByRole("button", { name: "Импортировать (500)" }).click();
  await expect(dialog).toBeHidden();
  await expect(editor.locator("[data-bank-counts]")).toHaveText(
    "Вопросов: 500 · без ответа: 0 · ждут подтверждения: 0",
    { timeout: 90_000 },
  );
  expect(await bankCount(KEYS)).toBe(500);
  // Список — страницами по 50
  await expect(editor.locator("[data-question]")).toHaveCount(50);

  await editor.getByRole("button", { name: "Опубликовать" }).click();
  await expect(editor.getByRole("button", { name: "Снять с публикации" })).toBeVisible();
});

test("Платонус на 400 вопросов без ключей: ИИ обрабатывает все пачки, подтверждение, публикация", async ({ page }) => {
  test.setTimeout(420_000);
  await login(page, "teacher");
  const editor = await openEditor(page, NO_KEYS);
  const dialog = await upload(page, editor, "VP_Platonus_no_keys.txt", platonus(400, false, "Без ключа"));
  await expect(dialog.getByText("Формат: Платонус")).toBeVisible();
  await expect(dialog.getByText(/ответ не указан: 400/)).toBeVisible();
  await dialog.getByRole("button", { name: "Найти ответы с помощью ИИ" }).click();
  await expect(dialog).toBeHidden();

  await expect.poll(() => bankCount(NO_KEYS, "answered"), { timeout: 360_000, intervals: [3000] }).toBe(400);
  await expect(editor.locator("[data-bank-counts]")).toHaveText(
    "Вопросов: 400 · без ответа: 0 · ждут подтверждения: 400",
    { timeout: 30_000 },
  );
  await editor.getByRole("button", { name: /Подтвердить все с высокой уверенностью \(400\)/ }).click();
  await expect(editor.locator("[data-bank-counts]")).toHaveText(
    "Вопросов: 400 · без ответа: 0 · ждут подтверждения: 0",
    { timeout: 60_000 },
  );
  await editor.getByRole("button", { name: "Опубликовать" }).click();
  await expect(editor.getByRole("button", { name: "Снять с публикации" })).toBeVisible();
});

test("дневной лимит ИИ учреждения исчерпан — понятное сообщение, обычный импорт работает", async ({ page }) => {
  test.skip(!limitsMigrated, "миграция 20261130130000_exam_bank_limits не применена на стенде");
  test.setTimeout(180_000);
  await adminDb()
    .from("institution_settings")
    .update({ ai_daily_question_limit: 0 })
    .eq("institution_id", E2E_INSTITUTION);
  await login(page, "teacher");
  const editor = await openEditor(page, LIMITED);
  const dialog = await upload(page, editor, "VP_limit.txt", platonus(30, false, "Лимит"));
  await dialog.getByRole("button", { name: "Найти ответы с помощью ИИ" }).click();
  await expect(page.getByText("Дневной лимит ИИ для вашего учреждения исчерпан (0). Загрузите файл с ключами или повторите завтра")).toBeVisible({ timeout: 60_000 });
  // Импорт без ИИ при этом прошёл
  await expect(editor.locator("[data-bank-counts]")).toHaveText(
    "Вопросов: 30 · без ответа: 30 · ждут подтверждения: 0",
  );
  await expect(editor.locator("[data-ai-left]")).toHaveText("Осталось сегодня 0 вопросов ИИ-обработки");
});

test("админ меняет лимиты банка в «Учреждение» → «Банк вопросов»", async ({ page }) => {
  test.skip(!limitsMigrated, "миграция 20261130130000_exam_bank_limits не применена на стенде");
  await login(page, "admin");
  await page.goto("/institution#exam-bank");
  const section = page.locator("[data-exam-bank-settings]");
  await section.getByLabel("Вопросов ИИ-обработки в сутки на учреждение").fill("777");
  await section.getByLabel("Размер файла импорта").fill("0");
  await expect(section.getByText("От 1 до 200, целое число")).toBeVisible();
  await expect(section.getByRole("button", { name: "Сохранить" })).toBeDisabled();
  await section.getByLabel("Размер файла импорта").fill("80");
  await section.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Настройки банка вопросов сохранены")).toBeVisible();
  const { data } = await adminDb()
    .from("institution_settings")
    .select("ai_daily_question_limit, exam_bank_max_file_mb")
    .eq("institution_id", E2E_INSTITUTION)
    .single();
  expect(data).toEqual({ ai_daily_question_limit: 777, exam_bank_max_file_mb: 80 });
});
