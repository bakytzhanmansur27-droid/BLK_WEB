/**
 * Скриншоты раздела «Экзамены» на демо-данных (390 px, headless):
 * вкладка «Экзамены», карточки с длинными названиями, экран подготовки (до
 * и после режима «Экзамен»), пустая «ИГА», вид преподавателя и готовность
 * группы, вкладка на казахском. Плюс проверка вёрстки: нет горизонтальной
 * прокрутки, последняя карточка не под островом.
 * Сервер — next start собранной без Supabase копии:
 *
 *   npx tsx scripts/exams-shots.ts --base http://127.0.0.1:3210
 *
 * Снимки — docs/design/screens/exams/.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const at = args.indexOf("--base");
const base = at >= 0 ? args[at + 1] : "http://127.0.0.1:3210";
const OUT = join(__dirname, "..", "docs", "design", "screens", "exams");
const problems: string[] = [];

async function open(browser: Browser, locale = "ru") {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await context.addCookies([{ name: "blk_locale", value: locale, url: base }]);
  await context.addInitScript(() => {
    sessionStorage.setItem("blk:intro-seen", "1");
    localStorage.removeItem("blk-exams-demo");
  });
  return context.newPage();
}

async function overflow(page: Page, name: string) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (extra > 0) problems.push(`${name}: горизонтальная прокрутка ${extra}px`);
}

const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: join(OUT, `${name}.png`), fullPage });

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "chromium" });

  // Студент: вкладка «Экзамены», длинные карточки, ИГА, подготовка
  {
    const page = await open(browser);
    await page.goto(`${base}/m/student#schedule`);
    await page.getByRole("tab", { name: "Экзамены" }).click();
    const panel = page.locator("#m-schedule-panel-exams");
    await panel.getByRole("article").first().waitFor();
    await page.waitForTimeout(400);
    await overflow(page, "exams");
    await shot(page, "exams-tab");

    const long = panel.getByRole("article", { name: "Компьютерная графика и анимация" });
    await long.scrollIntoViewIfNeeded();
    await long.screenshot({ path: join(OUT, "exams-long-card.png") });

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);
    const last = await panel.getByRole("article").last().boundingBox();
    const island = await page.getByRole("navigation").last().boundingBox();
    if (last && island && last.y + last.height > island.y)
      problems.push("последняя карточка под островом");
    await shot(page, "exams-bottom", false);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("tab", { name: "ИГА" }).click();
    await page.waitForTimeout(300);
    await shot(page, "exams-iga-empty", false);

    await page.getByRole("tab", { name: "Экзамены" }).click();
    await panel
      .getByRole("article", { name: "Алгоритмы и структуры данных" })
      .getByRole("button", { name: "Подготовиться" })
      .click();
    const prep = page.locator("[data-screen]:not([hidden]):not([data-nav-leaving])");
    await prep.locator("[data-readiness]").waitFor();
    await page.waitForTimeout(300);
    await overflow(page, "prep");
    await shot(page, "exam-prep-empty");

    await prep.getByRole("button", { name: /^Экзамен/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("timer").waitFor();
    await shot(page, "exam-mode-question", false);
    const total = Number(
      await dialog.getByRole("progressbar").getAttribute("aria-valuemax"),
    );
    for (let i = 0; i < total; i++) {
      // Демо: верный каждый второй (первый вариант)
      await dialog.getByRole("radio").nth(i % 2 ? 0 : 1).click();
      if (i < total - 1) await dialog.getByRole("button", { name: "Далее" }).click();
    }
    await dialog.getByRole("button", { name: /^Завершить/ }).click();
    await dialog.getByText(/^Верно \d+ из \d+$/).waitFor();
    await shot(page, "exam-mode-result", false);
    await dialog.getByRole("button", { name: "Готово" }).click();
    await page.waitForTimeout(500);
    await shot(page, "exam-prep-after");
    await page.context().close();
  }

  // Казахский: вкладка «Емтихандар»
  {
    const page = await open(browser, "kk");
    await page.goto(`${base}/m/student#schedule`);
    await page.getByRole("tab", { name: "Емтихандар" }).click();
    await page.locator("#m-schedule-panel-exams").getByRole("article").first().waitFor();
    await page.waitForTimeout(400);
    await overflow(page, "exams-kk");
    await shot(page, "exams-tab-kk");
    await page.context().close();
  }

  // Преподаватель: «Расписание → Экзамены», готовность группы
  {
    const page = await open(browser);
    await page.goto(`${base}/teacher#schedule`);
    await page.getByRole("tab", { name: "Экзамены" }).click();
    await page.getByRole("button", { name: "Добавить экзамен" }).waitFor();
    await page.getByRole("article").first().waitFor();
    await page.waitForTimeout(400);
    await overflow(page, "teacher");
    await shot(page, "teacher-exams");
    await page
      .getByRole("article", { name: "Алгоритмы и структуры данных" })
      .getByRole("button", { name: "Готовность группы" })
      .click();
    await page.locator("[data-group-readiness]").waitFor();
    await shot(page, "teacher-readiness", false);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Массовое добавление" }).click();
    await page
      .getByRole("dialog")
      .locator("textarea")
      .fill(
        "24.12.2026; 09:00-10:30; **Высшая математика**; 2.4-305 (Компьютерный класс); тестирование\n25.12.2026; 11:00-10:00; Химия\nвторник; 09:00; История",
      );
    await page.waitForTimeout(300);
    await shot(page, "teacher-bulk-preview", false);
    await page.context().close();
  }

  await browser.close();
  console.log(problems.length ? `Проблемы:\n${problems.join("\n")}` : "вёрстка в порядке");
  console.log(`Снимки — ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
