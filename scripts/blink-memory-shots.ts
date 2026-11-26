/**
 * Снимки «Память Blink» и пометки «Blink запомнил» на демо-данных
 * (docs/design/screens/blink-memory/). Только headless. Сервер — сборка
 * без Supabase (демо), поднимается отдельно:
 *
 *   NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY= npx next dev -p 3210
 *   npx tsx scripts/blink-memory-shots.ts --base http://127.0.0.1:3210 [--widths 360,390,430] [--locales ru,kk,en]
 *
 * Факты — демо-хранилище памяти (blk-blink-memory-demo), чат — история
 * Blink демо-студента с ответом, после которого Blink запомнил факт.
 * Проверки: нет горизонтальной прокрутки, пометка видна и ведёт на экран
 * памяти, удаление и «Очистить всё» работают, переключатель меняется.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://127.0.0.1:3210");
const widths = opt("widths", "360,390,430").split(",").map(Number);
const locales = opt("locales", "ru").split(",");
const OUT = join(__dirname, "..", "docs", "design", "screens", "blink-memory");

const now = Date.now();
const FACTS = [
  { id: "m1", fact: "Слабая дисциплина — философия", category: "weak_subject", updatedAt: new Date(now).toISOString() },
  { id: "m2", fact: "Просит объяснять проще, с примерами из жизни", category: "learning_style", updatedAt: new Date(now - 1000).toISOString() },
  { id: "m3", fact: "Готовится к зимней сессии, хочет закрыть все дисциплины без пересдач", category: "goal", updatedAt: new Date(now - 2000).toISOString() },
  { id: "m4", fact: "Отвечать коротко, списком", category: "answer_format", updatedAt: new Date(now - 3000).toISOString() },
];
const CHAT = {
  v: 1,
  messages: [
    { id: 0, at: now - 60_000, role: "user", text: "У меня плохо с философией, объясняй проще. С чего начать подготовку к сессии?" },
    {
      id: 1,
      at: now - 55_000,
      role: "blink",
      answer: {
        source: "ai",
        remembered: true,
        text: "Начни с философии — она даётся труднее всего.\n\n1. Составь список тем из программы.\n2. На каждую тему — короткий конспект на полстраницы с примером из жизни.\n3. Остальные дисциплины — по одной теме в день.",
      },
    },
  ],
};

async function noOverflow(page: Page, where: string) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (over > 1) throw new Error(`${where}: горизонтальная прокрутка ${over}px`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const problems: string[] = [];
  for (const locale of locales)
    for (const width of widths) {
      const context = await browser.newContext({
        ...devices["iPhone 13"],
        viewport: { width, height: 844 },
        locale,
      });
      await context.addCookies([{ name: "blk_locale", value: locale, url: base }]);
      await context.addInitScript(
        ({ facts, chat }) => {
          sessionStorage.setItem("blk:intro-seen", "1");
          if (!sessionStorage.getItem("shots:seeded")) {
            sessionStorage.setItem("shots:seeded", "1");
            localStorage.setItem("blk-blink-memory-demo", JSON.stringify({ enabled: true, facts }));
            localStorage.setItem("blk:blink-chat:demo-student-ST-24002", JSON.stringify(chat));
          }
        },
        { facts: FACTS, chat: CHAT },
      );
      const page = await context.newPage();
      const tag = `${locale}-${width}`;
      try {
        // Чат с пометкой «Blink запомнил»
        await page.goto(`${base}/m/student#blink`);
        const note = page.locator("[data-blink-remembered]").filter({ visible: true });
        await note.waitFor({ timeout: 60_000 });
        await page.waitForTimeout(400);
        await noOverflow(page, `${tag} чат`);
        await page.screenshot({ path: join(OUT, `${tag}-chat-remembered.png`) });

        // Пометка ведёт на экран памяти
        await note.click();
        const panel = page.locator("[data-blink-memory]").filter({ visible: true });
        await panel.waitFor({ timeout: 30_000 });
        await page.waitForTimeout(300);
        await noOverflow(page, `${tag} память`);
        await page.screenshot({ path: join(OUT, `${tag}-memory.png`), fullPage: true });

        // Удалить один, выключить, очистить всё
        await panel.getByRole("button", { name: /Философия|философия|philosophy/i }).first().click();
        await page.getByText(FACTS[0].fact).waitFor({ state: "detached", timeout: 5000 });
        const sw = panel.getByRole("switch");
        await sw.click();
        await page.waitForFunction(
          () => document.querySelector('[data-blink-memory] [role="switch"]')?.getAttribute("aria-checked") === "false",
        );
        await sw.click();
        await panel.locator("button").filter({ has: page.locator("svg.lucide-trash-2") }).last().click();
        await page.getByRole("dialog").locator('button[type="submit"]').click();
        await panel.locator("svg.lucide-brain").waitFor({ timeout: 5000 });
        await page.waitForTimeout(300);
        await noOverflow(page, `${tag} пусто`);
        await page.screenshot({ path: join(OUT, `${tag}-memory-empty.png`) });
        console.log(`ok ${tag}`);
      } catch (e) {
        problems.push(`${tag}: ${(e as Error).message.split("\n")[0]}`);
        await page.screenshot({ path: join(OUT, `${tag}-error.png`) }).catch(() => {});
      }
      await context.close();
    }

  // Веб: вкладка «Настройки», раздел «Память Blink»
  const web = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await web.addInitScript(
    ({ facts }) => {
      sessionStorage.setItem("blk:intro-seen", "1");
      localStorage.setItem("blk-blink-memory-demo", JSON.stringify({ enabled: true, facts }));
      localStorage.setItem("blk-settings-sections", JSON.stringify({ "cabinet.blink-memory": true }));
    },
    { facts: FACTS },
  );
  const page = await web.newPage();
  try {
    await page.goto(`${base}/student#settings`);
    const panel = page.locator("[data-blink-memory]").filter({ visible: true });
    await panel.waitFor({ timeout: 60_000 });
    await panel.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.locator("#blink-memory").screenshot({ path: join(OUT, "web-1440-settings.png") });
    console.log("ok web 1440");
  } catch (e) {
    problems.push(`web: ${(e as Error).message.split("\n")[0]}`);
  }
  await browser.close();
  console.log(`Снимки: ${OUT}`);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}

void main();
