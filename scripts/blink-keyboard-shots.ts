/**
 * Чат Blink на iPhone (headless WebKit, эмуляция iPhone 15): клавиатура и
 * шапка. Настоящей клавиатуры в headless нет — её поведение повторяется
 * подменой visualViewport, как в iOS: видимая область сжимается на высоту
 * клавиатуры с панелью «стрелки / Готово», окно сдвинуто (offsetTop) и
 * scrollTo его не сбрасывает; второй вариант — innerHeight сжат вместе с
 * клавиатурой. Проверки:
 *   — низ поля ввода прилегает к верху клавиатуры (зазор ≤ 12 px);
 *   — data-kb включён (без отступа safe-area снизу);
 *   — у текста шапки и его предков нет filter / backdrop-filter / mask /
 *     opacity < 1, подложка под текстом — непрозрачная.
 * Сервер — next start собранной без Supabase копии:
 *
 *   npx tsx scripts/blink-keyboard-shots.ts --base http://127.0.0.1:3210
 *
 * Снимки — docs/design/screens/blink-keyboard/.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { devices, webkit, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const at = args.indexOf("--base");
const base = at >= 0 ? args[at + 1] : "http://127.0.0.1:3210";
const OUT = join(__dirname, "..", "docs", "design", "screens", "blink-keyboard");
/** Клавиатура iPhone с панелью «⌃ ⌄ Готово» (портрет, русская раскладка) */
const KEYBOARD = 336;
const MAX_GAP = 12;

type Mode = { name: string; offsetTop: number; innerShrinks: boolean };
const MODES: Mode[] = [
  { name: "offset-0", offsetTop: 0, innerShrinks: false },
  { name: "offset-shifted", offsetTop: 210, innerShrinks: false },
  { name: "inner-shrinks", offsetTop: 0, innerShrinks: true },
];

/** Открыть «клавиатуру»: подменить visualViewport (и innerHeight) и сообщить resize. */
async function openKeyboard(page: Page, mode: Mode) {
  await page.evaluate(
    ({ keyboard, offsetTop, innerShrinks }) => {
      const vv = window.visualViewport!;
      const full = window.innerHeight;
      const height = full - keyboard;
      Object.defineProperty(vv, "height", { configurable: true, get: () => height });
      Object.defineProperty(vv, "offsetTop", { configurable: true, get: () => offsetTop });
      if (innerShrinks)
        Object.defineProperty(window, "innerHeight", { configurable: true, get: () => height });
      // iOS: scrollTo не сдвигает видимую область — offsetTop остаётся
      window.scrollTo = () => {};
      (window as unknown as { __kb: { top: number } }).__kb = { top: offsetTop + height };
      vv.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("resize"));
    },
    { keyboard: KEYBOARD, ...mode },
  );
  await page.waitForTimeout(800);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await webkit.launch();
  const problems: string[] = [];
  for (const mode of MODES) {
    const context = await browser.newContext({ ...devices["iPhone 15"] });
    await context.addInitScript(() => sessionStorage.setItem("blk:intro-seen", "1"));
    // tsx (esbuild) оборачивает функции в __name — в странице его нет
    await context.addInitScript("window.__name = (f) => f");
    const page = await context.newPage();
    await page.goto(`${base}/m/student#blink`);
    const field = page.locator("[data-blink-composer] textarea").filter({ visible: true });
    await field.waitFor();
    await field.focus();
    await openKeyboard(page, mode);

    const m = await page.evaluate(() => {
      const composer = [...document.querySelectorAll<HTMLElement>("[data-blink-composer]")].find(
        (el) => el.offsetParent !== null,
      )!;
      const shell = composer.closest(".g-composer") as HTMLElement;
      const root = composer.closest("[class*='group/blink']") as HTMLElement;
      const kbTop = (window as unknown as { __kb: { top: number } }).__kb.top;
      // Координаты fixed-корня — от верха окна (layout viewport)
      return {
        gap: Math.round(kbTop - shell.getBoundingClientRect().bottom),
        dataKb: root?.hasAttribute("data-kb") ?? false,
        rootTop: Math.round(root.getBoundingClientRect().top),
        rootBottom: Math.round(root.getBoundingClientRect().bottom),
        kbTop,
        form: !!composer.closest("form"),
        inputMode: composer.querySelector("textarea")!.getAttribute("inputmode"),
      };
    });
    console.log(mode.name, JSON.stringify(m));
    if (m.gap > MAX_GAP || m.gap < -2)
      problems.push(`${mode.name}: зазор между полем и клавиатурой ${m.gap} px`);
    if (!m.dataKb) problems.push(`${mode.name}: data-kb не включён`);
    if (m.form) problems.push(`${mode.name}: поле внутри <form>`);
    // Видимая область и «клавиатура» на снимке: всё ниже kbTop — клавиатура
    await page.evaluate((top) => {
      const kb = document.createElement("div");
      kb.style.cssText = `position:fixed;left:0;right:0;top:${top}px;bottom:0;background:#3a3a3e;z-index:9999;color:#aaa;font:14px sans-serif;display:flex;align-items:flex-start;justify-content:center;padding-top:12px`;
      kb.textContent = "клавиатура (эмуляция)";
      document.body.appendChild(kb);
    }, m.kbTop);
    await page.screenshot({ path: join(OUT, `keyboard-${mode.name}.png`) });
    await context.close();
  }

  // Шапка: подложка под текстом непрозрачная, у текста и предков — без слоёв
  {
    const context = await browser.newContext({ ...devices["iPhone 15"] });
    await context.addInitScript(() => sessionStorage.setItem("blk:intro-seen", "1"));
    // tsx (esbuild) оборачивает функции в __name — в странице его нет
    await context.addInitScript("window.__name = (f) => f");
    const page = await context.newPage();
    await page.goto(`${base}/m/student#blink`);
    await page.locator("[data-blink-header-text]").filter({ visible: true }).waitFor();
    const header = await page.evaluate(() => {
      const text = [...document.querySelectorAll<HTMLElement>("[data-blink-header-text]")].find(
        (el) => el.offsetParent !== null,
      )!;
      const found: string[] = [];
      for (let el: HTMLElement | null = text; el && el !== document.body; el = el.parentElement) {
        const cs = getComputedStyle(el);
        const tag = el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : "");
        if (cs.filter !== "none") found.push(`${tag} filter ${cs.filter}`);
        const backdrop = cs.backdropFilter || (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter;
        if (backdrop && backdrop !== "none") found.push(`${tag} backdrop ${backdrop}`);
        if (cs.maskImage && cs.maskImage !== "none") found.push(`${tag} mask`);
        if (Number(cs.opacity) < 1) found.push(`${tag} opacity ${cs.opacity}`);
      }
      const bg = text.parentElement!.querySelector<HTMLElement>(".g-header-blink-bg")!;
      return { found, background: getComputedStyle(bg).backgroundImage };
    });
    console.log("header", JSON.stringify(header));
    if (header.found.length) problems.push(`шапка: ${header.found.join("; ")}`);
    if (!/rgb\(7, 7, 11\)/.test(header.background))
      problems.push(`шапка: подложка не сплошная — ${header.background}`);
    const box = await page.locator("[data-blink-header]").filter({ visible: true }).boundingBox();
    await page.screenshot({
      path: join(OUT, "header.png"),
      clip: { x: 0, y: 0, width: box!.width, height: box!.y + box!.height + 20 },
    });
    await context.close();
  }

  await browser.close();
  console.log(problems.length ? `Проблемы:\n${problems.join("\n")}` : "клавиатура и шапка в порядке");
  console.log(`Снимки — ${OUT}`);
  if (problems.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
