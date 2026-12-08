/**
 * Снимки Blink веб-кабинета (/student#blink) на демо-данных: пустой чат,
 * панель чатов с историей (Сегодня / Вчера / Ранее), свёрнутая панель,
 * планшет с выезжающей панелью и мобилка (не сломана). Только headless.
 * Сервер — сборка без Supabase (демо), поднимается отдельно:
 *
 *   npx tsx scripts/blink-web-shots.ts --base http://127.0.0.1:3210 --out <папка>
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://127.0.0.1:3210");
const OUT = opt("out", join(__dirname, "..", "docs", "design", "screens", "blink-web"));
const KEY = "blk:blink-chat:demo-student-ST-24002";
const now = Date.now();
const DAY = 86_400_000;

const pair = (id: number, at: number, q: string, a: string) => [
  { id, at, role: "user", text: q },
  { id: id + 1, at: at + 2000, role: "blink", answer: { text: a, source: "ai" } },
];
const HISTORY = {
  v: 2,
  active: "c1",
  chats: [
    {
      id: "c1",
      createdAt: now - 600_000,
      updatedAt: 0,
      messages: [
        ...pair(0, now - 600_000, "Объясни, что такое нормализация баз данных", "**Нормализация** — это приведение таблиц к виду, при котором нет избыточности.\n\n1. **1НФ** — атомарные значения.\n2. **2НФ** — нет частичных зависимостей.\n3. **3НФ** — нет транзитивных зависимостей."),
        ...pair(2, now - 500_000, "Дай пример 2НФ", "Возьмём таблицу «Заказ, Товар, Название товара»: название зависит только от товара, поэтому его выносим в отдельную таблицу."),
      ],
    },
    { id: "c2", title: "Подготовка к РК2 по физике", createdAt: now - DAY, updatedAt: 0, messages: pair(0, now - DAY - 3600_000, "Как подготовиться к РК2?", "Составим план на неделю.") },
    { id: "c3", createdAt: now - 3 * DAY, updatedAt: 0, messages: pair(0, now - 3 * DAY, "Мои оценки", "Вот твои оценки.") },
    { id: "c4", createdAt: now - 4 * DAY, updatedAt: 0, messages: pair(0, now - 4 * DAY, "Что такое рекурсия в программировании и зачем она нужна", "Рекурсия — вызов функцией самой себя.") },
  ],
};

async function open(page: Page, path: string, history: unknown, panel?: "0") {
  await page.goto(`${base}/login`);
  await page.evaluate(
    ([key, value, p]) => {
      sessionStorage.setItem("blk:intro-seen", "1");
      if (value) localStorage.setItem(key as string, value as string);
      else localStorage.removeItem(key as string);
      if (p) localStorage.setItem("blk-blink-panel", p as string);
      else localStorage.removeItem("blk-blink-panel");
    },
    [KEY, history ? JSON.stringify(history) : null, panel ?? null],
  );
  await page.goto(`${base}${path}`);
  await page.locator("[data-blink-root]").first().waitFor();
  await page.waitForTimeout(900);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const shot = async (
    name: string,
    width: number,
    height: number,
    path: string,
    history: unknown,
    act?: (page: Page) => Promise<void>,
    panel?: "0",
  ) => {
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: "reduce",
      ...(width < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
    });
    const page = await context.newPage();
    await open(page, path, history, panel);
    if (act) await act(page);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    console.log(name, overflow ? "ГОРИЗОНТАЛЬНАЯ ПРОКРУТКА" : "ok");
    await context.close();
  };

  await shot("web-1440-empty", 1440, 900, "/student#blink", null);
  await shot("web-1440-history", 1440, 900, "/student#blink", HISTORY);
  await shot("web-1440-collapsed", 1440, 900, "/student#blink", HISTORY, undefined, "0");
  await shot("web-1440-rename", 1440, 900, "/student#blink", HISTORY, async (page) => {
    const row = page.locator("[data-blink-chat-row]").nth(1);
    await row.hover();
    await row.getByRole("button", { name: /Переименовать/ }).click();
  });
  await shot("web-1024-history", 1024, 768, "/student#blink", HISTORY);
  await shot("web-820-drawer", 820, 1100, "/student#blink", HISTORY, async (page) => {
    await page.getByRole("button", { name: "Показать чаты" }).click();
  });
  await shot("phone-390", 390, 844, "/m/student#blink", HISTORY);
  await browser.close();
}

void main();
