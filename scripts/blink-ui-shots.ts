/**
 * Снимки и проверки чата Blink на демо-данных (docs/design/screens/blink-ui/):
 * шапка (без эффектов на тексте), карточка пар с длинным ФИО и типом
 * занятия, подпись «Blink» у ответа-карточки, лента быстрых вопросов с
 * затуханием, блок кода не шире экрана. Только headless. Сервер — сборка без
 * Supabase (демо), поднимается отдельно:
 *
 *   npx tsx scripts/blink-ui-shots.ts --base http://localhost:3210 [--widths 360,390,430]
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices, webkit, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://localhost:3210");
const widths = opt("widths", "360,390,430").split(",").map(Number);
const OUT = join(__dirname, "..", "docs", "design", "screens", "blink-ui");

const now = Date.now();
const lesson = (id: string, slot: number, subject: string, type: string, teacher: string) => ({
  id,
  day: 4,
  slot,
  group: "CS-2401",
  subjectId: id,
  type,
  teacherId: "T-x",
  roomId: "2.2-205",
  subject,
  teacher,
  room: "2.2-205",
});
const CODE = [
  "Вот пример:",
  "",
  "```cpp",
  "#include <iostream>",
  "int main() { std::cout << \"Очень длинная строка вывода, которая не должна вылезать за ширину экрана на телефоне 390 px\" << std::endl; return 0; }",
  "```",
].join("\n");
const CHAT = {
  v: 1,
  messages: [
    { id: 0, at: now - 60_000, role: "user", text: "Пары завтра" },
    {
      id: 1,
      at: now - 59_000,
      role: "blink",
      answer: {
        text: "Завтра у тебя 2 пары.",
        card: {
          kind: "lessons",
          title: "Завтра, пт",
          who: "teacher",
          lessons: [
            lesson("a", 3, "Цифровые технологии", "Лабораторная", "Маматаева Д. У."),
            lesson("b", 4, "Цифровые технологии в профессиональной деятельности", "Лекция", "Абдыкадырова-Жумабекова Д. У."),
          ],
        },
      },
    },
    { id: 2, at: now - 30_000, role: "user", text: "Покажи пример кода" },
    { id: 3, at: now - 29_000, role: "blink", answer: { source: "ai", text: CODE } },
  ],
};

async function check(page: Page, tag: string, problems: string[]) {
  const r = await page.evaluate(() => {
    const vis = (el: Element) => (el as HTMLElement).offsetParent !== null;
    const h1 = [...document.querySelectorAll("header.g-header-blink h1")].find(vis);
    const effects: string[] = [];
    for (let el: Element | null = h1 ?? null; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.transform !== "none") effects.push("transform");
      if (cs.filter !== "none") effects.push("filter");
      if (cs.backdropFilter !== "none") effects.push("backdrop-filter");
      if ((cs.maskImage || "none") !== "none") effects.push("mask");
      if (Number(cs.opacity) < 1) effects.push("opacity");
      if (cs.willChange !== "auto") effects.push("will-change");
      if (cs.isolation === "isolate") effects.push("isolation");
      if (cs.animationName !== "none") effects.push("animation");
    }
    const code = [...document.querySelectorAll("[data-blink-code]")].find(vis) as HTMLElement | undefined;
    const pre = code?.querySelector("pre") as HTMLElement | undefined;
    const types = [...document.querySelectorAll("[data-lesson-type]")].filter(vis).map((e) => e.textContent);
    const teacherCut = [...document.querySelectorAll("[data-lesson-type]")]
      .filter(vis)
      .map((e) => e.parentElement!.nextElementSibling as HTMLElement)
      .some((e) => e.scrollWidth > e.clientWidth + 1 || /…/.test(e.textContent ?? ""));
    const chips = [...document.querySelectorAll("[data-blink-chips]")].find(vis) as HTMLElement | undefined;
    const labels = [...document.querySelectorAll("[data-blink-label]")].filter(vis).length;
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      effects,
      codeRight: code ? code.getBoundingClientRect().right : 0,
      preOverflow: pre ? pre.scrollWidth - pre.clientWidth : 0,
      vw: document.documentElement.clientWidth,
      types,
      teacherCut,
      fadeRight: chips?.dataset.fadeRight === "true",
      labels,
    };
  });
  const fail = (cond: boolean, what: string) => cond || problems.push(`${tag}: ${what}`);
  fail(r.overflow <= 1, `горизонтальная прокрутка ${r.overflow}px`);
  fail(r.effects.length === 0, `эффекты на предках заголовка: ${r.effects.join(", ")}`);
  fail(r.codeRight <= r.vw, `блок кода шире экрана (${r.codeRight} > ${r.vw})`);
  fail(r.preOverflow <= 1, `код прокручивается вбок (${r.preOverflow}px)`);
  fail(r.types.length === 2, `бейджи типа занятия: ${r.types.join(",")}`);
  fail(!r.teacherCut, "ФИО преподавателя обрезано");
  fail(r.fadeRight, "нет затухания справа у ленты быстрых вопросов");
  fail(r.labels >= 2, `подпись «Blink» у ответов: ${r.labels}`);
  return r;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const problems: string[] = [];
  for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]] as const) {
    const browser = await browserType.launch({ headless: true });
    for (const width of widths) {
      const context = await browser.newContext({
        ...devices["iPhone 13"],
        viewport: { width, height: 844 },
      });
      // tsx (esbuild keepNames) оборачивает функции в __name — в странице его нет
      await context.addInitScript("window.__name = (f) => f");
      await context.addInitScript((chat) => {
        sessionStorage.setItem("blk:intro-seen", "1");
        if (!sessionStorage.getItem("shots:seeded")) {
          sessionStorage.setItem("shots:seeded", "1");
          localStorage.setItem("blk:blink-chat:demo-student-ST-24002", JSON.stringify(chat));
        }
      }, CHAT);
      const page = await context.newPage();
      const tag = `${engine}-${width}`;
      try {
        await page.goto(`${base}/m/student#blink`);
        await page.locator("[data-blink-code]").filter({ visible: true }).waitFor({ timeout: 60_000 });
        await page.waitForTimeout(400);
        await check(page, tag, problems);
        await page.screenshot({ path: join(OUT, `${tag}-chat.png`), fullPage: true });
        await page.locator("header.g-header-blink").filter({ visible: true }).screenshot({ path: join(OUT, `${tag}-header.png`), scale: "device" });
        // Лента прокручена — затухание и слева
        await page.locator("[data-blink-chips]").filter({ visible: true }).evaluate((el) => el.scrollBy(60, 0));
        await page.waitForTimeout(200);
        const left = await page.locator("[data-blink-chips]").filter({ visible: true }).getAttribute("data-fade-left");
        if (left !== "true") problems.push(`${tag}: нет затухания слева после прокрутки`);
        await page.locator("[data-blink-chips]").filter({ visible: true }).screenshot({ path: join(OUT, `${tag}-chips-scrolled.png`) });
        console.log(`ok ${tag}`);
      } catch (e) {
        problems.push(`${tag}: ${(e as Error).message.split("\n")[0]}`);
        await page.screenshot({ path: join(OUT, `${tag}-error.png`) }).catch(() => {});
      }
      await context.close();
    }
    await browser.close();
  }
  console.log(`Снимки: ${OUT}`);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}

void main();
