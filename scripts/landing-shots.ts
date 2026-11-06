/**
 * Лендинг в headless Chromium: снимки разделов и проверка вёрстки. Сервер
 * поднимается отдельно (next start собранной копии).
 *
 *   npx tsx scripts/landing-shots.ts --base http://127.0.0.1:3210
 *   --overflow — без файлов: горизонтальная прокрутка на всех ширинах и языках,
 *        вылезающие за экран и обрезанные по ширине элементы, порядок заголовков
 *   --full — ещё снимок всей страницы
 *   --report — hero на 1920/1440/1280/1024/390, «Три роли» на 1440/390 по вкладкам,
 *        вкладки окна hero на 1440
 *   --out <папка> — куда писать (по умолчанию docs/design/screens/landing)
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
const OUT = opt("out", join(__dirname, "..", "docs", "design", "screens", "landing"));
const WIDTHS = [360, 390, 430, 768, 1024, 1440];
const PAGES = [
  ["ru", "/"],
  ["kk", "/kk"],
  ["en", "/en"],
];

/** Прокрутка до конца: срабатывают появления разделов. */
async function scrollThrough(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= height; y += 500) {
    await page.evaluate((v) => window.scrollTo({ top: v, behavior: "instant" }), y);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(350);
}

/** Что вылезает за край экрана и какие заголовки идут не по порядку. */
const audit = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll<HTMLElement>("[data-landing] *")]
      .filter((el) => {
        if (el.closest("svg, details:not([open])") || !el.offsetParent)
          return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > width + 1 || r.left < -1);
      })
      .slice(0, 5)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`);
    const levels = [...document.querySelectorAll("h1,h2,h3")].map((h) =>
      Number(h.tagName[1]),
    );
    const skips = levels.filter((l, i) => i > 0 && l > levels[i - 1] + 1).length;
    return {
      scroll: document.documentElement.scrollWidth,
      inner: width,
      wide,
      skips,
      h1: levels.filter((l) => l === 1).length,
    };
  });

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  let bad = 0;
  if (args.includes("--overflow")) {
    for (const [lang, path] of PAGES)
      for (const width of WIDTHS) {
        const page = await browser.newPage({
          viewport: { width, height: 800 },
          isMobile: width < 768,
          hasTouch: width < 768,
        });
        await page.goto(base + path);
        await scrollThrough(page);
        const a = await audit(page);
        const ok =
          a.scroll <= a.inner && !a.wide.length && !a.skips && a.h1 === 1;
        if (!ok) bad++;
        console.log(`${ok ? "ok  " : "FAIL"} ${lang} ${width}`, ok ? "" : a);
        await page.close();
      }
    await browser.close();
    if (bad) process.exit(1);
    return;
  }
  if (args.includes("--report")) {
    for (const width of [1920, 1440, 1280, 1024, 390]) {
      const mobile = width < 768;
      const page = await browser.newPage({
        viewport: { width, height: mobile ? 844 : 900 },
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: mobile ? 2 : 1,
      });
      await page.goto(base, { waitUntil: "networkidle" });
      await page.locator("section:has(h1)").screenshot({
        path: join(OUT, `report-hero-${width}.png`),
        style: "header{visibility:hidden}",
      });
      if (width === 1440) {
        const window = page.locator("[data-hero-art] [role=group]");
        for (const [i, name] of ["overview", "schedule", "grades"].entries()) {
          await window.getByRole("tab").nth(i).click();
          await page.mouse.move(0, 0);
          await page.waitForTimeout(250);
          await window.screenshot({
            path: join(OUT, `report-window-${name}-1440.png`),
          });
        }
      }
      if (width === 1440 || width === 390) {
        const roles = page.locator("#roles");
        await roles.scrollIntoViewIfNeeded();
        await page.waitForTimeout(450);
        for (const [i, name] of ["student", "teacher", "admin"].entries()) {
          await page.getByRole("tab").nth(i).click();
          await page.waitForTimeout(150);
          await roles.screenshot({
            path: join(OUT, `report-roles-${name}-${width}.png`),
            style: "header{visibility:hidden}",
          });
        }
      }
      await page.close();
    }
    await browser.close();
    return;
  }
  const shots: [string, string][] = [
    ["hero", "section:has(h1)"],
    ["unique", "#unique"],
    ["roles", "#roles"],
    ["brand", "#brand"],
    ["founder", "#founder"],
  ];
  for (const [name, width] of [
    ["desktop", 1440],
    ["mobile", 390],
  ] as const) {
    for (const [lang, path] of args.includes("--all") ? PAGES : PAGES.slice(0, 1)) {
      const page = await browser.newPage({
        viewport: { width, height: name === "mobile" ? 844 : 900 },
        isMobile: name === "mobile",
        hasTouch: name === "mobile",
        deviceScaleFactor: name === "mobile" ? 2 : 1,
      });
      await page.goto(base + path, { waitUntil: "networkidle" });
      await scrollThrough(page);
      for (const [shot, selector] of shots) {
        const section = page.locator(selector).first();
        await section.scrollIntoViewIfNeeded();
        await page.waitForTimeout(450);
        await section.screenshot({
          path: join(OUT, `${shot}-${name}-${lang}.png`),
          style: "header{visibility:hidden}",
        });
      }
      if (args.includes("--full"))
        await page.screenshot({
          path: join(OUT, `full-${name}-${lang}.png`),
          fullPage: true,
        });
      await page.close();
    }
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
