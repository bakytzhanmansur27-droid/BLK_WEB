/**
 * Покадровая проверка переходов мобилки студента (fix/motion-jitter).
 * Нужен запущенный сервер E2E (staging):
 *
 *   npx tsx scripts/e2e/server.ts          (в другом окне)
 *   npx tsx scripts/motion-frames.ts [--browser webkit|chromium] [--load 12]
 *
 * Только headless. Viewport 390×844, UA iPhone. Нагрузка процессора:
 * Chromium — настоящий CDP-троттлинг ×4; у WebKit его нет — эмуляция:
 * --load мс работы главного потока в каждом кадре (по умолчанию 12).
 *
 * Для каждого перехода (Главная → Оценки / Расписание / Профиль / Blink и
 * «Назад»):
 *  1) в реальном времени — по кадру (requestAnimationFrame) положения слоёв
 *     [data-screen], их число и html[data-nav]: после конца анимации слой
 *     стоит ровно на месте (rect.left = 0) все следующие кадры, без рывка;
 *  2) по шагам 16 мс — анимации на паузе, currentTime = t, снимок кадра:
 *     в каждом кадре есть содержимое (светлые пиксели текста) и нижний слой
 *     не заходит под верхний (рамка нижнего — левее края верхнего).
 * Листы кадров — docs/design/screens/fix-motion-jitter/, отчёт — там же
 * report-<browser>.json.
 */
import { chromium, webkit, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { E2E_BASE, ROOT } from "./e2e/config";
import { login } from "./e2e/helpers";

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const BROWSER = arg("browser", "webkit");
const LOAD_MS = Number(arg("load", "12"));
const OUT = join(ROOT, "docs/design/screens/fix-motion-jitter");
const STEP = 16;
/** Ниже этой плотности контуров кадр считается пустым (калибруется по фону). */
let EMPTY = 0.0004;
const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

type Sample = {
  t: number;
  nav: string | null;
  layers: { id: string; left: number; leaving: boolean }[];
};

/** Сборщик кадров в странице: пишет по кадру, пока не попросят остановиться. */
async function startSampler(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __samples: Sample[];
      __sampling: number;
    };
    // Номер запуска: цикл прежнего запуска, переживший остановку, выходит
    const run = (w.__sampling = (Math.abs(w.__sampling) || 0) + 1);
    w.__samples = [];
    const t0 = performance.now();
    const tick = () => {
      if (w.__sampling !== run) return;
      const layers = [
        ...document.querySelectorAll<HTMLElement>("main > [data-screen]"),
      ]
        .filter((s) => !s.hidden)
        .map((s) => ({
          id: s.dataset.screen ?? "",
          left: Math.round(s.getBoundingClientRect().left * 10) / 10,
          leaving: s.hasAttribute("data-nav-leaving"),
        }));
      w.__samples.push({
        t: Math.round(performance.now() - t0),
        nav: document.documentElement.dataset.nav ?? null,
        layers,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopSampler(page: Page): Promise<Sample[]> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __samples: Sample[];
      __sampling: number;
    };
    w.__sampling = -w.__sampling;
    return w.__samples;
  });
}

/** Эмуляция медленного процессора (WebKit): занятость главного потока в каждом кадре. */
async function busyFrames(page: Page, ms: number) {
  if (!ms) return;
  await page.addInitScript((ms: number) => {
    const burn = () => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        /* работа главного потока */
      }
      requestAnimationFrame(burn);
    };
    requestAnimationFrame(burn);
  }, ms);
}

/** Анализ кадров реального времени: рывок после конца, кадры без слоя. */
function analyzeSamples(samples: Sample[]) {
  const navFrames = samples.filter((s) => s.nav);
  const endAt = samples.findIndex(
    (s, i) => i > 0 && !s.nav && samples[i - 1].nav,
  );
  const after = endAt >= 0 ? samples.slice(endAt) : [];
  const shifted = after.filter(
    (s) => s.layers.length !== 1 || Math.abs(s.layers[0].left) > 0.5,
  );
  const empty = samples.filter((s) => s.layers.length === 0);
  const gaps = navFrames
    .slice(1)
    .map((s, i) => s.t - navFrames[i].t)
    .filter((d) => d > 34);
  return {
    frames: samples.length,
    navFrames: navFrames.length,
    afterFrames: after.length,
    shiftAfterEnd: shifted.length,
    framesWithoutLayer: empty.length,
    longFrames: gaps.length,
  };
}

/**
 * Плотность контуров (резкие перепады яркости соседних пикселей: текст,
 * рамки карточек) — в кадре есть содержимое, не только плавный фон.
 * Остров внизу (последние 120 px) не считается: он виден всегда.
 */
async function brightShare(png: Buffer) {
  const { data, info } = await sharp(png)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width } = info;
  const height = info.height - 120;
  let n = 0;
  for (let y = 0; y < height; y++)
    for (let x = 1; x < width; x++) {
      const i = y * width + x;
      if (Math.abs(data[i] - data[i - 1]) > 40) n++;
    }
  return n / (width * height);
}

/** Геометрия слоёв на паузе: нижний не заходит под верхний. */
async function layerGeometry(page: Page) {
  return page.evaluate(() => {
    const layers = [
      ...document.querySelectorAll<HTMLElement>("main > [data-screen]"),
    ].filter((s) => !s.hidden);
    const z = (s: HTMLElement) => Number(s.style.zIndex || 0);
    const sorted = layers.sort((a, b) => z(a) - z(b));
    const rects = sorted.map((s) => s.getBoundingClientRect());
    const vw = window.innerWidth;
    // Видимая ширина каждого слоя на экране
    const visible = rects.map((r) =>
      Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)),
    );
    let overlap = 0;
    if (rects.length === 2) {
      const [under, top] = rects;
      // Видимая часть нижнего — левее левого края верхнего
      overlap = Math.max(0, Math.min(under.right, vw) - Math.max(top.left, 0));
    }
    return {
      count: layers.length,
      ids: sorted.map((s) => s.dataset.screen),
      covered: visible.reduce((a, b) => a + b, 0) >= vw - 1,
      overlap: Math.round(overlap),
    };
  });
}

/** Анимации перехода (Web Animations, не CSS). */
const PAUSE_NAV = () =>
  new Promise<number>((done) => {
    const ours = () =>
      document
        .getAnimations()
        .filter(
          (a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition),
        );
    const wait = () => {
      const list = ours();
      if (
        document.documentElement.dataset.nav &&
        list.length &&
        list.every((a) => a.playState === "running")
      ) {
        list.forEach((a) => a.pause());
        (window as unknown as { __nav: Animation[] }).__nav = list;
        done(
          Number((list[0].effect?.getComputedTiming().duration as number) ?? 0),
        );
      } else requestAnimationFrame(wait);
    };
    wait();
  });

async function seek(page: Page, t: number) {
  await page.evaluate((t) => {
    for (const a of (window as unknown as { __nav: Animation[] }).__nav)
      a.currentTime = t;
  }, t);
  // Кадр с новым временем
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function finishNav(page: Page) {
  await page.evaluate(() => {
    for (const a of (window as unknown as { __nav: Animation[] }).__nav)
      a.play();
  });
  await page.waitForFunction(() => !document.documentElement.dataset.nav);
}

async function sheet(frames: { png: Buffer; label: string }[], file: string) {
  const W = 195;
  const H = 422;
  const cols = Math.min(frames.length, 6);
  const rows = Math.ceil(frames.length / cols);
  const tiles = await Promise.all(
    frames.map(async (f) => {
      const img = await sharp(f.png).resize(W, H).png().toBuffer();
      const label = Buffer.from(
        `<svg width="${W}" height="22"><rect width="100%" height="100%" fill="#000"/><text x="6" y="16" fill="#fff" font-family="sans-serif" font-size="13">${f.label}</text></svg>`,
      );
      return sharp({
        create: { width: W, height: H + 22, channels: 3, background: "#000" },
      })
        .composite([
          { input: label, top: 0, left: 0 },
          { input: img, top: 22, left: 0 },
        ])
        .png()
        .toBuffer();
    }),
  );
  await sharp({
    create: {
      width: cols * (W + 6),
      height: rows * (H + 28),
      channels: 3,
      background: "#111",
    },
  })
    .composite(
      tiles.map((input, i) => ({
        input,
        left: (i % cols) * (W + 6),
        top: Math.floor(i / cols) * (H + 28),
      })),
    )
    .png({ palette: true, quality: 90, compressionLevel: 9 })
    .toFile(file);
}

type Flow = {
  id: string;
  open: (page: Page) => Promise<void>;
  back: (page: Page) => Promise<void>;
  /** Переход анимирован (Blink — свой экран без сдвига) */
  animated: boolean;
};

const backButton = (page: Page) =>
  page
    .getByRole("button", { name: "Назад" })
    .filter({ visible: true })
    .first()
    .click();
const tile = (id: string) => (page: Page) =>
  page.locator(`[data-open="${id}"]`).filter({ visible: true }).first().click();

const FLOWS: Flow[] = [
  { id: "grades", open: tile("grades"), back: backButton, animated: true },
  { id: "schedule", open: tile("schedule"), back: backButton, animated: true },
  { id: "profile", open: tile("profile"), back: backButton, animated: true },
  {
    id: "blink",
    open: (page) =>
      page
        .getByRole("button", { name: /Blink/ })
        .filter({ visible: true })
        .first()
        .click(),
    back: backButton,
    animated: false,
  },
];

async function capture(
  page: Page,
  name: string,
  act: () => Promise<void>,
  animated: boolean,
) {
  // 1) реальное время
  await startSampler(page);
  await act();
  await page.waitForTimeout(900);
  const real = analyzeSamples(await stopSampler(page));
  return { name, real, animated };
}

async function stepped(page: Page, name: string, act: () => Promise<void>) {
  const pause = page.evaluate(PAUSE_NAV);
  await act();
  const duration = await pause;
  const frames: { png: Buffer; label: string }[] = [];
  const checks: {
    t: number;
    bright: number;
    count: number;
    covered: boolean;
    overlap: number;
  }[] = [];
  for (let t = 0; t <= duration; t += STEP) {
    await seek(page, Math.min(t, duration - 0.01));
    const png = await page.screenshot();
    const g = await layerGeometry(page);
    const bright = await brightShare(png);
    checks.push({
      t,
      bright,
      count: g.count,
      covered: g.covered,
      overlap: g.overlap,
    });
    frames.push({ png, label: `${name} ${t} мс` });
  }
  await finishNav(page);
  // Конец: сразу, через 100 и 500 мс — один экран на месте, без сдвига
  const end0 = await page.screenshot();
  await page.waitForTimeout(100);
  const end1 = await page.screenshot();
  await page.waitForTimeout(400);
  const end2 = await page.screenshot();
  frames.push({ png: end0, label: `${name} конец` });
  frames.push({ png: end2, label: `${name} +500 мс` });
  const diff = async (a: Buffer, b: Buffer) => {
    const [x, y] = await Promise.all(
      [a, b].map((p) => sharp(p).greyscale().raw().toBuffer()),
    );
    let n = 0;
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 24) n++;
    return n / x.length;
  };
  const settle = {
    after100: await diff(end0, end1),
    after500: await diff(end0, end2),
  };
  const final = await layerGeometry(page);
  await sheet(frames, join(OUT, `${BROWSER}-${name}.png`));
  return { name, duration, checks, settle, final };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await (BROWSER === "chromium" ? chromium : webkit).launch({
    headless: true,
  });
  const context = await browser.newContext({
    baseURL: E2E_BASE,
    userAgent: PHONE_UA,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  // tsx оборачивает функции в __name — в странице его нет
  await context.addInitScript("window.__name = function (f) { return f; }");
  const page = await context.newPage();
  await login(page, "student");
  await page.waitForURL(/\/m\/student/);
  await page.locator('[data-open="grades"]').first().waitFor();
  if (BROWSER === "chromium") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  } else {
    await busyFrames(page, LOAD_MS);
    await page.reload();
    await page.locator('[data-open="grades"]').first().waitFor();
  }
  // Заставка ушла, экраны догружены
  await page.waitForTimeout(2500);
  // Ленивые экраны — один раз туда и обратно (как у пользователя: код уже есть)
  for (const f of FLOWS.filter((f) => f.animated)) {
    await f.open(page);
    await page.waitForTimeout(800);
    await f.back(page);
    await page.waitForTimeout(800);
  }

  // Порог «есть содержимое»: кадр только с фоном (экраны и остров скрыты)
  await page.addStyleTag({
    content: "main, .g-island { visibility: hidden !important }",
  });
  const backgroundOnly = await brightShare(await page.screenshot());
  await page.evaluate(() =>
    document.querySelector("style:last-of-type")?.remove(),
  );
  EMPTY = Math.max(backgroundOnly * 4, 0.0004);
  console.log(
    `${BROWSER}: контуры фона ${(backgroundOnly * 100).toFixed(3)}%, порог содержимого ${(EMPTY * 100).toFixed(3)}%`,
  );

  const report: unknown[] = [];
  let failures = 0;
  for (const f of FLOWS) {
    const fwd = await capture(
      page,
      `${f.id}-open`,
      () => f.open(page),
      f.animated,
    );
    const bck = await capture(
      page,
      `${f.id}-back`,
      () => f.back(page),
      f.animated,
    );
    const entry: Record<string, unknown> = { flow: f.id, realtime: [fwd, bck] };
    if (f.animated) {
      const s1 = await stepped(page, `${f.id}-open`, () => f.open(page));
      const s2 = await stepped(page, `${f.id}-back`, () => f.back(page));
      entry.stepped = [s1, s2];
      for (const s of [s1, s2]) {
        const blank = s.checks.filter((c) => c.bright < EMPTY || !c.covered);
        const through = s.checks.filter((c) => c.overlap > 1);
        const ok =
          !blank.length &&
          !through.length &&
          s.final.count === 1 &&
          s.settle.after500 < 0.01;
        if (!ok) failures++;
        console.log(
          `${BROWSER} ${s.name}: кадров ${s.checks.length}, без содержимого ${blank.length}, просвечивание ${through.length}, после конца изменилось ${(s.settle.after500 * 100).toFixed(2)}% пикселей — ${ok ? "OK" : "ОШИБКА"}`,
        );
      }
    } else {
      // Без анимации: снимки подряд после нажатия — в каждом есть содержимое
      const frames: { png: Buffer; label: string }[] = [];
      let blank = 0;
      for (const [label, act] of [
        ["open", () => f.open(page)],
        ["back", () => f.back(page)],
      ] as const) {
        await act();
        for (let i = 0; i < 6; i++) {
          const png = await page.screenshot();
          if ((await brightShare(png)) < EMPTY) blank++;
          frames.push({ png, label: `${f.id}-${label} #${i + 1}` });
        }
        await page.waitForTimeout(600);
      }
      await sheet(frames, join(OUT, `${BROWSER}-${f.id}.png`));
      entry.blankFrames = blank;
      if (blank) failures++;
      console.log(
        `${BROWSER} ${f.id}: снимков ${frames.length}, без содержимого ${blank} — ${blank ? "ОШИБКА" : "OK"}`,
      );
    }
    for (const r of [fwd, bck]) {
      const bad = r.real.shiftAfterEnd || r.real.framesWithoutLayer;
      if (bad) failures++;
      console.log(
        `${BROWSER} ${r.name} (реальное время): кадров ${r.real.frames}, перехода ${r.real.navFrames}, долгих кадров ${r.real.longFrames}, без слоя ${r.real.framesWithoutLayer}, сдвиг после конца ${r.real.shiftAfterEnd} — ${bad ? "ОШИБКА" : "OK"}`,
      );
    }
    report.push(entry);
  }
  writeFileSync(
    join(OUT, `report-${BROWSER}.json`),
    JSON.stringify(
      {
        browser: BROWSER,
        viewport: "390×844",
        cpu:
          BROWSER === "chromium"
            ? "CDP throttling ×4"
            : `эмуляция: ${LOAD_MS} мс работы главного потока в каждом кадре`,
        report,
      },
      (k, v) => (k === "png" ? undefined : v),
      2,
    ),
  );
  await browser.close();
  console.log(failures ? `Ошибок: ${failures}` : "Все проверки пройдены");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
