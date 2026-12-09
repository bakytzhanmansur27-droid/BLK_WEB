/**
 * Снимки тренажёра подготовки к экзамену (390 px, iPhone-эмуляция, headless)
 * на демо-данных с подменённым пулом: выбор объёма, вопрос без ответа / верный /
 * неверный, длинный вопрос, режим «Экзамен» с таймером, результат 25 / 70 /
 * 100 % и без ошибок, казахский интерфейс. Плюс проверки вёрстки: нет
 * горизонтальной прокрутки, панель внизу не закрывает последний вариант,
 * зоны нажатия ≥ 44 px, крестик 44×44.
 *
 * Сервер — next start сборки без Supabase:
 *   npx tsx scripts/exams-ui-shots.ts --base http://127.0.0.1:3210
 *
 * Снимки — docs/design/screens/exams-ui/.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import { createSeed } from "../lib/data/seed";
import { CURRENT_STUDENT_ID } from "../lib/data/session";
import { STORAGE_KEY } from "../lib/data/version";

const args = process.argv.slice(2);
const at = args.indexOf("--base");
const base = at >= 0 ? args[at + 1] : "http://127.0.0.1:3210";
const OUT = join(__dirname, "..", "docs", "design", "screens", "exams-ui");
const problems: string[] = [];

type Lang = "ru" | "kk";
const dict: Record<Lang, Record<string, string>> = {
  ru: JSON.parse(readFileSync(join(__dirname, "../lib/i18n/messages/ru/common.json"), "utf8")),
  kk: JSON.parse(readFileSync(join(__dirname, "../lib/i18n/messages/kk/common.json"), "utf8")),
};
const t = (lang: Lang, key: string) => dict[lang][`exams.${key}`];

const SHORT = [
  "Какая структура работает по принципу FIFO?",
  "Сколько байт занимает int32?",
  "Индекс первого элемента массива в C:",
  "Сложность бинарного поиска в отсортированном массиве:",
  "Какая структура работает по принципу LIFO?",
  "Что хранит узел односвязного списка?",
  "Какой обход дерева посещает корень первым?",
  "Сколько рёбер у дерева из n вершин?",
];
const LONG_Q =
  "Студент реализует хеш-таблицу с открытой адресацией и линейным пробированием для словаря из 100 000 слов. После удаления части ключей поиск стал заметно медленнее, хотя заполненность таблицы уменьшилась. Почему так происходит и что обычно делают, чтобы это исправить?";
const LONG_OPTIONS = [
  "Удалённые ячейки помечаются как «удалено», цепочки пробирования не сокращаются, и поиск проходит через них; помогает периодическое перехеширование таблицы",
  "Хеш-функция после удаления начинает возвращать другие значения, поэтому нужно сменить хеш-функцию на криптографическую",
  "Линейное пробирование работает только при заполненности выше 90 %, поэтому нужно добавить фиктивные ключи",
  "Таблица автоматически переходит на метод цепочек, и каждая цепочка просматривается целиком",
];

type Q = { text: string; options: string[]; correct: number };

function pool(kind: "many" | "long"): Q[] {
  if (kind === "long")
    return [
      { text: LONG_Q, options: LONG_OPTIONS, correct: 0 },
      ...SHORT.slice(0, 3).map((text, i) => ({
        text,
        options: ["Очередь", "Стек", "Дерево", "Граф"].map((o) => `${o} ${i + 1}`),
        correct: 0,
      })),
    ];
  return Array.from({ length: 62 }, (_, i) => ({
    text: `${SHORT[i % SHORT.length]} (№${i + 1})`,
    options: ["Очередь", "Стек", "4", "0"].map((o, j) => `${o} — вариант ${j + 1}`),
    correct: i % 4,
  }));
}

/** Демо-база: в финальных тестах «Алгоритмов» группы студента — только наш пул. */
function demoData(kind: "many" | "long") {
  const db = createSeed();
  const group = db.students.find((s) => s.id === CURRENT_STUDENT_ID)!.group;
  const scope = db.tests.filter(
    (x) => x.status === "Завершен" && x.group === group && x.subjectId === "algo",
  );
  if (!scope.length) throw new Error("в демо нет завершённых тестов по «Алгоритмам»");
  const ids = new Set(scope.map((x) => x.id));
  const dropped = new Set(db.testQuestions.filter((q) => ids.has(q.testId)).map((q) => q.id));
  db.testQuestions = db.testQuestions.filter((q) => !dropped.has(q.id));
  db.testKeys = db.testKeys.filter((k) => !dropped.has(k.questionId));
  const list = pool(kind);
  list.forEach((q, i) => {
    const id = `00000000-0000-4000-8000-ui${String(i).padStart(10, "0")}`;
    db.testQuestions.push({ id, testId: scope[0].id, position: i + 1, text: q.text, options: q.options });
    db.testKeys.push({ questionId: id, correct: [q.correct] });
  });
  return { db, answers: new Map(list.map((q) => [q.text, q])) };
}

async function open(browser: Browser, kind: "many" | "long", lang: Lang = "ru") {
  const { db, answers } = demoData(kind);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
  await context.addCookies([{ name: "blk_locale", value: lang, url: base }]);
  await context.addInitScript(
    ([key, data]) => {
      sessionStorage.setItem("blk:intro-seen", "1");
      localStorage.removeItem("blk-exams-demo");
      localStorage.setItem(key, data);
    },
    [STORAGE_KEY, JSON.stringify(db)] as const,
  );
  const page = await context.newPage();
  return { page, answers, lang };
}

type Run = Awaited<ReturnType<typeof open>>;

async function prep({ page, lang }: Run) {
  await page.goto(`${base}/m/student#schedule`);
  const tab = lang === "kk" ? "Емтихандар" : "Экзамены";
  await page.getByRole("tab", { name: tab }).click();
  await page
    .locator("#m-schedule-panel-exams")
    .getByRole("article", { name: "Алгоритмы и структуры данных" })
    .getByRole("button", { name: lang === "kk" ? /Дайындал/ : "Подготовиться" })
    .click();
  const screen = page.locator("[data-screen]:not([hidden]):not([data-nav-leaving])");
  await screen.locator("[data-readiness]").waitFor();
  return screen;
}

async function startMode(run: Run, mode: "training" | "exam") {
  const screen = await prep(run);
  await screen.getByRole("button", { name: new RegExp(`^${t(run.lang, `mode_${mode}`)}`) }).click();
  const dialog = run.page.getByRole("dialog");
  await dialog.waitFor();
  await run.page.waitForTimeout(250);
  return dialog;
}

/** Ответить на текущий вопрос верно или нарочно неверно. */
async function answer(run: Run, dialog: Locator, right: boolean) {
  const group = dialog.getByRole("radiogroup").last();
  const text = (await group.getAttribute("aria-label"))!;
  const q = run.answers.get(text);
  if (!q) throw new Error(`нет ответа на «${text}»`);
  const i = right ? q.correct : (q.correct + 1) % q.options.length;
  await group.getByRole("radio").nth(i).click();
}

async function checks(page: Page, name: string) {
  const extra = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]') as HTMLElement | null;
    return d ? d.scrollWidth - d.clientWidth : 0;
  });
  if (extra > 0) problems.push(`${name}: горизонтальная прокрутка ${extra}px`);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]
      .filter((b) => b.offsetParent)
      .map((b) => ({ t: b.getAttribute("aria-label") ?? b.textContent?.trim(), r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 44 || r.width < 44)
      .map(({ t }) => t),
  );
  if (small.length) problems.push(`${name}: кнопки меньше 44 px — ${small.join(", ")}`);
}

/** Прокрутить окно вниз: последний вариант не уходит под панель. */
async function dockClear(page: Page, name: string) {
  const overlap = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]') as HTMLElement;
    d.scrollTop = d.scrollHeight;
    const dock = d.querySelector(".g-dock")!.getBoundingClientRect();
    const items = d.querySelectorAll('[role="radio"], [role="status"], li');
    const last = items[items.length - 1]?.getBoundingClientRect();
    return last ? last.bottom - dock.top - 28 : 0; // 28 px — прозрачный край панели
  });
  if (overlap > 0) problems.push(`${name}: панель закрывает низ на ${Math.round(overlap)}px`);
}

const shot = (page: Page, name: string, fullPage = false) =>
  page.screenshot({ path: join(OUT, `${name}.png`), fullPage });

async function finishBy(dialog: Locator, lang: Lang) {
  await dialog.getByRole("button", { name: new RegExp(`^${t(lang, "finish")}`) }).click();
  await dialog.getByRole("img").waitFor();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "chromium" });

  // Пул 62: выбор объёма, вопрос, верный, неверный, результат 25 %
  {
    const run = await open(browser, "many");
    const dialog = await startMode(run, "training");
    await checks(run.page, "size");
    await shot(run.page, "01-size-choice");
    await dialog.getByRole("button", { name: t("ru", "start") }).click();
    await run.page.waitForTimeout(200);
    await shot(run.page, "02-question");
    await checks(run.page, "question");
    await answer(run, dialog, true);
    await dialog.getByRole("button", { name: t("ru", "check") }).click();
    await run.page.waitForTimeout(250);
    await shot(run.page, "03-answer-right");
    await dockClear(run.page, "right");
    await dialog.getByRole("button", { name: t("ru", "next") }).click();
    await answer(run, dialog, false);
    await dialog.getByRole("button", { name: t("ru", "check") }).click();
    await run.page.waitForTimeout(250);
    await shot(run.page, "04-answer-wrong");
    for (let i = 0; i < 2; i++) {
      await dialog.getByRole("button", { name: t("ru", "next") }).click();
      await answer(run, dialog, false);
      await dialog.getByRole("button", { name: t("ru", "check") }).click();
    }
    await finishBy(dialog, "ru");
    await run.page.waitForTimeout(800);
    await checks(run.page, "result-25");
    await shot(run.page, "07-result-25");
    await dockClear(run.page, "result-25");
    await shot(run.page, "07-result-25-scrolled");
    await run.page.context().close();
  }

  // Длинный вопрос и варианты
  {
    const run = await open(browser, "long");
    const dialog = await startMode(run, "training");
    await shot(run.page, "05-long-question");
    await answer(run, dialog, false);
    await dialog.getByRole("button", { name: t("ru", "check") }).click();
    await run.page.waitForTimeout(250);
    await dockClear(run.page, "long");
    await checks(run.page, "long");
    await shot(run.page, "05-long-question-answered");
    await run.page.context().close();
  }

  // 70 %: 10 вопросов, 7 верных — «Завершить» на последнем
  {
    const run = await open(browser, "many");
    const dialog = await startMode(run, "training");
    await dialog.getByRole("button", { name: t("ru", "start") }).click();
    for (let i = 0; i < 10; i++) {
      await answer(run, dialog, i < 7);
      await dialog.getByRole("button", { name: t("ru", "check") }).click();
      if (i < 9) await dialog.getByRole("button", { name: t("ru", "next") }).click();
    }
    await finishBy(dialog, "ru");
    await run.page.waitForTimeout(800);
    await shot(run.page, "08-result-70");
    await shot(run.page, "08-result-70-full", true);
    await run.page.context().close();
  }

  // 100 % без ошибок
  {
    const run = await open(browser, "long");
    const dialog = await startMode(run, "training");
    for (let i = 0; i < 4; i++) {
      await answer(run, dialog, true);
      await dialog.getByRole("button", { name: t("ru", "check") }).click();
      if (i < 3) await dialog.getByRole("button", { name: t("ru", "next") }).click();
    }
    await finishBy(dialog, "ru");
    await run.page.waitForTimeout(800);
    await checks(run.page, "result-100");
    await shot(run.page, "09-result-100");
    await run.page.context().close();
  }

  // Режим «Экзамен»: таймер в шапке, без подсказок, время в итоге
  {
    const run = await open(browser, "many");
    const dialog = await startMode(run, "exam");
    await dialog.getByRole("timer").waitFor();
    await answer(run, dialog, true);
    await shot(run.page, "06-exam-timer");
    await checks(run.page, "exam");
    if (await dialog.getByRole("status").count()) problems.push("exam: подсказка «Верно/Неверно» в режиме «Экзамен»");
    for (let i = 0; i < 4; i++) {
      await dialog.getByRole("button", { name: t("ru", "next") }).click();
      await answer(run, dialog, i % 2 === 0);
    }
    await finishBy(dialog, "ru");
    await run.page.waitForTimeout(800);
    await shot(run.page, "10-exam-result");
    await run.page.context().close();
  }

  // Казахский интерфейс: вопрос и результат
  {
    const run = await open(browser, "many", "kk");
    const dialog = await startMode(run, "training");
    await shot(run.page, "11-kk-size-choice");
    await dialog.getByRole("button", { name: t("kk", "start") }).click();
    await answer(run, dialog, false);
    await dialog.getByRole("button", { name: t("kk", "check") }).click();
    await run.page.waitForTimeout(250);
    await checks(run.page, "kk");
    await shot(run.page, "11-kk-question");
    await dialog.getByRole("button", { name: t("kk", "next") }).click();
    await answer(run, dialog, true);
    await dialog.getByRole("button", { name: t("kk", "check") }).click();
    await finishBy(dialog, "kk");
    await run.page.waitForTimeout(800);
    await shot(run.page, "12-kk-result");
    await run.page.context().close();
  }

  // Без анимаций: всё на месте сразу
  {
    const run = await open(browser, "long");
    await run.page.emulateMedia({ reducedMotion: "reduce" });
    const dialog = await startMode(run, "training");
    await answer(run, dialog, true);
    await dialog.getByRole("button", { name: t("ru", "check") }).click();
    await finishBy(dialog, "ru");
    const offset = await run.page.evaluate(() => {
      const arc = document.querySelector(".g-ring-arc") as SVGCircleElement;
      return getComputedStyle(arc).transitionDuration;
    });
    if (offset !== "0s") problems.push(`reduced motion: у кольца transition ${offset}`);
    await run.page.context().close();
  }

  await browser.close();
  console.log(problems.length ? `Проблемы:\n${problems.join("\n")}` : "вёрстка в порядке");
  console.log(`Снимки — ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
