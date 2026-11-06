/**
 * Время холодного старта кабинета с заставкой: от начала навигации (нажатие на
 * иконку PWA без времени запуска браузера) до первого кадра заставки и до
 * готового кабинета (заставка ушла). Телефон 390×844, CPU ×4, медленный 4G,
 * пустой кеш; демо-сервер поднимается отдельно.
 *
 *   npx tsx scripts/perf/intro-timing.ts --base http://127.0.0.1:3210 --label after
 *   --runs 5 --pages /m/student,/m/teacher --frames docs/design/screens/splash
 *
 * Итог — docs/perf/intro-<label>.json. --frames — кадры заставки (не в git).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://127.0.0.1:3210");
const label = opt("label", "current");
const runs = Number(opt("runs", "5"));
const pages = opt("pages", "/m/student,/m/teacher").split(",");
const frames = opt("frames", "");
const FRAME_MS = [350, 800, 1300];

const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function main() {
  const browser = await chromium.launch({ channel: "chromium" });
  const result: Record<string, unknown> = {};
  for (const path of pages) {
    const first: number[] = [];
    const ready: number[] = [];
    for (let i = 0; i < runs; i++) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        colorScheme: "dark",
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: (1.6 * 1024 * 1024) / 8,
        uploadThroughput: (750 * 1024) / 8,
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.addInitScript(() => {
        // На 2G/3G заставка пропускается: замер не должен зависеть от оценки сети
        Object.defineProperty(navigator, "connection", {
          value: { effectiveType: "4g" },
        });
        const w = window as unknown as Record<string, number>;
        // Заставка ушла: снят атрибут, который поставил boot-скрипт
        new MutationObserver(() => {
          const html = document.documentElement;
          if (html.hasAttribute("data-blk-intro")) w.__seen = 1;
          else if (w.__seen && !w.__gone) w.__gone = performance.now();
        }).observe(document, {
          attributes: true,
          subtree: true,
          attributeFilter: ["data-blk-intro"],
        });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            if (e.name === "first-paint") w.__paint = e.startTime;
        }).observe({ type: "paint", buffered: true });
      });
      await page.goto(`${base}${path}`, { waitUntil: "commit" });
      if (frames && i === 0) {
        mkdirSync(frames, { recursive: true });
        const name = path.replace(/\W+/g, "-");
        for (const at of FRAME_MS) {
          await page.waitForFunction(
            (ms) => performance.now() >= ms + 400,
            at,
            { polling: 40 },
          );
          await page.screenshot({
            path: join(frames, `${label}${name}-${at}.png`),
          });
        }
      }
      await page.waitForFunction(
        () => (window as unknown as { __gone?: number }).__gone,
        undefined,
        { timeout: 60_000 },
      );
      const t = await page.evaluate(() => {
        const w = window as unknown as { __paint: number; __gone: number };
        return { paint: w.__paint, gone: w.__gone };
      });
      first.push(t.paint);
      ready.push(t.gone);
      await context.close();
    }
    result[path] = {
      firstFrameMs: Math.round(median(first)),
      readyMs: Math.round(median(ready)),
      firstFrameAll: first.map(Math.round),
      readyAll: ready.map(Math.round),
    };
    console.log(path, JSON.stringify(result[path]));
  }
  await browser.close();
  writeFileSync(
    join(__dirname, "..", "..", "docs", "perf", `intro-${label}.json`),
    `${JSON.stringify({ runs, cpu: 4, network: "150ms 1.6Mbit", result }, null, 2)}\n`,
  );
}

void main();
