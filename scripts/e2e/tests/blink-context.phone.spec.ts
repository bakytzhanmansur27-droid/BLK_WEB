import { expect, test, type Page } from "@playwright/test";
import { answerCalls, clearGeminiCalls, geminiCalls, login } from "../helpers";

/**
 * Blink знает студента (мок Gemini, staging): быстрый вопрос «Пары завтра»
 * отвечает карточкой без сети, следующий «вот по этим предметам надо
 * подготовиться» уходит в модель — со сводкой показанной карточки в истории
 * («Показал: …») и данными студента в <context>; старое вложение не уходит.
 * Если завтра у группы пар нет — карточки нет: тогда тот же путь проверяется
 * через «Мои оценки» (сводка «Показал оценки»).
 */
const composer = (page: Page) =>
  page.getByRole("textbox").filter({ visible: true });

type Turn = { role: string; parts: { text?: string }[] };
const textOf = (body: unknown) =>
  ((body as { contents?: Turn[] }).contents ?? [])
    .map((t) => `${t.role}: ${t.parts.map((p) => p.text ?? "").join("")}`)
    .join("\n");

test("Blink: «Пары завтра» → «вот по этим предметам» — сводка карточки и данные в запросе к модели", async ({
  page,
}) => {
  await login(page, "student");
  await page.goto("/m/student#blink");
  await expect(composer(page)).toBeVisible();
  await clearGeminiCalls();

  await page.getByRole("button", { name: "Пары завтра" }).first().click();
  const reply = page.locator("[data-blink-label]").filter({ visible: true }).last();
  await expect(reply).toBeVisible();
  // Подпись «Blink» — и у ответа по данным приложения
  await expect(reply).toHaveText("Blink");

  const lessonCard = page.locator("[data-lesson-type]").filter({ visible: true });
  const hasLessons = (await lessonCard.count()) > 0;
  if (hasLessons) {
    // Тип занятия — бейдж; ФИО преподавателя без обрезки многоточием
    await expect(lessonCard.first()).toHaveText(/Лекция|Практика|Лабораторная/);
  } else {
    await page.getByRole("button", { name: "Мои оценки" }).first().click();
  }
  // Ответ по данным — без запроса к модели
  expect(await geminiCalls()).toHaveLength(0);

  await composer(page).fill("Вот по этим предметам надо подготовиться");
  // На телефоне Enter — новая строка, отправка — кнопкой
  await page.getByRole("button", { name: "Отправить" }).filter({ visible: true }).click();
  await expect
    .poll(async () => (await answerCalls()).length, { timeout: 30_000 })
    .toBeGreaterThan(0);
  const calls = await answerCalls();
  const sent = textOf(calls[calls.length - 1].body);
  expect(sent).toMatch(hasLessons ? /Показал: .*\d\d:\d\d–\d\d:\d\d/ : /Показал оценки: /);
  expect(sent).toMatch(/Данные студента из платформы/);
  expect(sent).not.toMatch(/<attachments>/);
  // Только свои данные: без email и ИИН
  expect(sent).not.toMatch(/@example\.com|\b\d{12}\b/);
});

test("Blink преподавателя: в запросе к модели — только его пары с группами", async ({
  page,
}) => {
  await login(page, "teacher");
  await page.goto("/m/teacher#blink");
  await expect(composer(page)).toBeVisible();
  await clearGeminiCalls();
  await composer(page).fill("Как подготовиться к завтрашним парам?");
  // На телефоне Enter — новая строка, отправка — кнопкой
  await page.getByRole("button", { name: "Отправить" }).filter({ visible: true }).click();
  await expect
    .poll(async () => (await answerCalls()).length, { timeout: 30_000 })
    .toBeGreaterThan(0);
  const calls = await answerCalls();
  const sent = textOf(calls[calls.length - 1].body);
  // Роль — из профиля активной сессии: контекст преподавателя, не студента
  expect(sent).toMatch(/Данные преподавателя из платформы/);
  expect(sent).not.toMatch(/Данные студента|Студент: /);
  // Пары — с группой вместо преподавателя
  const lessons = sent.split("\n").filter((l) => /^ {2}— \d\d:\d\d–/.test(l));
  for (const l of lessons) expect(l).toMatch(/группа /);
});
