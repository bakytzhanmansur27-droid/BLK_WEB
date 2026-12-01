/**
 * Снимки кабинета студента: ровные рамки и чёткая шапка (headless, демо).
 * Сервер — сборка без Supabase на :3210 (как scripts/backgrounds-shots.ts).
 *
 *   npx tsx scripts/student-polish-shots.ts --base http://127.0.0.1:3210 [--label after]
 *
 * docs/student-polish/<label>/:
 *   m-<экран>-<ширина>-<фон>.jpg — Главная, Расписание, Оценки, Blink; «Без
 *     фона» и два ярких фона (0898 — неон, 0902 — сакура) в 390 × 844 и
 *     375 × 667 (iPhone SE)
 *   rim-<фон>-b<размытие>-d<затемнение>.png — Главная крупно при размытии
 *     0 / 6 / 30 и затемнении минимум / максимум
 *   head-<ширина>-<язык>.png — шапка Главной 360 / 390 / 430 / 375 на
 *     ru / kk / en с длинным именем (не наезжает на чип GPA)
 *   web-<экран>-1440-<фон>.jpg — веб: Обзор и Расписание
 * Плюс проверка: имя и GPA не пересекаются, горизонтальной прокрутки нет.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import {
  BACKGROUND_STORAGE_KEY,
  backgroundById,
  DIM_MAX,
} from "../lib/backgrounds";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://127.0.0.1:3210");
const OUT = join(
  __dirname,
  "..",
  "docs",
  "student-polish",
  opt("label", "after"),
);
const BRIGHT = ["0898", "0902"];
const LONG_NAME = "Қасымжомарт-Тоқаевич Нұрсұлтанбекұлы Әбдірахманов";

type Prefs = { backgroundId: string; blur: number; dim: number } | null;
const prefsOf = (id: string, blur = 6, dim?: number): Prefs => {
  const b = backgroundById(id)!;
  return { backgroundId: id, blur, dim: dim ?? Math.max(35, b.minDim) };
};

async function context(
  browser: Browser,
  size: { width: number; height: number },
  prefs: Prefs,
  locale = "ru",
  mobile = true,
) {
  const ctx = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 2,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: "dark",
  });
  await ctx.addCookies([{ name: "blk_locale", value: locale, url: base }]);
  await ctx.addInitScript(
    ([key, value]) => {
      sessionStorage.setItem("blk:intro-seen", "1");
      if (value) localStorage.setItem(key, value);
    },
    [BACKGROUND_STORAGE_KEY, prefs ? JSON.stringify(prefs) : ""] as const,
  );
  return ctx;
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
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

const jpg = (png: Buffer, file: string) =>
  sharp(png).jpeg({ quality: 80 }).toFile(join(OUT, file));

/** Имя и чип GPA шапки Главной не пересекаются, прокрутки вбок нет. */
async function headerProblems(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1)
      out.push(`гориз. прокрутка ${de.scrollWidth}>${de.clientWidth}`);
    const name = document.querySelector<HTMLElement>(
      "header .truncate.text-lg",
    );
    const gpa = document.querySelector<HTMLElement>(
      'header button[aria-label^="GPA"]',
    );
    if (name && gpa) {
      const a = name.getBoundingClientRect();
      const b = gpa.getBoundingClientRect();
      if (a.right > b.left)
        out.push(
          `имя наезжает на GPA: ${a.right.toFixed(1)} > ${b.left.toFixed(1)}`,
        );
    }
    return out;
  });
}

/**
 * Текст шапки — без слоя-фильтра: у самого текста и всех предков нет filter,
 * backdrop-filter, mask, transform, opacity < 1, will-change (иначе WebKit
 * рисует его в отдельном слое и он выглядит мутным).
 */
async function textLayerProblems(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (!el.getClientRects().length) continue;
      for (
        let n: HTMLElement | null = el;
        n && n !== document.body;
        n = n.parentElement
      ) {
        const c = getComputedStyle(n);
        const bad = [
          c.filter !== "none" && `filter ${c.filter}`,
          (c.backdropFilter || "none") !== "none" &&
            `backdrop ${c.backdropFilter}`,
          (c.maskImage || "none") !== "none" && "mask",
          c.transform !== "none" && `transform ${c.transform}`,
          Number(c.opacity) < 1 && `opacity ${c.opacity}`,
          c.willChange !== "auto" && `will-change ${c.willChange}`,
        ].filter(Boolean);
        // Подложка псевдоэлементом под текстом (.g-header::before)
        const before = getComputedStyle(n, "::before");
        if (before.content !== "none") {
          if ((before.backdropFilter || "none") !== "none")
            bad.push(`::before backdrop ${before.backdropFilter}`);
          if ((before.maskImage || "none") !== "none")
            bad.push("::before mask");
        }
        if (bad.length)
          out.push(
            `${el.textContent?.trim().slice(0, 20)} ← ${n.tagName.toLowerCase()}.${String(n.className).slice(0, 40)}: ${bad.join(", ")}`,
          );
      }
    }
    return out;
  }, selector);
}

/** Текст шапок: Главная, внутренние экраны, Blink, веб. */
const HEADER_TEXT =
  "header .truncate, header h1, .g-header h1, [data-blink-header-text] *";

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "chromium" });
  let problems = 0;

  // 1. Экраны: Без фона и два ярких, 390 × 844 и 375 × 667
  for (const size of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
  ])
    for (const bg of [null, ...BRIGHT]) {
      const ctx = await context(browser, size, bg ? prefsOf(bg) : null);
      const page = await ctx.newPage();
      for (const [name, hash] of [
        ["home", ""],
        ["schedule", "schedule"],
        ["grades", "grades"],
        ["blink", "blink"],
      ]) {
        await page.goto("about:blank");
        await page.goto(`${base}/m/student${hash ? `#${hash}` : ""}`);
        await settle(page);
        const layers = await textLayerProblems(page, HEADER_TEXT);
        if (layers.length) {
          problems += layers.length;
          console.log(
            `${name} ${size.width} ${bg ?? "none"}: ${[...new Set(layers)].join("; ")}`,
          );
        }
        await jpg(
          await page.screenshot(),
          `m-${name}-${size.width}x${size.height}-${bg ?? "none"}.jpg`,
        );
      }
      await ctx.close();
    }

  // 2. Рамки: размытие 0 / 6 / 30, затемнение минимум / максимум
  for (const bg of BRIGHT) {
    const b = backgroundById(bg)!;
    for (const blur of [0, 6, 30])
      for (const dim of [b.minDim, DIM_MAX]) {
        const ctx = await context(
          browser,
          { width: 390, height: 844 },
          prefsOf(bg, blur, dim),
        );
        const page = await ctx.newPage();
        await page.goto(`${base}/m/student`);
        await settle(page);
        await page.screenshot({
          path: join(OUT, `rim-${bg}-b${blur}-d${dim}.png`),
          clip: { x: 0, y: 0, width: 390, height: 720 },
        });
        await ctx.close();
      }
  }

  // 3. Шапка: ширины и языки, длинное имя
  for (const locale of ["ru", "kk", "en"])
    for (const size of [
      { width: 360, height: 780 },
      { width: 375, height: 667 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
    ]) {
      const ctx = await context(browser, size, prefsOf("0898"), locale);
      const page = await ctx.newPage();
      await page.goto(`${base}/m/student`);
      await settle(page);
      await page.evaluate((name) => {
        const raw = localStorage.getItem("blk:data") ?? "{}";
        const data = JSON.parse(raw);
        const db = data.db ?? data;
        for (const s of db.students ?? []) s.name = name;
        localStorage.setItem("blk:data", JSON.stringify(data));
      }, LONG_NAME);
      await page.reload();
      await settle(page);
      const found = await headerProblems(page);
      if (found.length) {
        problems += found.length;
        console.log(`${locale} ${size.width}: ${found.join("; ")}`);
      }
      await page.screenshot({
        path: join(OUT, `head-${size.width}-${locale}.png`),
        clip: { x: 0, y: 0, width: size.width, height: 110 },
      });
      await ctx.close();
    }

  // 5. Blink: ответ, затем «клавиатура» (фокус + область просмотра ниже на
  // 290 px, как iOS): поле в видимой области, последний ответ над панелью
  for (const size of [
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ])
    for (const bg of [null, BRIGHT[0]]) {
      const ctx = await context(browser, size, bg ? prefsOf(bg) : null);
      const page = await ctx.newPage();
      await page.goto(`${base}/m/student#blink`);
      await settle(page);
      const box = page.getByRole("textbox", { name: /Blink/ });
      for (const q of ["какие пары завтра", "мои оценки"]) {
        await box.fill(q);
        await box.press("Enter");
        await page
          .getByRole("button", { name: /Отправить/ })
          .click()
          .catch(() => {});
        await page.waitForTimeout(1500);
      }
      await box.blur();
      await page.waitForTimeout(400);
      const tag = `${size.width}x${size.height}-${bg ?? "none"}`;
      await jpg(await page.screenshot(), `m-blink-chat-${tag}.jpg`);
      await box.focus();
      await page.setViewportSize({
        width: size.width,
        height: size.height - 290,
      });
      await page.waitForTimeout(900);
      const kb = (await page.evaluate(
        `(() => {
          const root = document.querySelector("[data-blink-root]");
          const composer = document.querySelector(".g-composer").getBoundingClientRect();
          const field = document.querySelector("[data-blink-composer]").getBoundingClientRect();
          const scroll = document.querySelector("[data-blink-scroll]");
          scroll.scrollTop = scroll.scrollHeight;
          const content = scroll.firstElementChild;
          const last = content.lastElementChild.getBoundingClientRect();
          return { kb: root.hasAttribute("data-kb"), vh: innerHeight, fieldBottom: field.bottom, composerTop: composer.top, lastBottom: last.bottom, scrollBottom: scroll.getBoundingClientRect().bottom };
        })()`,
      )) as {
        kb: boolean;
        vh: number;
        fieldBottom: number;
        composerTop: number;
        lastBottom: number;
        scrollBottom: number;
      };
      const issues = [
        !kb.kb && "data-kb не выставлен",
        kb.fieldBottom > kb.vh + 0.5 &&
          `поле ниже видимой области (${kb.fieldBottom} > ${kb.vh})`,
        kb.lastBottom > kb.composerTop + 0.5 &&
          `последний ответ под панелью (${kb.lastBottom} > ${kb.composerTop})`,
      ].filter(Boolean);
      console.log(
        `blink ${tag} клавиатура: поле до ${Math.round(kb.fieldBottom)} из ${kb.vh}, ответ до ${Math.round(kb.lastBottom)}, панель с ${Math.round(kb.composerTop)}${issues.length ? ` — ${issues.join("; ")}` : " — ok"}`,
      );
      problems += issues.length;
      await jpg(await page.screenshot(), `m-blink-kb-${tag}.jpg`);
      await ctx.close();
    }

  // 4. Веб: Обзор и Расписание
  for (const bg of [null, BRIGHT[0]]) {
    const ctx = await context(
      browser,
      { width: 1440, height: 900 },
      bg ? prefsOf(bg) : null,
      "ru",
      false,
    );
    const page = await ctx.newPage();
    for (const [name, hash] of [
      ["overview", ""],
      ["schedule", "schedule"],
    ]) {
      await page.goto("about:blank");
      await page.goto(`${base}/student${hash ? `#${hash}` : ""}`);
      await settle(page);
      const layers = await textLayerProblems(page, "header h1, header p");
      if (layers.length) {
        problems += layers.length;
        console.log(
          `web ${name} ${bg ?? "none"}: ${[...new Set(layers)].join("; ")}`,
        );
      }
      await jpg(
        await page.screenshot(),
        `web-${name}-1440-${bg ?? "none"}.jpg`,
      );
    }
    await ctx.close();
  }

  await browser.close();
  console.log(
    problems ? `проблем: ${problems}` : "шапка и слои текста в порядке",
  );
}

void main();
