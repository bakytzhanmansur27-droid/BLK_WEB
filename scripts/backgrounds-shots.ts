/**
 * Снимки фонов кабинета студента (headless, демо-данные). Сервер — сборка без
 * Supabase:
 *
 *   NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY= npx next build
 *   npx next start -p 3210 -H 127.0.0.1
 *   npx tsx scripts/backgrounds-shots.ts --base http://127.0.0.1:3210
 *
 * Пишет:
 *   docs/backgrounds-grid.png — Главная мобилки (390) на всех фонах одной сеткой
 *   docs/backgrounds/*.jpg   — Главная, Расписание, Blink на 4 фонах (самый
 *                              светлый, самый пёстрый, неон, природа) в 390 и
 *                              1440, экран «Фоны» мобилки и веба
 * --only grid|screens — одна часть. Выбор фона — кеш blk:background (в демо
 * DataApi читает его же).
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import {
  BACKGROUND_STORAGE_KEY,
  BACKGROUNDS,
  defaultDim,
  BLUR_DEFAULT,
  type Background,
} from "../lib/backgrounds";
import { BACKGROUND_FILES } from "../lib/backgrounds-data";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://127.0.0.1:3210");
const only = opt("only", "");
const DOCS = join(__dirname, "..", "docs");
const OUT = join(DOCS, "backgrounds");

const prefsOf = (b: Background) => ({
  backgroundId: b.id,
  blur: BLUR_DEFAULT,
  dim: defaultDim(b),
});

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  // Полная картинка проявилась (или фона нет)
  await page
    .waitForFunction(
      () =>
        !document.querySelector(".g-bg:not(.g-bg-preview)") ||
        document.querySelector(
          '.g-bg:not(.g-bg-preview) .g-bg-full[data-loaded="true"]',
        ),
      null,
      { timeout: 8000 },
    )
    .catch(() => {});
  await page.waitForTimeout(400);
}

async function mobileContext(browser: Browser, prefs: unknown) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  await context.addCookies([{ name: "blk_locale", value: "ru", url: base }]);
  await context.addInitScript(
    ([key, value]) => {
      sessionStorage.setItem("blk:intro-seen", "1");
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    },
    [BACKGROUND_STORAGE_KEY, prefs ? JSON.stringify(prefs) : ""] as const,
  );
  return context;
}

async function webContext(browser: Browser, prefs: unknown) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
  });
  await context.addCookies([{ name: "blk_locale", value: "ru", url: base }]);
  await context.addInitScript(
    ([key, value]) => {
      sessionStorage.setItem("blk:intro-seen", "1");
      if (value) localStorage.setItem(key, value);
    },
    [BACKGROUND_STORAGE_KEY, prefs ? JSON.stringify(prefs) : ""] as const,
  );
  return context;
}

async function grid(browser: Browser) {
  const W = 390;
  const H = 844;
  const cols = 8;
  const tiles: { input: Buffer; left: number; top: number }[] = [];
  const LABEL = 28;
  for (const [i, b] of BACKGROUNDS.entries()) {
    const context = await mobileContext(browser, prefsOf(b));
    const page = await context.newPage();
    await page.goto(`${base}/m/student`);
    await settle(page);
    const shot = await page.screenshot();
    await context.close();
    const img = await sharp(shot).resize(W, H).png().toBuffer();
    const label = Buffer.from(
      `<svg width="${W}" height="${LABEL}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#000"/><text x="8" y="20" fill="#fff" font-family="Arial" font-size="16">${b.id} · ${b.name.ru} · dim ${defaultDim(b)}%</text></svg>`,
    );
    const left = (i % cols) * W;
    const top = Math.floor(i / cols) * (H + LABEL);
    tiles.push({ input: label, left, top });
    tiles.push({ input: img, left, top: top + LABEL });
    console.log(`сетка: ${b.id}`);
  }
  const rows = Math.ceil(BACKGROUNDS.length / cols);
  await sharp({
    create: {
      width: W * cols,
      height: rows * (H + LABEL),
      channels: 3,
      background: "#222",
    },
  })
    .composite(tiles)
    .png({ compressionLevel: 9, palette: true, quality: 90 })
    .toFile(join(DOCS, "backgrounds-grid.png"));
}

/** Самый светлый, самый пёстрый (по сетке — разброс цвета), неон, природа. */
async function picks(): Promise<Background[]> {
  const lightest = [...BACKGROUND_FILES].sort((a, b) => b.luma - a.luma)[0].id;
  let busiest = { id: "", score: -1 };
  for (const f of BACKGROUND_FILES) {
    const stats = await sharp(join("public", f.thumb)).stats();
    const score = stats.channels.slice(0, 3).reduce((s, c) => s + c.stdev, 0);
    if (score > busiest.score && f.id !== lightest)
      busiest = { id: f.id, score };
  }
  const ids = [lightest, busiest.id, "0894", "0911"];
  return [...new Set(ids)].map((id) => BACKGROUNDS.find((b) => b.id === id)!);
}

async function screens(browser: Browser) {
  mkdirSync(OUT, { recursive: true });
  const save = async (page: Page, name: string, fullPage = false) => {
    const png = await page.screenshot({ fullPage });
    await sharp(png)
      .jpeg({ quality: 78 })
      .toFile(join(OUT, `${name}.jpg`));
    console.log(name);
  };
  for (const b of await picks()) {
    const prefs = prefsOf(b);
    let context = await mobileContext(browser, prefs);
    let page = await context.newPage();
    for (const [name, hash] of [
      ["home", ""],
      ["schedule", "schedule"],
      ["blink", "blink"],
    ]) {
      await page.goto("about:blank");
      await page.goto(`${base}/m/student${hash ? `#${hash}` : ""}`);
      await settle(page);
      await save(page, `m-${name}-390-${b.id}`);
    }
    await context.close();

    context = await webContext(browser, prefs);
    page = await context.newPage();
    for (const [name, hash] of [
      ["home", ""],
      ["schedule", "schedule"],
      ["blink", "blink"],
    ]) {
      await page.goto("about:blank");
      await page.goto(`${base}/student${hash ? `#${hash}` : ""}`);
      await settle(page);
      await save(page, `web-${name}-1440-${b.id}`);
    }
    await context.close();
  }

  // Экран «Фоны»: мобилка (Настройки из острова) и веб (#settings)
  const chosen = BACKGROUNDS.find((b) => b.id === "0911")!;
  let context = await mobileContext(browser, prefsOf(chosen));
  let page = await context.newPage();
  await page.goto(`${base}/m/student`);
  await settle(page);
  await page.locator('[data-open="settings"]').first().click();
  await settle(page);
  const mobileSection = page
    .getByRole("button", { name: "Фоны" })
    .filter({ visible: true })
    .first();
  if ((await mobileSection.getAttribute("aria-expanded")) !== "true")
    await mobileSection.click();
  await settle(page);
  await save(page, "m-settings-backgrounds-390", true);
  await context.close();

  context = await webContext(browser, prefsOf(chosen));
  page = await context.newPage();
  await page.goto(`${base}/student#settings`);
  await settle(page);
  const webSection = page
    .getByRole("button", { name: "Фоны" })
    .filter({ visible: true })
    .first();
  if ((await webSection.getAttribute("aria-expanded")) !== "true")
    await webSection.click();
  await settle(page);
  await webSection.scrollIntoViewIfNeeded();
  await save(page, "web-settings-backgrounds-1440", true);
  await context.close();

  // Без фона — вид прежний
  context = await mobileContext(browser, null);
  page = await context.newPage();
  await page.goto(`${base}/m/student`);
  await settle(page);
  await save(page, "m-home-390-none");
  await context.close();
}

async function main() {
  // Полный Chromium: headless shell не размывает текст под backdrop-filter
  const browser = await chromium.launch({ channel: "chromium" });
  if (only !== "screens") await grid(browser);
  if (only !== "grid") await screens(browser);
  await browser.close();
}

void main();
