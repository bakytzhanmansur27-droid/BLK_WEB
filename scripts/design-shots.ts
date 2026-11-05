/**
 * Скриншоты кабинетов студента на демо-данных (docs/design/screens/).
 * Сервер поднимается отдельно: next start собранной без Supabase копии.
 *
 *   npx tsx scripts/design-shots.ts --base http://127.0.0.1:3210 --label after
 *   --widths 360,390,430 --locales ru,kk,en --web 1440
 *   --overflow — только проверка вёрстки, без файлов: горизонтальная прокрутка
 *        и наложение подписей острова
 *
 * Полный вид стекла: без reduced-motion, заставка уже показана.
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
const label = opt("label", "after");
const list = (name: string, fallback: string) =>
  opt(name, fallback).split(",").filter(Boolean);
const widths = list("widths", "390").map(Number);
const locales = list("locales", "ru");
const webWidths = list("web", "1440").map(Number);
const overflowOnly = args.includes("--overflow");
const OUT = join(__dirname, "..", "docs", "design", "screens", label);

/** Экраны мобилки: как открыть с Главной (подпись кнопки — любой язык, индекс) */
const MOBILE: { name: string; hash?: string; open?: string; via?: string }[] = [
  { name: "home" },
  { name: "grades", hash: "grades" },
  { name: "study", hash: "study" },
  { name: "schedule", hash: "schedule" },
  { name: "profile", open: "profile" },
  { name: "tests", open: "tests-list", via: "profile" },
  { name: "edit", open: "edit", via: "profile" },
  { name: "gpa", open: "gpa", via: "grades" },
  { name: "transcript", open: "transcript", via: "grades" },
  { name: "plan", open: "plan", via: "study" },
  { name: "settings", open: "settings" },
  { name: "notifications", open: "notifications" },
  { name: "payment", open: "payment" },
  { name: "certificates", open: "certificates", via: "profile" },
  { name: "blink", hash: "blink" },
];

const WEB_TABS = [
  "",
  "schedule",
  "plan",
  "grades",
  "transcript",
  "assignments",
  "testing",
  "certificates",
  "payment",
  "settings",
];

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(350);
}

/** Горизонтальная прокрутка страницы и наложение подписей острова. */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1)
      problems.push(`гориз. прокрутка ${de.scrollWidth}>${de.clientWidth}`);
    const labels = [
      ...document.querySelectorAll<HTMLElement>("[data-island-label]"),
    ].filter((el) => el.offsetParent);
    labels.forEach((el, i) => {
      if (el.scrollWidth > el.clientWidth + 1)
        problems.push(`подпись обрезана: ${el.textContent}`);
      const next = labels[i + 1];
      if (
        next &&
        el.getBoundingClientRect().right >
          next.getBoundingClientRect().left + 0.5
      )
        problems.push(`подписи наложились: ${el.textContent}`);
    });
    return problems;
  });
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  let bad = 0;
  const report = (where: string, problems: string[]) => {
    if (!problems.length) return;
    bad += problems.length;
    console.log(`${where}: ${problems.join("; ")}`);
  };

  for (const locale of locales) {
    const cookies = [
      { name: "blk_locale", value: locale, url: base },
    ];
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        colorScheme: "dark",
        // Демо-студент на платной основе не нужен: «Оплата» открывается всем
      });
      await context.addCookies(cookies);
      await context.addInitScript(() =>
        sessionStorage.setItem("blk:intro-seen", "1"),
      );
      const page = await context.newPage();
      for (const s of MOBILE) {
        await page.goto("about:blank");
        await page.goto(`${base}/m/student${s.hash ? `#${s.hash}` : ""}`);
        await settle(page);
        if (s.via) await page.locator(`[data-open="${s.via}"]`).first().click();
        if (s.open) {
          const button = page.locator(`[data-open="${s.open}"]`).first();
          if (!(await button.count())) {
            console.log(`нет входа: ${s.name}`);
            continue;
          }
          await button.click();
          await settle(page);
        }
        report(`${locale} ${width} ${s.name}`, await layoutProblems(page));
        if (!overflowOnly)
          await page.screenshot({
            path: join(OUT, `m-${s.name}-${width}-${locale}.png`),
            fullPage: s.name !== "home",
          });
      }
      await context.close();
    }
    for (const width of webWidths) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme: "dark",
      });
      await context.addCookies(cookies);
      const page = await context.newPage();
      for (const tab of WEB_TABS) {
        await page.goto("about:blank");
        await page.goto(`${base}/student${tab ? `#${tab}` : ""}`);
        await settle(page);
        report(`${locale} web ${width} ${tab}`, await layoutProblems(page));
        if (!overflowOnly)
          await page.screenshot({
            path: join(OUT, `web-${tab || "overview"}-${width}-${locale}.png`),
            fullPage: true,
          });
      }
      await context.close();
    }
  }
  await browser.close();
  console.log(bad ? `проблем: ${bad}` : "вёрстка в порядке");
}

void main();
