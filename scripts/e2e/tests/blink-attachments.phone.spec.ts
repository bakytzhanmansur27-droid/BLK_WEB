import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  E2E_EMAIL,
  MOCK_BLINK_ANSWER,
  TURNSTILE_DUMMY_TOKEN,
  e2eTarget,
} from "../config";
import {
  accounts,
  adminDb,
  clearGeminiCalls,
  answerCalls,
  geminiCalls,
  login,
} from "../helpers";

/**
 * Вложения Blink (телефон): скрепка → меню; слишком большой файл и
 * неподдерживаемый формат — понятная ошибка; фото и PDF уходят в ИИ (мок
 * Gemini получает inlineData) и видны в сообщении; чужое вложение
 * недоступно ни через Storage, ни через /api/ai/blink. Снимки 360 и 390 px —
 * в выходной папке теста.
 *
 * Загрузка требует миграции 20261120120000_blink_attachments на staging:
 * без бакета эти шаги пропускаются (SKIP с причиной), проверки в браузере
 * (размер, формат) идут всегда.
 */

const BUCKET = "blink-attachments";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

const input = (page: Page, kind: "photo" | "camera" | "file") =>
  page.locator(`input[data-blink-input="${kind}"]`).first();

async function openBlink(page: Page) {
  await login(page, "student");
  await page.goto("/m/student#blink");
  await expect(page.getByLabel("Вопрос для Blink")).toBeVisible();
}

async function bucketReady() {
  const { data, error } = await adminDb().storage.getBucket(BUCKET);
  return !error && !!data;
}

/** Сессия студента без браузера — проверить доступ к Storage напрямую. */
async function studentClient() {
  const t = e2eTarget();
  const client = createClient(t.supabaseUrl, t.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: E2E_EMAIL.student,
    password: accounts().password,
    options: { captchaToken: TURNSTILE_DUMMY_TOKEN },
  });
  if (error || !data.user) throw new Error(`вход студента: ${error?.message}`);
  return { client, uid: data.user.id };
}

async function profileOf(email: string) {
  const { data } = await adminDb()
    .from("profiles")
    .select("id, institution_id")
    .eq("email", email)
    .single();
  return data as { id: string; institution_id: string };
}

test("меню скрепки, слишком большой файл и неподдерживаемый формат", async ({
  page,
}) => {
  await openBlink(page);
  await page.getByRole("button", { name: "Прикрепить файл" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Фото" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Камера" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Файл" })).toBeVisible();
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({
      path: test.info().outputPath(`blink-menu-${width}.png`),
    });
  }
  // Под меню — затемнение на весь экран, шапка тоже под ним
  const scrim = page.locator("[data-blink-scrim]");
  await expect(scrim).toBeVisible();
  const covers = await scrim.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(innerWidth / 2, 30);
    return r.width === innerWidth && r.height === innerHeight && top === el;
  });
  expect(covers).toBe(true);
  // Тап по затемнению закрывает меню и ничего под ним не нажимает
  await page.mouse.click(180, 300);
  await expect(menu).toBeHidden();
  await expect(scrim).toHaveCount(0);
  await expect(page.locator("[data-blink-attachments]")).toHaveCount(0);
  await expect(page.getByText(/Чем помочь/)).toBeVisible();
  // Esc — тоже закрывает
  await page.getByRole("button", { name: "Прикрепить файл" }).click();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await input(page, "file").setInputFiles({
    name: "big.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]),
  });
  await expect(page.getByText("Файл больше 10 МБ")).toBeVisible();

  await input(page, "file").setInputFiles({
    name: "setup.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("MZ\x90\x00\x03\x00\x00\x00"),
  });
  await expect(page.getByText("Этот формат не поддерживается")).toBeVisible();
  // Ни один файл не попал в превью
  await expect(page.locator("[data-blink-drafts] li")).toHaveCount(0);
});

test("фото и PDF уходят в ИИ и видны в сообщении", async ({ page }) => {
  test.skip(!(await bucketReady()), "нет бакета blink-attachments — миграция 20261120120000 не применена на staging");
  await openBlink(page);
  await clearGeminiCalls();

  await input(page, "photo").setInputFiles({
    name: "doska.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await input(page, "file").setInputFiles({
    name: "konspekt.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  const drafts = page.locator("[data-blink-drafts] li");
  await expect(drafts).toHaveCount(2);
  await expect(page.locator("[data-blink-drafts] [aria-busy]")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.getByLabel("Вопрос для Blink").fill("Объясни, что здесь");
  await page.getByRole("button", { name: "Отправить" }).click();

  await expect(page.getByText(MOCK_BLINK_ANSWER).last()).toBeVisible({
    timeout: 30_000,
  });
  const message = page.locator("[data-blink-attachments]").last();
  await expect(
    message.getByRole("button", { name: /Открыть фото «doska\.png»/ }),
  ).toBeVisible();
  await expect(
    message.getByRole("button", { name: /Открыть «konspekt\.pdf»/ }),
  ).toBeVisible();

  const calls = await answerCalls();
  const body = JSON.stringify(calls.at(-1)?.body ?? {});
  expect(body).toContain('"mimeType":"image/png"');
  expect(body).toContain('"mimeType":"application/pdf"');
  expect(body).toContain("konspekt.pdf (PDF)");

  // Фото — на весь экран
  await message.getByRole("button", { name: /Открыть фото/ }).click();
  await expect(page.getByRole("dialog", { name: "doska.png" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Файлы — в своей папке; убираем за собой
  const own = await profileOf(E2E_EMAIL.student);
  const { data: listed } = await adminDb()
    .storage.from(BUCKET)
    .list(`${own.institution_id}/${own.id}`);
  expect((listed ?? []).length).toBeGreaterThanOrEqual(2);
  await adminDb()
    .storage.from(BUCKET)
    .remove((listed ?? []).map((f) => `${own.institution_id}/${own.id}/${f.name}`));
});

test("чужое вложение недоступно: Storage и /api/ai/blink", async ({ page }) => {
  test.skip(!(await bucketReady()), "нет бакета blink-attachments — миграция 20261120120000 не применена на staging");
  const teacher = await profileOf(E2E_EMAIL.teacher);
  const foreign = `${teacher.institution_id}/${teacher.id}/${crypto.randomUUID()}.png`;
  const { error: upError } = await adminDb()
    .storage.from(BUCKET)
    .upload(foreign, PNG, { contentType: "image/png" });
  expect(upError).toBeNull();
  try {
    const { client } = await studentClient();
    const signed = await client.storage.from(BUCKET).createSignedUrl(foreign, 60);
    expect(signed.data).toBeNull();
    const download = await client.storage.from(BUCKET).download(foreign);
    expect(download.data).toBeNull();
    // Загрузить в чужую папку тоже нельзя
    const intrude = await client.storage
      .from(BUCKET)
      .upload(`${teacher.institution_id}/${teacher.id}/${crypto.randomUUID()}.png`, PNG, {
        contentType: "image/png",
      });
    expect(intrude.error).not.toBeNull();

    await openBlink(page);
    await clearGeminiCalls();
    const status = await page.evaluate(async (path) => {
      const res = await fetch("/api/ai/blink", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: "Что на фото?",
          subjects: [],
          attachments: [{ path, name: "x.png" }],
        }),
      });
      return res.status;
    }, foreign);
    expect(status).toBe(400);
    expect(await geminiCalls()).toEqual([]);
  } finally {
    await adminDb().storage.from(BUCKET).remove([foreign]);
  }
});

/**
 * Снимки экрана (360 и 390 px): шапка при прокрутке, быстрые кнопки, плашка
 * «Blink», превью трёх вложений, сообщение с фото. Storage и ответ ИИ
 * подменены в браузере — снимки не зависят от миграции на staging.
 */
test("снимки: шапка, быстрые кнопки, плашка Blink, превью и сообщение с фото", async ({
  page,
}) => {
  // Storage — другой источник: ответы с CORS, preflight (OPTIONS) — тоже
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  };
  await page.route("**/storage/v1/object/upload/sign/**", (route) => {
    const method = route.request().method();
    if (method === "OPTIONS")
      return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({
      headers: cors,
      json:
        method === "POST"
          ? { url: `/object/upload/sign/${BUCKET}/x?token=e2e` }
          : { Key: "x" },
    });
  });
  // Ответ ИИ — потоком (SSE), с Markdown: заголовок, список, жирный, код
  const MD = [
    "### Закон Ома",
    "На доске — закон Ома: сила тока **I** равна напряжению **U**, делённому на сопротивление **R**.",
    "",
    "- `I = U / R` — основная формула",
    "- чем больше сопротивление, тем меньше ток",
    "",
    "```cpp",
    "double current(double u, double r) {",
    "    return u / r; // закон Ома",
    "}",
    "```",
    "С чего начнём разбор?",
  ].join("\n");
  await page.route("**/api/ai/blink", (route) =>
    route.fulfill({
      headers: { "content-type": "text/event-stream; charset=utf-8" },
      body:
        `data: ${JSON.stringify({ type: "delta", text: MD.slice(0, 60) })}\n\n` +
        `data: ${JSON.stringify({ type: "done", text: MD })}\n\n`,
    }),
  );
  await openBlink(page);
  const shot = async (name: string) => {
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.screenshot({
        path: test.info().outputPath(`blink-${name}-${width}.png`),
      });
    }
  };

  // Быстрые кнопки: последняя — внутри экрана с отступом 16 px после прокрутки ленты
  const chips = page.locator("[data-blink-chips]").filter({ visible: true }).first();
  await page.setViewportSize({ width: 360, height: 844 });
  const gap = await chips.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    const last = el.querySelectorAll("button");
    const box = last[last.length - 1].getBoundingClientRect();
    return el.getBoundingClientRect().right - box.right;
  });
  expect(gap).toBeGreaterThanOrEqual(15);
  await chips.evaluate((el) => (el.scrollLeft = 0));
  await shot("chips");

  // Подзаголовок — целиком, без обрезки
  const tagline = page.getByText("твой учебный ассистент");
  const clipped = await tagline.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(clipped).toBe(false);

  // Три вложения в превью
  await input(page, "photo").setInputFiles([
    { name: "doska.png", mimeType: "image/png", buffer: PNG },
    { name: "tetrad.png", mimeType: "image/png", buffer: PNG },
  ]);
  await input(page, "file").setInputFiles({
    name: "konspekt-po-fizike.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await expect(page.locator("[data-blink-drafts] li")).toHaveCount(3);
  await expect(page.locator("[data-blink-drafts] [aria-busy]")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Прикрепить файл" }),
  ).toBeDisabled();
  // На 360 px все три превью и их крестики — внутри экрана
  await page.setViewportSize({ width: 360, height: 844 });
  const lastRemove = page
    .getByRole("button", { name: /Убрать «konspekt-po-fizike\.pdf»/ })
    .boundingBox();
  expect(((await lastRemove)?.x ?? 999) + ((await lastRemove)?.width ?? 0)).toBeLessThanOrEqual(360);
  await shot("drafts");

  await page.getByLabel("Вопрос для Blink").fill("Разбери, пожалуйста");
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText(/На доске — закон Ома/).last()).toBeVisible();
  await expect(page.getByText("Blink", { exact: true }).last()).toBeVisible();
  // Markdown нарисован: заголовок, жирный, список, блок кода с подсветкой
  const md = page.locator("[data-blink-md]").last();
  await expect(md.getByRole("heading", { name: "Закон Ома" })).toBeVisible();
  await expect(md.locator("strong").first()).toHaveText("I");
  await expect(md.locator("li")).toHaveCount(2);
  await expect(md.locator("[data-blink-code]")).toContainText("return u / r;");
  await expect(md.getByRole("button", { name: "Копировать" })).toBeVisible();
  await expect(md).not.toContainText("```");
  await shot("message");
  await md.locator("[data-blink-code]").scrollIntoViewIfNeeded();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath("blink-markdown-390.png") });

  // Длинный диалог: прокрутка под шапку — текст под ней не читается
  for (let i = 0; i < 4; i++) {
    await page.getByLabel("Вопрос для Blink").fill(`Вопрос номер ${i + 1} про закон Ома и цепи`);
    await page.getByRole("button", { name: "Отправить" }).click();
    await expect(page.getByText(`Вопрос номер ${i + 1} про`)).toBeVisible();
  }
  // Прокручивается только лента (страница — нет)
  await page.locator("[data-blink-scroll]").filter({ visible: true }).evaluate((el) => el.scrollBy(0, -260));
  await shot("header-scroll");
  const header = await page.locator("header.g-header-blink .g-header-blink-bg").evaluate((el) => {
    const bg = getComputedStyle(el);
    return { bg: bg.backgroundImage + bg.backgroundColor, blur: bg.backdropFilter };
  });
  expect(header.bg).toMatch(/0.86|0.94/);
  // Под шапкой текста нет (лента — в своём блоке): подложка без размытия
  expect(header.blur).toBe("none");
  // Заголовок чёткий в WebKit: размытие — только у соседнего слоя-подложки;
  // у текста и всех предков (до <body>) — ни transform, ни filter, ни mask,
  // ни opacity < 1, ни will-change, ни isolation, ни анимации
  const effects = await page.locator("header.g-header-blink h1").evaluate((h1) => {
    const found: string[] = [];
    for (let el: Element | null = h1; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      const tag = el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : "");
      if (cs.transform !== "none") found.push(tag + " transform " + cs.transform);
      if (cs.filter !== "none") found.push(tag + " filter");
      if (cs.backdropFilter !== "none") found.push(tag + " backdrop-filter");
      if ((cs.maskImage || "none") !== "none") found.push(tag + " mask");
      if (Number(cs.opacity) < 1) found.push(tag + " opacity " + cs.opacity);
      if (cs.willChange !== "auto") found.push(tag + " will-change " + cs.willChange);
      if (cs.isolation === "isolate") found.push(tag + " isolation");
      if (cs.animationName !== "none") found.push(tag + " animation " + cs.animationName);
    }
    return found;
  });
  expect(effects).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator("header.g-header-blink")
    .screenshot({ path: test.info().outputPath("blink-header-390-zoom.png"), scale: "device" });
  // Под полем ввода сообщения не просвечивают: подложка непрозрачна, переход
  // в прозрачность — над полем (без видимого верхнего края)
  const composerFill = await page
    .locator(".g-composer")
    .filter({ visible: true })
    .evaluate((el) => {
      const before = getComputedStyle(el, "::before");
      return `${before.backgroundImage} | top=${before.top}`;
    });
  expect(composerFill).toContain("rgba(7, 7, 11, 0), rgb(7, 7, 11) 20px");
  expect(composerFill).toContain("top=-20px");
});
