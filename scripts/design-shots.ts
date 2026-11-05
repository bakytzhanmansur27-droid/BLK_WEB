/**
 * Скриншоты кабинетов студента на демо-данных (docs/design/screens/).
 * Сервер поднимается отдельно: next start собранной без Supabase копии.
 *
 *   npx tsx scripts/design-shots.ts --base http://127.0.0.1:3210 --label after
 *   --widths 360,390,430 --locales ru,kk,en --web 1440
 *   --states — Главная: длинные названия, нет пар, нет данных; лёгкий режим,
 *        другой акцент учреждения
 *   --island — остров на --widths и --locales: снимки и замер (QR по центру,
 *        подписи на одной линии, без наложений)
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
    if (labels.length) {
      const boxes = labels.map((el) => el.getBoundingClientRect());
      if (new Set(boxes.map((b) => b.bottom.toFixed(1))).size > 1)
        problems.push(
          `подписи не на одной линии: ${boxes.map((b) => b.bottom).join(", ")}`,
        );
      boxes.forEach((box, i) => {
        const next = boxes[i + 1];
        if (next && box.right > next.left - 3)
          problems.push(
            `подписи слишком близко: ${labels[i].textContent} — ${labels[i + 1].textContent}, зазор ${(next.left - box.right).toFixed(1)}`,
          );
      });
      const island = labels[0].closest(".g-island")!.getBoundingClientRect();
      const qr = document.querySelector(".g-island-qr-face");
      const face = qr!.getBoundingClientRect();
      const shift = face.left + face.width / 2 - (island.left + island.width / 2);
      if (Math.abs(shift) > 0.5)
        problems.push(`QR не по центру: сдвиг ${shift.toFixed(1)} px`);
      if (boxes[boxes.length - 1].right > island.right || boxes[0].left < island.left)
        problems.push("подпись выходит за остров");
    }
    return problems;
  });
}

type Demo = {
  students: { name: string; id: string }[];
  subjects: { name: string }[];
  lessons: unknown[];
  assignments: unknown[];
  grades: unknown[];
  institution?: { accent: string };
};

/** Правка демо-базы (localStorage) перед показом. */
const STATES: Record<string, (d: Demo) => void> = {
  long: (d) => {
    for (const st of d.students)
      st.name = "Қасымжомарт-Тоқаевич Нұрсұлтанбекұлы Әбдірахманов";
    for (const sub of d.subjects)
      sub.name =
        "Ақпараттық-коммуникациялық технологиялар және бағдарламалық қамтамасыз ету";
  },
  empty: (d) => {
    d.lessons = [];
    d.assignments = [];
    d.grades = [];
  },
  lilac: (d) => {
    if (d.institution) d.institution.accent = "lilac";
  },
};

async function shootStates(page: Page, name: string, locale: string) {
  await page.goto(`${base}/m/student`);
  await settle(page);
  const edit = STATES[name];
  if (edit) {
    await page.evaluate(
      ([fn]) => {
        const data = JSON.parse(localStorage.getItem("blk:data") ?? "{}");
        const db = data.db ?? data;
        new Function("d", `(${fn})(d)`)(db);
        localStorage.setItem("blk:data", JSON.stringify(data));
      },
      [edit.toString()],
    );
    await page.reload();
    await settle(page);
  }
  console.log(name, await layoutProblems(page));
  await page.screenshot({
    path: join(OUT, `state-${name}-${locale}.png`),
  });
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  // Полный Chromium: headless shell не размывает текст под backdrop-filter
  const browser = await chromium.launch({ channel: "chromium" });
  if (args.includes("--island")) {
    let wrong = 0;
    for (const locale of locales)
      for (const width of widths) {
        const context = await browser.newContext({
          viewport: { width, height: 844 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
        });
        await context.addCookies([
          { name: "blk_locale", value: locale, url: base },
        ]);
        await context.addInitScript(`sessionStorage.setItem("blk:intro-seen","1")`);
        const page = await context.newPage();
        await page.goto(`${base}/m/student`);
        await settle(page);
        const problems = await layoutProblems(page);
        wrong += problems.length;
        console.log(`${locale} ${width}: ${problems.join("; ") || "ok"}`);
        const nav = await page.getByRole("navigation").boundingBox();
        await page.screenshot({
          path: join(OUT, `island-${width}-${locale}.png`),
          clip: { x: 0, y: nav!.y - 8, width, height: nav!.height + 16 },
        });
        await context.close();
      }
    await browser.close();
    console.log(wrong ? `проблем: ${wrong}` : "остров в порядке");
    return;
  }
  if (args.includes("--states")) {
    for (const [name, reducedMotion] of [
      ["long", "no-preference"],
      ["empty", "no-preference"],
      ["lilac", "no-preference"],
      ["lite", "reduce"],
    ] as const) {
      const context = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        reducedMotion,
      });
      await context.addCookies([
        { name: "blk_locale", value: "kk", url: base },
      ]);
      await context.addInitScript(() =>
        sessionStorage.setItem("blk:intro-seen", "1"),
      );
      await shootStates(await context.newPage(), name, "kk");
      await context.close();
    }
    await browser.close();
    return;
  }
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
