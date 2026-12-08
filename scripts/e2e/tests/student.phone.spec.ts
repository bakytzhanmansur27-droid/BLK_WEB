import { expect, test } from "@playwright/test";
import { E2E, tinyPdf } from "../seed";
import {
  accounts,
  attendanceToken,
  clearGeminiCalls,
  expectBlinkInApp,
  expectDarkAndNotBlank,
  expectSignedOut,
  answerCalls,
  gotoMobileHome,
  login,
} from "../helpers";
import { MOCK_BLINK_ANSWER } from "../config";

/** Правильные ответы теста из сида — по тексту (порядок у студента свой). */
const ANSWERS: Record<string, string> = {
  "Сложность сортировки слиянием?": "O(n log n)",
  "Какая структура работает по принципу LIFO?": "Стек",
  "Что вернёт бинарный поиск в пустом массиве?": "«Не найдено»",
};

test("студент (телефон): вход → Главная → оценки → QR → PDF → тест → Blink → история → выход", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await test.step("вход → мобилка студента", async () => {
    await login(page, "student");
    await expect(page).toHaveURL(/\/m\/student/);
    await expect(page.getByRole("button", { name: /^GPA/ })).toBeVisible();
    await expectDarkAndNotBlank(page);
  });

  await test.step("Главная: пары и тест", async () => {
    // Идёт пара сида — «Сейчас идёт», иначе «Следующая пара»
    await expect(page.getByText(/^(Следующая пара|Сейчас идёт)$/)).toBeVisible();
    await expect(
      page.getByText(E2E.testTitle).filter({ visible: true }).first(),
    ).toBeVisible();
  });

  await test.step("Оценки → предмет: РК1", async () => {
    await page.getByRole("button", { name: /^Оценки/ }).click();
    await page
      .getByRole("button", { name: /Базы данных/ })
      .first()
      .click();
    await expect(
      page.getByText("88", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
  });

  await test.step("QR-отметка в окне пары", async () => {
    const qr = accounts().qrLesson;
    // Вне окна пары пропускается только этот шаг, сценарий идёт дальше
    if (qr) {
      const token = await attendanceToken(qr.id);
      await page.goto(`/m/attend?t=${encodeURIComponent(token)}`);
      await expect(
        page.getByRole("heading", { name: "Отмечено" }),
      ).toBeVisible();
      await expect(
        page.getByText("Алгоритмы").filter({ visible: true }).first(),
      ).toBeVisible();
    } else {
      test.info().annotations.push({
        type: "skip-step",
        description: "QR: сейчас нет пары в окне (ночь или воскресенье)",
      });
      console.log("Шаг QR пропущен: сейчас нет пары в окне");
    }
    await gotoMobileHome(page);
  });

  await test.step("Учёба: предмет → модуль → сдача PDF", async () => {
    await page.getByRole("button", { name: /^Учёба/ }).click();
    // Задания сида — в модуле «Материалы курса» (перенос / default_module)
    const subject = page
      .getByRole("button", { name: /Алгоритмы/ })
      .filter({ visible: true })
      .last();
    if ((await subject.getAttribute("aria-expanded")) !== "true")
      await subject.click();
    await expect(
      page
        .getByRole("region", { name: "Материалы курса" })
        .filter({ visible: true }),
    ).toBeVisible();
    const form = page
      .getByRole("form", { name: `Сдача: ${E2E.labTitle}` })
      .filter({ visible: true });
    await form.getByLabel(`Файл решения: ${E2E.labTitle}`).setInputFiles({
      name: "отчёт.pdf",
      mimeType: "application/pdf",
      buffer: tinyPdf("Lab report"),
    });
    await form.getByRole("button", { name: "Сдать" }).click();
    // Сдано: в задании — файл, на карточке «Учёба» — только эссе
    await expect(
      page.getByText("отчёт.pdf").filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("button", { name: "Изменить сдачу" })
        .filter({ visible: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Назад" })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("button", { name: /^Учёба/ })).toContainText(
      ": 1",
      { timeout: 30_000 },
    );
  });

  await test.step("тест: старт, ответы, сдача", async () => {
    await page.getByRole("button", { name: new RegExp(E2E.testTitle) }).click();
    const heading = page
      .getByRole("radiogroup")
      .filter({ visible: true })
      .locator("xpath=preceding-sibling::h2");
    let previous = "";
    for (let i = 0; i < 3; i++) {
      // Следующий вопрос уже на экране
      if (previous) await expect(heading).not.toHaveText(previous);
      const question = (await heading.innerText()).trim();
      previous = question;
      const answer = ANSWERS[question];
      expect(answer, `неизвестный вопрос: ${question}`).toBeTruthy();
      await page
        .getByRole("radio", {
          name: new RegExp(answer.replace(/[()]/g, "\\$&")),
        })
        .click();
      await page
        .getByRole("button", { name: i < 2 ? "Далее" : "Завершить тест" })
        .click();
    }
    // Сдан → «Разбор теста»: 100 из 100
    await expect(
      page.getByText("верно 3 из 3").filter({ visible: true }).first(),
    ).toBeVisible({ timeout: 30_000 });
  });

  await test.step("Blink открывается с Главной внутри кабинета, «Назад» — без запросов", async () => {
    await gotoMobileHome(page);
    await expectBlinkInApp(page, "/m/student");
  });

  await test.step("Blink: карточка дедлайнов → «как подготовиться» — ИИ (мок) видит задания", async () => {
    await clearGeminiCalls();
    // Старый адрес — redirect на /m/student#blink
    await page.goto("/m/student/blink");
    await expect(page).toHaveURL(/\/m\/student#blink$/);
    const input = page.getByLabel("Вопрос для Blink");
    // Голосовой режим до запуска выключен — кнопки микрофона нет
    await expect(input).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Голосовой ввод" }),
    ).toHaveCount(0);
    await input.fill("Мои дедлайны");
    await page.getByRole("button", { name: "Отправить" }).click();
    await expect(
      page.getByText(E2E.essayTitle).filter({ visible: true }).first(),
    ).toBeVisible();

    await input.fill("Как подготовиться к этим задачам?");
    await page.getByRole("button", { name: "Отправить" }).click();
    const answer = page.getByText(MOCK_BLINK_ANSWER, { exact: true });
    await expect(answer).toBeVisible({ timeout: 30_000 });
    // Модель (мок) поставила эмодзи — сервер их вырезал: тон Blink без эмодзи
    expect(await answer.textContent()).not.toMatch(
      /\p{Extended_Pictographic}/u,
    );
    await page.screenshot({ path: test.info().outputPath("blink-answer.png") });

    const calls = await answerCalls();
    expect(calls.length).toBeGreaterThan(0);
    const sent = JSON.stringify(calls.at(-1)!.body);
    expect(sent).toContain(E2E.essayTitle);
    // В модель — без id. Своё ФИО — в «Данных студента» (контекст
    // платформы), чужих ФИО там нет — blink-platform.test.ts
    for (const leak of [E2E.students.me, E2E.assignments.essay])
      expect(sent).not.toContain(leak);
  });

  await test.step("история Blink после перезагрузки", async () => {
    await page.reload();
    await expect(
      page.getByText("Как подготовиться к этим задачам?"),
    ).toBeVisible();
    await expect(page.getByText(MOCK_BLINK_ANSWER)).toBeVisible();
  });

  await test.step("выход", async () => {
    await gotoMobileHome(page);
    await page.getByRole("button", { name: /^Профиль/ }).first().click();
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectSignedOut(page);
    // После выхода история Blink с устройства удалена
    const keys = await page.evaluate(() => Object.keys(localStorage));
    expect(keys.filter((k) => k.startsWith("blk:blink-chat"))).toEqual([]);
  });
});
