/**
 * Снимки и проверки раздела «Моя группа» (кабинет преподавателя) и карточки
 * группы в админке на демо-данных (T-001 — куратор CS-2401). Только headless.
 * Сервер — next start собранной без Supabase копии:
 *
 *   npx tsx scripts/curator-shots.ts --base http://127.0.0.1:3210 --out <папка>
 *   --locales ru,kk,en  --overflow — только проверки, без файлов
 *
 * Проверки на каждом экране: горизонтальная прокрутка страницы, текст,
 * вылезающий из своего блока (обрезка), слова, разорванные переносом.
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
const out = opt("out", "test-results/curator-shots");
const locales = opt("locales", "ru,kk,en").split(",");
const checkOnly = args.includes("--overflow");

const PARTS = ["students", "progress", "schedule", "payments", "certificates"];

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(400);
}

async function problems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const doc = document.scrollingElement!;
    if (doc.scrollWidth > doc.clientWidth + 1)
      found.push(`горизонтальная прокрутка ${doc.scrollWidth} > ${doc.clientWidth}`);
    const scope = document.querySelector('[role="tabpanel"]:not([hidden])') ?? document.body;
    for (const el of scope.querySelectorAll<HTMLElement>("button, h2, h3, p, dd, dt, td, th, span, label")) {
      if (!el.offsetParent || el.closest(".g-table-wrap")) continue;
      const style = getComputedStyle(el);
      if (style.overflow === "visible" && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && el.children.length === 0)
        found.push(`вылезает «${el.textContent?.trim().slice(0, 40)}» ${el.scrollWidth}>${el.clientWidth}`);
    }
    return [...new Set(found)].slice(0, 10);
  });
}

async function run() {
  if (!checkOnly) mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  let bad = 0;
  for (const locale of locales) {
    for (const [width, height, mobile] of [
      [1440, 900, false],
      [390, 844, true],
    ] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 1,
        isMobile: mobile,
        hasTouch: mobile,
        colorScheme: "dark",
      });
      await context.addCookies([{ name: "blk_locale", value: locale, url: base }]);
      await context.addInitScript(
        `window.__name=(f)=>f;try{sessionStorage.setItem("blk:intro-seen","1")}catch(e){}`,
      );
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const shot = async (name: string, full = !mobile) => {
        const found = await problems(page);
        if (found.length) {
          bad += found.length;
          console.log(`${locale} ${width} ${name}: ${found.join("; ")}`);
        }
        if (!checkOnly)
          await page.screenshot({ path: join(out, `${name}-${width}-${locale}.png`), fullPage: full });
      };

      await page.goto(`${base}/teacher#curator`);
      await settle(page);
      for (const part of PARTS) {
        await page.locator(`#curator-tab-${part}`).click();
        await settle(page);
        await shot(`curator-${part}`);
      }
      // Карточка студента (успеваемость) и контакты
      await page.locator("#curator-tab-progress").click();
      await page.locator('#curator-panel-progress tbody tr').first().click();
      await settle(page);
      await shot("curator-student-modal", false);
      await page.keyboard.press("Escape");
      await page.locator("#curator-tab-students").click();
      await page.locator('#curator-panel-students button[aria-label]').filter({ visible: true }).first().click();
      await settle(page);
      await shot("curator-contacts-modal", false);
      await page.keyboard.press("Escape");

      // Админка: список групп и карточка группы с полем «Куратор»
      await page.goto(`${base}/groups`);
      await settle(page);
      await shot("admin-groups");
      await page.locator("tbody tr").first().click();
      await settle(page);
      const edit = page.getByRole("dialog").getByRole("button", { name: /Редактировать|Өзгерту|Edit/ }).first();
      if (await edit.count()) {
        await edit.click();
        await settle(page);
        await shot("admin-group-modal", false);
      }
      if (errors.length) {
        bad += errors.length;
        console.log(`${locale} ${width}: ошибки страницы — ${errors.join(" | ")}`);
      }
      await context.close();
    }
  }
  await browser.close();
  console.log(bad ? `проблем: ${bad}` : "ok");
  process.exitCode = bad ? 1 : 0;
}

run();
