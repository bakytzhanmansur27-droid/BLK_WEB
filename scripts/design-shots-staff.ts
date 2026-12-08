/**
 * Скриншоты и проверки стекла у преподавателя, админа и служебных экранов на
 * демо-данных. Сервер поднимается отдельно: next start собранной без Supabase
 * копии. Пара к scripts/design-shots.ts (кабинеты студента).
 *
 *   npx tsx scripts/design-shots-staff.ts --base http://127.0.0.1:3210 --label staff
 *   --role teacher,teacher-m,admin,auth — разделы (по умолчанию все)
 *   --widths 1440 --mobile 390 --locales ru,kk,en
 *   --accents rose,lilac,sky,mint,sand,coral,gray,white,black — пресеты учреждения
 *   --only groups,payments — только экраны с такими именами
 *   --overflow — только проверки, без файлов
 *
 * На каждом экране: горизонтальная прокрутка, backdrop-filter ≤ 4, неон ≤ 2
 * (QR острова не считается), текст таблиц ≥ 13px, контраст текста таблиц ≥ 4,5.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const list = (name: string, fallback: string) =>
  opt(name, fallback).split(",").filter(Boolean);
const base = opt("base", "http://127.0.0.1:3210");
const label = opt("label", "staff");
const roles = list("role", "teacher,teacher-m,admin,auth");
const webWidths = list("widths", "1440").map(Number);
const mobileWidths = list("mobile", "390").map(Number);
const locales = list("locales", "ru");
const accents = list("accents", "rose");
const only = list("only", "");
const checkOnly = args.includes("--overflow");
const OUT = join(__dirname, "..", "docs", "design", "screens", label);

type Shot = { name: string; path: string; open?: string };

const TEACHER: Shot[] = [
  "",
  "#schedule",
  "#journal",
  "#gradebook",
  "#tests",
  "#assignments",
  "#reports",
  "#settings",
].map((hash) => ({
  name: `t-${hash.slice(1) || "overview"}`,
  path: `/teacher${hash}`,
}));

const TEACHER_MOBILE: Shot[] = [
  { name: "tm-today", path: "/m/teacher" },
  { name: "tm-journal", path: "/m/teacher", open: "journal" },
  { name: "tm-review", path: "/m/teacher", open: "review" },
  { name: "tm-schedule", path: "/m/teacher", open: "schedule" },
  { name: "tm-profile", path: "/m/teacher", open: "profile" },
  { name: "tm-notifications", path: "/m/teacher", open: "notifications" },
  { name: "tm-settings", path: "/m/teacher", open: "settings" },
];

const ADMIN: Shot[] = [
  "admin",
  "analytics",
  "students",
  "teachers",
  "specialties",
  "groups",
  "rooms",
  "curriculum",
  "schedule",
  "notifications",
  "certificates",
  "payments",
  "payments#debtors",
  "payments#plans",
  "institution",
  "institution#certificates",
  "institution#payment",
  "settings",
].map((p) => ({ name: `a-${p.replace("#", "-")}`, path: `/${p}` }));

const AUTH: Shot[] = [
  { name: "s-login", path: "/login" },
  { name: "s-accept", path: "/auth/accept" },
  { name: "s-link-error", path: "/auth/link-error?type=recovery&reason=expired" },
  { name: "s-mfa", path: "/auth/mfa" },
  { name: "s-change-password", path: "/auth/change-password" },
  { name: "s-maintenance", path: "/maintenance" },
  { name: "s-suspended", path: "/suspended" },
  { name: "s-404", path: "/no-such-page" },
];

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(300);
}

/** Ставит пресет акцента в демо-базе и перезагружает. */
async function setAccent(page: Page, accent: string) {
  await page.evaluate((id) => {
    const raw = localStorage.getItem("blk:data");
    if (!raw) return;
    const data = JSON.parse(raw);
    const db = data.db ?? data;
    if (db.institution) db.institution.accent = id;
    localStorage.setItem("blk:data", JSON.stringify(data));
    localStorage.removeItem("blk-accent");
  }, accent);
}

/** Проверки экрана в браузере: список нарушений. */
async function problems(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1)
      out.push(`гориз. прокрутка ${de.scrollWidth}>${de.clientWidth}`);
    const seen = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const all = [...document.querySelectorAll<HTMLElement>("body *")];
    const blurred = all.filter((el) => {
      const s = getComputedStyle(el);
      const f = s.backdropFilter || s.getPropertyValue("-webkit-backdrop-filter");
      return f && f !== "none" && seen(el);
    });
    if (blurred.length > 4) out.push(`backdrop-filter: ${blurred.length}`);
    const neon = [...document.querySelectorAll(".g-neon")].filter(seen);
    if (neon.length > 2) out.push(`неон: ${neon.length}`);

    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // Любой формат цвета (oklch, lab) — через canvas: rgba в пикселях
    const ctx = document.createElement("canvas").getContext("2d", {
      willReadFrequently: true,
    })!;
    const parse = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    // Наихудшая подложка плотного экрана: фон с пятном и белая заливка стекла
    const backdrop = lum([58, 46, 54]);
    const small = new Set<string>();
    const dim = new Set<string>();
    for (const cell of document.querySelectorAll<HTMLElement>(
      ".g-table th, .g-table td",
    )) {
      if (!seen(cell)) continue;
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent?.trim();
        const el = n.parentElement;
        if (!text || !el) continue;
        const s = getComputedStyle(el);
        const size = parseFloat(s.fontSize);
        if (size < 13) small.add(`${size}px «${text.slice(0, 20)}»`);
        const [r, g, b, a = 1] = parse(s.color);
        // Тёмный текст — на светлой плашке (аватар, основная кнопка)
        if (a < 0.6 || lum([r, g, b]) < 0.15) continue;
        const ratio = (lum([r, g, b]) + 0.05) / (backdrop + 0.05);
        if (ratio < 4.5) dim.add(`${ratio.toFixed(1)} «${text.slice(0, 20)}»`);
      }
    }
    if (small.size) out.push(`мелкий текст: ${[...small].slice(0, 3).join(", ")}`);
    if (dim.size) out.push(`контраст: ${[...dim].slice(0, 3).join(", ")}`);
    return out;
  });
}

let bad = 0;

async function run(
  browser: Browser,
  shots: Shot[],
  mobile: boolean,
  width: number,
  locale: string,
  accent: string,
) {
  const context = await browser.newContext({
    viewport: { width, height: mobile ? 844 : 900 },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: "dark",
  });
  await context.addCookies([{ name: "blk_locale", value: locale, url: base }]);
  // __name — помощник tsx в функциях, которые уходят в браузер
  await context.addInitScript(
    `window.__name=(f)=>f;try{sessionStorage.setItem("blk:intro-seen","1")}catch(e){}`,
  );
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Демо-база появляется после первой загрузки кабинета
  await page.goto(`${base}/teacher`);
  await settle(page);
  await setAccent(page, accent);
  for (const s of shots) {
    if (only.length && !only.includes(s.name)) continue;
    await page.goto("about:blank");
    await page.goto(`${base}${s.path}`);
    await settle(page);
    if (s.open) {
      await page.locator(`[data-open="${s.open}"]`).first().click();
      await settle(page);
    }
    const found = await problems(page);
    const where = `${locale} ${width} ${accent} ${s.name}`;
    if (found.length) {
      bad += found.length;
      console.log(`${where}: ${found.join("; ")}`);
    }
    if (!checkOnly)
      await page.screenshot({
        path: join(OUT, `${s.name}-${width}-${locale}-${accent}.png`),
        fullPage: !mobile,
      });
  }
  if (errors.length) {
    bad += errors.length;
    console.log(`ошибки страницы: ${errors.slice(0, 3).join(" | ")}`);
  }
  await context.close();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  // Полный Chromium: headless shell не размывает текст под backdrop-filter
  const browser = await chromium.launch({ channel: "chromium" });
  for (const locale of locales)
    for (const accent of accents) {
      for (const width of webWidths) {
        if (roles.includes("teacher"))
          await run(browser, TEACHER, false, width, locale, accent);
        if (roles.includes("admin"))
          await run(browser, ADMIN, false, width, locale, accent);
        if (roles.includes("auth"))
          await run(browser, AUTH, false, width, locale, accent);
      }
      for (const width of mobileWidths) {
        if (roles.includes("teacher-m"))
          await run(browser, TEACHER_MOBILE, true, width, locale, accent);
        if (roles.includes("admin"))
          await run(browser, ADMIN, true, width, locale, accent);
        if (roles.includes("auth"))
          await run(browser, AUTH, true, width, locale, accent);
      }
    }
  await browser.close();
  console.log(bad ? `проблем: ${bad}` : "всё в порядке");
}

void main();
