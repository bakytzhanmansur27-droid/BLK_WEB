import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * Экран чата Blink как мессенджер (мобилка): длинный текст не выходит за
 * экран, поле растёт до 6 строк, прокручивается только лента, кнопка ↓ и
 * стриминг, который не дёргает ленту, если читатель наверху.
 *
 * Ответы ИИ — подменой fetch в странице (/api/ai/blink → SSE по кускам с
 * паузами, как у маршрута): «STREAM…» — длинный ответ за ~5 с, «TABLE…» —
 * таблица и код с длинной строкой, остальное — короткий ответ сразу.
 *
 *   npm run test:e2e -- --project=phone -g "Blink: чат"
 *   npm run test:e2e -- --project=phone-webkit
 */

const WIDTHS = [320, 360, 390, 430];

async function mockBlinkStream(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    const LONG = Array.from(
      { length: 40 },
      (_, i) =>
        `Абзац ${i + 1}: материя, сознание, монизм и дуализм — основные понятия онтологии.`,
    ).join("\n\n");
    const TABLE = [
      "### Сравнение учений",
      "| Учение | Основа мира | Представители | Ключевая мысль |",
      "|---|---|---|---|",
      "| Монизм | одно начало | Спиноза, Гегель | всё сущее — проявления одной субстанции |",
      "| Дуализм | два начала | Декарт | мышление и протяжённость независимы друг от друга |",
      "| Плюрализм | много начал | Эмпедокл, Лейбниц | мир складывается из множества самостоятельных элементов |",
      "",
      "```python",
      "def classify(doctrine: str) -> str: return {'монизм': 'одно начало', 'дуализм': 'два начала', 'плюрализм': 'много начал'}.get(doctrine.lower(), 'неизвестно')",
      "```",
      "Что разберём дальше?",
    ].join("\n");
    window.fetch = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (!url.includes("/api/ai/blink")) return original(input, init);
      let question = "";
      try {
        question = JSON.parse(String(init?.body ?? "{}")).question ?? "";
      } catch {}
      const slow = question.startsWith("STREAM");
      const full = slow
        ? LONG
        : question.startsWith("TABLE")
          ? TABLE
          : `Ответ: ${question.slice(0, 40)}`;
      const steps = slow ? 25 : 1;
      const encoder = new TextEncoder();
      const event = (data: unknown) =>
        encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
      const body = new ReadableStream({
        async start(controller) {
          for (let i = 1; i <= steps; i++) {
            controller.enqueue(
              event({
                type: "delta",
                text: full.slice(0, Math.ceil((full.length * i) / steps)),
              }),
            );
            if (slow) await new Promise((r) => setTimeout(r, 200));
          }
          controller.enqueue(event({ type: "done", text: full }));
          controller.close();
        },
      });
      return new Response(body, {
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      });
    };
  });
}

const field = (page: Page) => page.getByLabel("Вопрос для Blink");
const list = (page: Page) =>
  page.locator("[data-blink-scroll]").filter({ visible: true });
const jump = (page: Page) => page.locator("[data-blink-jump]");
const composerForm = (page: Page) =>
  page.locator("[data-blink-composer]").filter({ visible: true });

async function openChat(page: Page) {
  await mockBlinkStream(page);
  await login(page, "student");
  await page.goto("/m/student#blink");
  await expect(field(page)).toBeVisible();
}

async function send(page: Page, text: string) {
  await field(page).fill(text);
  // На телефоне Enter — новая строка, отправка — кнопкой
  await page.getByRole("button", { name: "Отправить" }).click();
}

/** Ничего не шире экрана, страница не прокручивается — только лента. */
async function expectFits(page: Page) {
  const r = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const outside = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-blink-root] [data-blink-user-text], [data-blink-root] [data-blink-md], [data-blink-root] [data-blink-table], [data-blink-root] pre",
      ),
    ]
      .map((el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0 && (b.left < -0.5 || b.right > w + 0.5));
    return {
      overflowX: document.documentElement.scrollWidth - w,
      scrollY: window.scrollY,
      outside: outside.length,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
    };
  });
  expect(r.overflowX).toBeLessThanOrEqual(0);
  expect(r.outside).toBe(0);
  expect(r.scrollY).toBe(0);
  expect(r.htmlOverflow).toBe("hidden");
}

const gapToEnd = (page: Page) =>
  list(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

test("Blink: чат — длинный текст без пробелов не выходит за экран", async ({
  page,
}) => {
  await openChat(page);
  const word = "монизм,дуализм,плюрализм,материя,сознание,".repeat(72).slice(0, 3000);
  await send(page, word);
  const bubble = page.locator("[data-blink-user-text]").last();
  await expect(bubble).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await expectFits(page);
    const box = await bubble.boundingBox();
    // Пузырь — не шире ~85 % экрана
    expect(box!.width).toBeLessThanOrEqual(width * 0.86);
    await page.screenshot({
      path: test.info().outputPath(`blink-long-bubble-${width}.png`),
    });
  }

  // Таблица и код — в своей прокрутке вбок внутри пузыря
  await send(page, "TABLE объясни сравнение учений");
  const table = page.locator("[data-blink-table]").last();
  await expect(table).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await expectFits(page);
    for (const el of [table, page.locator("[data-blink-code] pre").last()]) {
      const scrolls = await el.evaluate((n) => n.scrollWidth > n.clientWidth);
      expect(scrolls).toBe(true);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath("blink-table-390.png") });
});

test("Blink: чат — поле растёт до 6 строк, вставка 15 000 символов не подвешивает", async ({
  page,
}) => {
  await openChat(page);
  const one = await field(page).evaluate((el) => el.getBoundingClientRect().height);
  expect(one).toBeGreaterThanOrEqual(43);
  expect(one).toBeLessThanOrEqual(47);
  const fontSize = await field(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  // Без увеличения страницы в iOS Safari
  expect(fontSize).toBeGreaterThanOrEqual(16);

  await field(page).fill("строка\n".repeat(3).trim());
  await expect
    .poll(() => field(page).evaluate((el) => el.getBoundingClientRect().height))
    .toBeGreaterThan(one + 40);

  // Вставка 15 000 символов: поле не выше ~6 строк, внутри — прокрутка
  const text = "Материя первична, сознание вторично. ".repeat(420).slice(0, 15000);
  const started = Date.now();
  await field(page).evaluate((el, value) => {
    const t = el as HTMLTextAreaElement;
    t.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(t, value);
    t.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
  }, text);
  await expect(field(page)).toHaveValue(text);
  expect(Date.now() - started).toBeLessThan(3000);
  // Высота меняется в следующем кадре (rAF)
  await expect
    .poll(() => field(page).evaluate((el) => el.getBoundingClientRect().height))
    .toBeGreaterThan(140);
  const tall = await field(page).evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    scrolls: el.scrollHeight > el.clientHeight,
  }));
  expect(tall.height).toBeLessThanOrEqual(166);
  expect(tall.height).toBeGreaterThan(140);
  expect(tall.scrolls).toBe(true);
  // Длинный текст — раскладка «текст сверху, кнопки под ним»
  await expect(composerForm(page)).toHaveAttribute("data-layout", "stacked");
  const sendBox = await page.getByRole("button", { name: "Отправить" }).boundingBox();
  const fieldBox = await field(page).boundingBox();
  expect(sendBox!.y).toBeGreaterThanOrEqual(fieldBox!.y + fieldBox!.height - 1);
  await expectFits(page);
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({ path: test.info().outputPath(`blink-field-long-${width}.png`) });
  }

  // Отправили — поле снова в одну строку
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(field(page)).toHaveValue("");
  await expect
    .poll(() => field(page).evaluate((el) => el.getBoundingClientRect().height))
    .toBeLessThanOrEqual(47);
});

test("Blink: чат — кнопка ↓, стриминг не дёргает ленту, клавиатура и поворот", async ({
  page,
}) => {
  await openChat(page);
  for (let i = 1; i <= 15; i++) {
    await send(page, `Объясни тему номер ${i}: монизм и дуализм`);
    await expect(page.getByText(`Ответ: Объясни тему номер ${i}:`)).toBeVisible();
  }
  // Внизу — кнопки нет
  await expect(jump(page)).toHaveAttribute("aria-hidden", "true");

  // Вверх дальше 200 px — кнопка ↓; нажатие — плавно к последнему
  await list(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(jump(page)).not.toHaveAttribute("aria-hidden", "true");
  await expect(jump(page)).toHaveCSS("opacity", "1");
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({ path: test.info().outputPath(`blink-jump-${width}.png`) });
  }
  // Кнопка не заходит на чипы и поле
  const jumpBox = await jump(page).boundingBox();
  const chipsBox = await page.locator("[data-blink-chips]").filter({ visible: true }).last().boundingBox();
  expect(jumpBox!.y + jumpBox!.height).toBeLessThanOrEqual(chipsBox!.y);
  expect(jumpBox!.height).toBeGreaterThanOrEqual(44);
  await jump(page).click();
  await expect.poll(() => gapToEnd(page)).toBeLessThan(30);
  await expect(jump(page)).toHaveAttribute("aria-hidden", "true");

  // Отправил и сразу ушёл вверх (пока идёт плавная прокрутка) — лента стоит
  await send(page, "Объясни тему номер 16: монизм");
  await expect(page.getByText("Ответ: Объясни тему номер 16:")).toBeVisible();
  await list(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 360, height: 844 });
  await expect(jump(page)).not.toHaveAttribute("aria-hidden", "true");
  expect(await list(page).evaluate((el) => el.scrollTop)).toBeLessThan(50);
  await page.setViewportSize({ width: 390, height: 844 });
  await jump(page).click();
  await expect.poll(() => gapToEnd(page)).toBeLessThan(30);

  // Стриминг, пока читатель внизу, — лента следует за текстом
  await send(page, "STREAM объясни онтологию подробно");
  await expect(page.locator("[data-blink-streaming]")).toBeVisible();
  await page.waitForTimeout(1200);
  // Низ — на экране (WebKit догоняет рост за кадр-другой)
  await expect.poll(() => gapToEnd(page), { timeout: 2000 }).toBeLessThan(30);

  // Прокрутил вверх во время стриминга — лента стоит, на кнопке точка
  await list(page).evaluate((el) => el.scrollBy({ top: -700 }));
  const top = await list(page).evaluate((el) => el.scrollTop);
  await page.waitForTimeout(1200);
  expect(Math.abs((await list(page).evaluate((el) => el.scrollTop)) - top)).toBeLessThanOrEqual(1);
  await expect(jump(page)).toHaveAttribute("data-unread", "true");
  await expect(page.locator("[data-blink-streaming]")).toHaveCount(0, { timeout: 15_000 });
  await jump(page).click();
  await expect.poll(() => gapToEnd(page)).toBeLessThan(30);
  await expect(jump(page)).not.toHaveAttribute("data-unread", "true");

  // «Клавиатура»: видимая область меньше — экран по ней, низ ленты на месте
  await field(page).focus();
  await page.setViewportSize({ width: 390, height: 500 });
  await expect
    .poll(() =>
      page.locator("[data-blink-root]").evaluate((el) => Math.round(el.getBoundingClientRect().height)),
    )
    .toBe(500);
  await expect.poll(() => gapToEnd(page)).toBeLessThan(30);
  const fieldBottom = (await page.locator("[data-blink-composer]").boundingBox())!;
  expect(fieldBottom.y + fieldBottom.height).toBeLessThanOrEqual(500);
  // Закрыли — снова на весь экран, окно не сдвинуто, низ ленты на месте
  await field(page).blur();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.locator("[data-blink-root]").evaluate((el) => Math.round(el.getBoundingClientRect().height)),
    )
    .toBe(844);
  await expect.poll(() => gapToEnd(page)).toBeLessThan(30);
  await expectFits(page);

  // Поворот: альбомная — поле и шапка на экране, без прокрутки страницы
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(field(page)).toBeInViewport();
  await expect(page.locator("header.g-header-blink")).toBeInViewport();
  await expectFits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator("header.g-header-blink")
    .screenshot({ path: test.info().outputPath("blink-header-390.png"), scale: "device" });
});

/**
 * Над заголовком шапки нет слоёв с размытием: ни у предков заголовка, ни у
 * элементов, перекрывающих шапку, — backdrop-filter / filter / mask. У
 * предков — ещё transform, opacity, will-change, isolation (отдельный слой
 * в WebKit). Playwright WebKit под Windows backdrop-filter не рисует, поэтому
 * проверка — по вычисленным стилям, не по снимку.
 */
async function headerLayers(page: Page) {
  return page.evaluate(() => {
    const title = document.querySelector<HTMLElement>(
      "[data-blink-root] header.g-header-blink h1",
    )!;
    const header = title.closest("header")!;
    const zone = header.getBoundingClientRect();
    const effects = (el: Element) => {
      const s = getComputedStyle(el);
      const w = s as CSSStyleDeclaration & Record<string, string>;
      return [
        ["backdrop-filter", s.backdropFilter || w.webkitBackdropFilter],
        ["filter", s.filter],
        ["mask-image", s.maskImage || w.webkitMaskImage],
      ].filter(([, v]) => v && v !== "none");
    };
    const ancestors: string[] = [];
    for (let el: Element | null = title; el; el = el.parentElement) {
      const s = getComputedStyle(el);
      const bad = [
        ...effects(el).map(([k, v]) => `${k}: ${v}`),
        s.transform !== "none" && `transform: ${s.transform}`,
        Number(s.opacity) < 1 && `opacity: ${s.opacity}`,
        s.willChange !== "auto" && `will-change: ${s.willChange}`,
        s.isolation === "isolate" && "isolation",
      ].filter(Boolean);
      if (bad.length) ancestors.push(`${el.tagName}.${el.className}: ${bad.join(", ")}`);
    }
    const overlapping: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.bottom <= zone.top || r.top >= zone.bottom) continue;
      if (r.right <= zone.left || r.left >= zone.right) continue;
      for (const pseudo of [null, "::before", "::after"] as const) {
        const s = getComputedStyle(el, pseudo);
        if (pseudo && (s.content === "none" || s.content === "normal")) continue;
        const list = pseudo
          ? [
              ["backdrop-filter", s.backdropFilter],
              ["filter", s.filter],
              ["mask-image", s.maskImage],
            ].filter(([, v]) => v && v !== "none")
          : effects(el);
        if (list.length)
          overlapping.push(
            `${el.tagName}.${String(el.className).slice(0, 60)}${pseudo ?? ""}: ${list.map(([k, v]) => `${k}: ${v}`).join(", ")}`,
          );
      }
    }
    const bar = document.querySelector<HTMLElement>("[data-blink-statusbar]");
    return {
      ancestors,
      overlapping,
      titleZ: getComputedStyle(title.parentElement!.parentElement!).zIndex,
      bar: bar && {
        position: getComputedStyle(bar).position,
        background: getComputedStyle(bar).backgroundColor,
      },
    };
  });
}

test("Blink: чат — шапка без размытия над заголовком (computed style)", async ({
  page,
}) => {
  await openChat(page);
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const r = await headerLayers(page);
    expect(r.ancestors).toEqual([]);
    expect(r.overlapping).toEqual([]);
    expect(r.bar?.position).toBe("fixed");
    // Сплошной цвет, не прозрачный
    expect(r.bar?.background).toMatch(/^rgb\(/);
  }
  // С лентой сообщений и прокруткой — то же
  await send(page, "TABLE объясни сравнение учений");
  await expect(page.locator("[data-blink-table]").last()).toBeVisible();
  const r = await headerLayers(page);
  expect(r.ancestors).toEqual([]);
  expect(r.overlapping).toEqual([]);
});

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Снимки поля ввода (360/390/430): пустое, 1 строка, 3 строки, вставка
 * длинного текста, с вложением; шапка. Папка — docs/design/screens/
 * blink-composer/<BLINK_SHOTS>/ (before / after), без переменной — выход теста.
 */
test("Blink: чат — снимки поля ввода и шапки", async ({ page }) => {
  await openChat(page);
  const label = process.env.BLINK_SHOTS;
  const out = (name: string) =>
    label
      ? `docs/design/screens/blink-composer/${label}/${name}.png`
      : test.info().outputPath(`${name}.png`);
  const composer = page.locator(".g-composer").filter({ visible: true });
  const shoot = async (state: string) => {
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(120);
      await composer.screenshot({ path: out(`${state}-${width}`) });
    }
  };
  await send(page, "Объясни монизм");
  await expect(page.getByText("Ответ: Объясни монизм")).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await shoot("empty");
  await field(page).fill("Как подготовиться к экзамену");
  await shoot("one-line");
  await field(page).fill("Первая строка вопроса\nвторая строка\nтретья строка");
  await shoot("three-lines");
  await field(page).fill("Материя первична, сознание вторично. ".repeat(60));
  await shoot("long");
  await field(page).fill("");
  const photo = page.locator('input[data-blink-input="photo"]').first();
  if (await photo.count()) {
    await photo.setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: PNG_1PX });
    await expect(page.locator("[data-blink-drafts]").first()).toBeVisible();
    await field(page).fill("Что на фото?");
    await shoot("attachment");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator("header.g-header-blink")
    .screenshot({ path: out("header-390"), scale: "device" });
});

/** Геометрия поля ввода: контейнер, текст, скрепка, «Отправить». */
async function composerGeometry(page: Page) {
  return composerForm(page).evaluate((form) => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
    };
    const text = form.querySelector("textarea")!;
    const send = form.querySelector('button[type="submit"]')!;
    const fs = getComputedStyle(form);
    const ts = getComputedStyle(text);
    return {
      layout: form.getAttribute("data-layout"),
      form: box(form)!,
      text: box(text)!,
      send: box(send)!,
      sendFace: getComputedStyle(send.firstElementChild!).backgroundColor,
      attach: box(form.querySelector('[aria-haspopup="menu"]')),
      radius: parseFloat(fs.borderTopLeftRadius),
      textBorder: parseFloat(ts.borderTopWidth),
      textBg: ts.backgroundColor,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

test("Blink: чат — единое поле ввода: ряд, стопка, фокус и чипы", async ({ page }) => {
  await openChat(page);
  await send(page, "Объясни монизм");
  await expect(page.getByText("Ответ: Объясни монизм")).toBeVisible();
  // Без фильтра visible: свёрнутый ряд (высота 0) Playwright считает невидимым
  const chipsRow = page.locator("[data-blink-root] [data-blink-chips-row]").first();

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await field(page).fill("");
    await field(page).blur();
    // Пусто — ряд, «Отправить» приглушена и неактивна; у поля нет своей рамки и фона
    await expect(composerForm(page)).toHaveAttribute("data-layout", "row");
    await expect(page.getByRole("button", { name: "Отправить" })).toBeDisabled();
    let g = await composerGeometry(page);
    expect(g.radius).toBeGreaterThanOrEqual(20);
    expect(g.textBorder).toBe(0);
    expect(g.textBg).toBe("rgba(0, 0, 0, 0)");
    expect(g.overflowX).toBeLessThanOrEqual(0);
    const muted = g.sendFace;
    expect(g.send.w).toBeGreaterThanOrEqual(44);
    if (g.attach) expect(g.attach.w).toBeGreaterThanOrEqual(44);

    // Одна строка — в ряд по низу, «Отправить» акцентная
    await field(page).fill("Мои оценки");
    await expect(page.getByRole("button", { name: "Отправить" })).toBeEnabled();
    await expect.poll(async () => (await composerGeometry(page)).sendFace).not.toBe(muted);
    g = await composerGeometry(page);
    expect(g.layout).toBe("row");
    expect(Math.abs(g.send.b - g.text.b)).toBeLessThanOrEqual(1);
    expect(g.send.x).toBeGreaterThanOrEqual(g.text.r - 1);
    if (g.attach) {
      expect(Math.abs(g.attach.b - g.text.b)).toBeLessThanOrEqual(1);
      expect(g.attach.r).toBeLessThanOrEqual(g.text.x + 1);
    }
    // Всё внутри одного контейнера
    for (const b of [g.text, g.send, g.attach].filter(Boolean))
      expect(b!.x >= g.form.x - 0.5 && b!.r <= g.form.r + 0.5).toBe(true);

    // Три строки — стопка: текст на всю ширину, под ним скрепка и «Отправить»
    await field(page).fill("Первая строка\nвторая строка\nтретья строка");
    await expect(composerForm(page)).toHaveAttribute("data-layout", "stacked");
    await expect.poll(async () => (await composerGeometry(page)).text.h).toBeGreaterThan(80);
    g = await composerGeometry(page);
    expect(g.text.w).toBeGreaterThan(g.form.w - 16);
    expect(g.send.y).toBeGreaterThanOrEqual(g.text.b - 1);
    expect(g.form.r - g.send.r).toBeLessThanOrEqual(8);
    if (g.attach) {
      expect(g.attach.y).toBeGreaterThanOrEqual(g.text.b - 1);
      expect(g.attach.x - g.form.x).toBeLessThanOrEqual(8);
    }

    // 6+ строк — не выше ~6 строк, прокрутка внутри
    await field(page).fill(Array.from({ length: 12 }, (_, i) => `строка ${i + 1}`).join("\n"));
    await expect
      .poll(() => field(page).evaluate((el) => el.scrollHeight > el.clientHeight))
      .toBe(true);
    g = await composerGeometry(page);
    expect(g.text.h).toBeLessThanOrEqual(166);
    expect(g.overflowX).toBeLessThanOrEqual(0);
    await expectFits(page);
  }

  // Граница: длинная строка без переносов — стопка, стёрли до короткой — ряд,
  // и раскладка не мигает туда-обратно
  await page.setViewportSize({ width: 390, height: 844 });
  await field(page).fill("Материя первична, сознание вторично — так считают материалисты");
  await expect(composerForm(page)).toHaveAttribute("data-layout", "stacked");
  const layouts: string[] = [];
  for (let i = 0; i < 6; i++) {
    layouts.push((await composerForm(page).getAttribute("data-layout"))!);
    await page.waitForTimeout(50);
  }
  expect(new Set(layouts).size).toBe(1);
  await field(page).fill("Материя первична");
  await expect(composerForm(page)).toHaveAttribute("data-layout", "row");
  const one = await field(page).evaluate((el) => el.getBoundingClientRect().height);
  expect(one).toBeLessThanOrEqual(47);

  // Фокус — ряд чипов свёрнут, blur — вернулся
  await field(page).focus();
  await expect(chipsRow).toHaveAttribute("data-hidden", "true");
  await expect.poll(() => chipsRow.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(2);
  await field(page).blur();
  await expect(chipsRow).not.toHaveAttribute("data-hidden", "true");
  await expect.poll(() => chipsRow.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(30);

  // Кнопка ↓ — над контейнером поля (и над чипами), с учётом его высоты
  for (let i = 1; i <= 12; i++) {
    await send(page, `Объясни тему ${i}: монизм и дуализм`);
    await expect(page.getByText(`Ответ: Объясни тему ${i}:`)).toBeVisible();
  }
  await field(page).fill("Первая строка\nвторая строка\nтретья строка\nчетвёртая");
  await list(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(jump(page)).toHaveCSS("opacity", "1");
  const jumpBox = (await jump(page).boundingBox())!;
  const formBox = (await composerForm(page).boundingBox())!;
  expect(jumpBox.y + jumpBox.height).toBeLessThanOrEqual(formBox.y);
  await expectFits(page);
});
