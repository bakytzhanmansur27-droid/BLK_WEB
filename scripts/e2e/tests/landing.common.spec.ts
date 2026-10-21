import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * Лендинг на «/» (ru) и «/kk»: открыт без входа, текст hero виден сразу
 * (анимации не прячут его), страница не шире экрана телефона, индексируется
 * только он; вошедшего «/» уводит в кабинет, /welcome — на «/».
 */

// С анимациями, как у обычного посетителя (в остальных сценариях — reduce)
test.use({ reducedMotion: "no-preference" });

/** Прокрутить всю страницу: срабатывают появления секций и демо. */
async function scrollThrough(page: Page) {
  const height = await page.evaluate(
    () => document.documentElement.scrollHeight,
  );
  for (let y = 0; y <= height; y += 400) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(60);
  }
}

test("без входа: «/» — лендинг, hero виден сразу, «Войти» ведёт на /login", async ({
  page,
}) => {
  const res = await page.request.get("/", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["x-robots-tag"]).toBeUndefined();

  await page.goto("/", { waitUntil: "commit" });
  // Не дожидаясь загрузки скриптов: заголовок, логотип и кнопки уже видны
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/Вся учёба/, { timeout: 5_000 });
  await expect(title).toBeVisible();
  const opacity = await title.evaluate((el) => getComputedStyle(el).opacity);
  expect(opacity).toBe("1");
  await expect(
    page.getByRole("img", { name: "Blvck.App" }).first(),
  ).toBeVisible();
  const cta = page.getByRole("link", { name: "Войти в кабинет" }).first();
  await expect(cta).toBeVisible();
  expect(await page.locator("html").getAttribute("lang")).toBe("ru");

  await page.getByRole("link", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeVisible();
});

test("375 px: страница не шире экрана — ни сразу, ни после прокрутки", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/", "/kk"]) {
    await page.goto(path);
    const fits = () =>
      page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
    let size = await fits();
    expect(size.scroll, path).toBeLessThanOrEqual(size.inner);
    await scrollThrough(page);
    size = await fits();
    expect(size.scroll, `${path} после прокрутки`).toBeLessThanOrEqual(
      size.inner,
    );
    // «Войти» в шапке целиком на экране
    const box = await page
      .locator("header")
      .getByRole("link", { name: path === "/" ? "Войти" : "Кіру", exact: true })
      .boundingBox();
    expect(box!.x + box!.width, path).toBeLessThanOrEqual(375);
  }
});

test("/kk: казахская версия, переключатель языка, все секции", async ({
  page,
}) => {
  await page.goto("/kk");
  expect(await page.locator("html").getAttribute("lang")).toBe("kk");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Бүкіл оқу/);
  for (const id of ["features", "attendance", "ai", "blink", "scale"])
    await expect(page.locator(`#${id}`)).toHaveCount(1);
  await page.locator("header").getByRole("link", { name: "RU" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Вся учёба/);
});

test("секции и счётчики: после прокрутки видно всё, цифры нагрузки — итоговые", async ({
  page,
}) => {
  await page.goto("/");
  await scrollThrough(page);
  for (const id of ["features", "attendance", "ai", "blink", "scale"]) {
    const heading = page.locator(`#${id}-title`);
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
  }
  const stats = page.locator("[data-count]");
  await stats.first().scrollIntoViewIfNeeded();
  await expect(stats).toHaveText(["600", "400", "200", "0,1"], {
    timeout: 10_000,
  });
  // Отказ Blink в демо — дословный шаблон R3
  await expect(page.locator("#blink")).toContainText("Готовые ответы не дам");
});

test("SEO: robots, sitemap, noindex кабинетов, OG, /welcome → /", async ({
  page,
}) => {
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toMatch(/Disallow: \/api\//);
  expect(robots).toMatch(/Sitemap: .+\/sitemap\.xml/);

  const sitemap = await (await page.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/kk</loc>");
  expect(sitemap).toMatch(/hreflang="kk"/);

  for (const path of ["/login", "/auth/mfa"]) {
    const res = await page.request.get(path, { maxRedirects: 0 });
    expect(res.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
  }

  await page.goto("/");
  const meta = (sel: string) => page.locator(sel).getAttribute("content");
  expect(await meta('meta[name="robots"]')).toBe("index, follow");
  expect(await meta('meta[property="og:image"]')).toMatch(/opengraph-image/);
  expect(await meta('meta[property="og:locale"]')).toBe("ru_RU");
  await expect(
    page.locator('link[rel="alternate"][hreflang="kk"]'),
  ).toHaveAttribute("href", /\/kk$/);
  await page.goto("/login");
  expect(await meta('meta[name="robots"]')).toBe("noindex, nofollow");

  const old = await page.request.get("/welcome", { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers()["location"]).toBe("/");
});

test("вошедший на «/» и «/kk» — сразу в свой кабинет", async ({ page }) => {
  await login(page, "student");
  const home =
    page.viewportSize()!.width < 500 ? /\/m\/student$/ : /\/student$/;
  for (const path of ["/", "/kk"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(home);
  }
});
