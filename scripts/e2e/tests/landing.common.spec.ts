import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * Лендинг на «/» (ru), «/kk» и «/en»: открыт без входа, текст hero виден сразу,
 * страница не шире экрана телефона, якоря работают, индексируется только он;
 * вошедшего уводит в кабинет, /welcome — на «/».
 */

// С анимациями, как у обычного посетителя (в остальных сценариях — reduce)
test.use({ reducedMotion: "no-preference" });

const PAGES = [
  { path: "/", lang: "ru", title: /Весь учебный процесс/, login: "Войти" },
  { path: "/kk", lang: "kk", title: /Бүкіл оқу процесі/, login: "Кіру" },
  {
    path: "/en",
    lang: "en",
    title: /entire academic process/,
    login: "Log in",
  },
] as const;

const SECTIONS = [
  "roles",
  "unique",
  "brand",
  "security",
  "start",
  "founder",
  "faq",
  "contacts",
];

/** Прокрутить всю страницу: срабатывают появления разделов. */
async function scrollThrough(page: Page) {
  const height = await page.evaluate(
    () => document.documentElement.scrollHeight,
  );
  for (let y = 0; y <= height; y += 400) {
    await page.evaluate(
      (v) => window.scrollTo({ top: v, behavior: "instant" }),
      y,
    );
    await page.waitForTimeout(120);
  }
}

const isPhone = (page: Page) => page.viewportSize()!.width < 640;

/** Раздел из шапки: на телефоне — через меню. */
async function openSection(page: Page, name: string) {
  if (page.viewportSize()!.width < 1100)
    await page.locator("header summary").click();
  await page
    .locator("header")
    .getByRole("link", { name, exact: true })
    .filter({ visible: true })
    .click();
}

for (const p of PAGES)
  test(`${p.path}: открыт без входа, hero виден сразу, все разделы`, async ({
    page,
  }) => {
    const res = await page.request.get(p.path, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["x-robots-tag"]).toBeUndefined();

    await page.goto(p.path, { waitUntil: "commit" });
    // Не дожидаясь загрузки скриптов: заголовок и логотип уже видны
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveText(p.title, { timeout: 5_000 });
    expect(await title.evaluate((el) => getComputedStyle(el).opacity)).toBe(
      "1",
    );
    await expect(
      page.getByRole("img", { name: "Blvck.App" }).first(),
    ).toBeVisible();
    expect(await page.locator("html").getAttribute("lang")).toBe(p.lang);
    for (const id of SECTIONS)
      await expect(page.locator(`#${id}`)).toHaveCount(1);
    // Ролика пока нет
    await expect(page.locator("#video")).toHaveCount(0);
  });

test("шапка при прокрутке целиком на экране, с отступом сверху", async ({
  page,
}) => {
  await page.goto("/");
  const bar = page.locator("header > div");
  const height = await page.evaluate(
    () => document.documentElement.scrollHeight,
  );
  for (const y of [0, 900, height / 2, height]) {
    await page.evaluate(
      (v) => window.scrollTo({ top: v, behavior: "instant" }),
      y,
    );
    const box = (await bar.boundingBox())!;
    expect(box.y, `scroll ${y}`).toBeGreaterThanOrEqual(8);
    expect(box.x, `scroll ${y}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
});

test("hero: окно позади телефона, контент окна телефоном не закрыт", async ({
  page,
}) => {
  for (const width of [1920, 1440, 1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const result = await page.locator("[data-hero-art]").evaluate((art) => {
      const [win, phone] = [...art.children].map((e) =>
        e.getBoundingClientRect(),
      );
      const content = art.children[0].querySelector("div:last-child")!;
      const lastText = [...content.querySelectorAll("span,b")]
        .map((e) => e.getBoundingClientRect().right)
        .sort((a, b) => b - a)[0];
      return { overlap: win.right - phone.left, gap: phone.left - lastText };
    });
    expect(result.overlap, `${width}`).toBeLessThanOrEqual(32);
    expect(result.gap, `${width}`).toBeGreaterThan(0);
  }
});

test("hero на телефоне: окна нет, телефон целиком в своей колонке", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const art = page.locator("[data-hero-art]");
  await expect(art.locator("> *").first()).toBeHidden();
  const box = (await art.locator("> *").nth(1).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test("«Главная» на макетах: как в приложении и без обрезанных подписей", async ({
  page,
}) => {
  await page.goto("/");
  const hero = page.locator("section:has(h1)");
  for (const text of [
    "ИС-2401 · 1 курс",
    "Через 25 мин",
    "Ахметова А.",
    "Blink AI",
    "Ваш ассистент",
    "Зачётка и итоги",
    "Последний 85/100",
    "Данные и справки",
    "Главная",
    "Оплата",
  ])
    await expect(hero).toContainText(text);
  await expect(hero).toContainText("3.82");
  await expect(
    page.locator("#brand").getByText("Blink AI", { exact: true }),
  ).toBeAttached();
  // Рамок-неона на экране две: карточка пары и Blink
  await expect(hero.locator(".g-rim")).toHaveCount(2);
});

test("переключатель цвета: макет перекрашивается, hero и страница — нет", async ({
  page,
}) => {
  await page.goto("/");
  const brand = page.locator("#brand");
  await brand.scrollIntoViewIfNeeded();
  const colors = () =>
    page.evaluate(() => {
      const css = (
        el: Element | null,
        prop: "color" | "boxShadow" | "backgroundImage",
      ) => (el ? getComputedStyle(el)[prop] : "");
      const read = (root: Element) => ({
        blink: css(root.querySelector(".g-tile.g-neon"), "boxShadow"),
        blinkIcon: css(root.querySelector(".g-tile.g-neon svg"), "color"),
        qr: css(root.querySelector(".g-island-qr-face"), "boxShadow"),
        bar: css(root.querySelector(".g-bar > i"), "backgroundImage"),
        gpa: css(root.querySelector("[data-home-gpa]"), "color"),
        active: css(root.querySelector(".g-island-on"), "color"),
        online: css(root.querySelector(".g-online-dot"), "color"),
      });
      return {
        stage: read(document.querySelector("[data-accent]")!),
        hero: read(document.querySelector("section:has(h1)")!),
        button: css(
          document.querySelector("header a[href='#contacts']"),
          "backgroundImage",
        ),
      };
    });
  await page.getByRole("radio", { name: "Зелёный" }).check({ force: true });
  await expect(page.locator("[data-accent]")).toHaveAttribute(
    "data-accent",
    "mint",
  );
  const green = await colors();
  await page.getByRole("radio", { name: "Коралловый" }).check({ force: true });
  await expect(page.locator("[data-accent]")).toHaveAttribute(
    "data-accent",
    "coral",
  );
  const coral = await colors();
  for (const key of [
    "blink",
    "blinkIcon",
    "qr",
    "bar",
    "gpa",
    "active",
  ] as const)
    expect(coral.stage[key], key).not.toBe(green.stage[key]);
  expect(coral.stage.online).toBe(green.stage.online);
  expect(coral.hero).toEqual(green.hero);
  expect(coral.button).toBe(green.button);
  expect(coral.stage.blink).not.toBe(coral.hero.blink);
});

test("«Оценки»: та же рамка, что в hero, экран как в кабинете", async ({
  page,
}) => {
  await page.goto("/");
  const phones = page.locator('[class$="__phone"]').filter({ visible: true });
  await expect(phones).toHaveCount(3);
  const ratios = await phones.evaluateAll((list) =>
    list.map((el) => {
      const r = el.getBoundingClientRect();
      return Math.round((r.width / r.height) * 1000) / 1000;
    }),
  );
  expect(new Set(ratios).size).toBe(1);
  const panel = page.locator("#panel-student");
  for (const text of ["Хорошист", "Калькулятор", "30 кредитов · 7 предметов"])
    await expect(panel).toContainText(text);
  await expect(panel).toContainText("3.82");
});

test("окно hero: вкладки переключаются, высота не меняется", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const window = page.getByRole("group", {
    name: "Макет веб-кабинета студента",
  });
  const tabs = window.getByRole("tab");
  await expect(tabs).toHaveCount(3);
  const height = async () => (await window.boundingBox())!.height;
  const start = await height();

  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "false");
  const panel = window.locator("[role=tabpanel][data-active]");
  await expect(panel).toHaveCount(1);
  await expect(panel).toContainText("Алгоритмы");
  await expect(panel).toContainText("Ауд. 402");
  await expect(panel).toContainText("10:00");
  expect(await height()).toBe(start);

  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(2)).toBeFocused();
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("3.82");
  await expect(panel).toContainText("97");
  expect(await height()).toBe(start);

  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(0)).toBeFocused();
  await expect(panel).toContainText("Лабораторная 4");
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(2)).toBeFocused();

  // Неактивные вкладки приглушены одинаково
  await tabs.nth(2).click();
  await page.mouse.move(0, 0);
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all(
        [0, 1].map((i) =>
          tabs.nth(i).evaluate((el) => getComputedStyle(el).color),
        ),
      );
      return a === b;
    })
    .toBe(true);
});

test("окно hero: подпись посещаемости в одну строку", async ({ page }) => {
  for (const width of [1440, 1280, 1200, 1024, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const label = page
      .locator("section:has(h1)")
      .getByText("Посещаемость", { exact: true });
    const box = (await label.boundingBox())!;
    expect(box.height, `${width}`).toBeLessThan(24);
  }
});

test("основатель: текст, подпись, ТарГУ, свидетельство", async ({ page }) => {
  await page.goto("/");
  const founder = page.locator("#founder");
  await expect(founder).toContainText("спроектирован и разработан мной с нуля");
  await expect(founder).toContainText("Основатель и разработчик Blvck.App");
  await expect(founder).toContainText("Студент ТарГУ им. М.Х. Дулати");
  await expect(founder).toContainText("№ 80595 от 02.11.2026");
});

test("«Войти» ведёт на вход", async ({ page }) => {
  await page.goto("/");
  await page
    .locator("header")
    .getByRole("link", { name: "Войти", exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeVisible();
});

test("375 px: страница не шире экрана, «Войти» целиком на экране", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const p of PAGES) {
    await page.goto(p.path);
    const fits = () =>
      page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
    let size = await fits();
    expect(size.scroll, p.path).toBeLessThanOrEqual(size.inner);
    await scrollThrough(page);
    size = await fits();
    expect(size.scroll, `${p.path} после прокрутки`).toBeLessThanOrEqual(
      size.inner,
    );
    const box = await page
      .locator("header")
      .getByRole("link", { name: p.login, exact: true })
      .boundingBox();
    expect(box!.x + box!.width, p.path).toBeLessThanOrEqual(375);
  }
});

test("якоря шапки ведут к разделам", async ({ page }) => {
  await page.goto("/");
  for (const [name, id] of [
    ["Безопасность", "security"],
    ["Вопросы", "faq"],
    ["Возможности", "roles"],
  ]) {
    await openSection(page, name);
    await expect(page).toHaveURL(new RegExp(`#${id}$`));
    await expect(page.locator(`#${id} h2`).first()).toBeInViewport();
  }
  await page.getByRole("link", { name: "Связаться" }).first().click();
  await expect(page).toHaveURL(/#contacts$/);
  await expect(page.locator("#contacts-title")).toBeInViewport();
});

test("появление при прокрутке: разделы становятся видимыми", async ({
  page,
}) => {
  await page.goto("/");
  await scrollThrough(page);
  for (const id of SECTIONS) {
    const heading = page.locator(`#${id}`).getByRole("heading").first();
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
    await expect
      .poll(() =>
        heading.evaluate((el) => {
          const box = el.closest("[data-reveal]");
          return box ? getComputedStyle(box).opacity : "1";
        }),
      )
      .toBe("1");
  }
});

test("языки: переключатель в шапке и на /kk, /en", async ({ page }) => {
  await page.goto("/kk");
  if (isPhone(page)) await page.locator("header summary").click();
  await page
    .locator("header")
    .getByRole("link", { name: "EN", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /entire academic process/,
  );
  expect(await page.locator("html").getAttribute("lang")).toBe("en");
});

test("роли переключаются, макет перекрашивается, страница остаётся розовой", async ({
  page,
}) => {
  await page.goto("/");
  const roles = page.locator("#roles");
  await roles.scrollIntoViewIfNeeded();
  await page.getByRole("tab", { name: "Преподаватель" }).click();
  await expect(roles.getByRole("tabpanel")).toContainText("Ведомость");
  await page.getByRole("tab", { name: "Администрация" }).click();
  await expect(roles.getByRole("tabpanel")).toContainText("Логотип и цвета");

  const stage = page.locator("[data-accent]");
  await stage.scrollIntoViewIfNeeded();
  const accent = (selector: string) =>
    page
      .locator(selector)
      .evaluate((el) =>
        getComputedStyle(el).getPropertyValue("--color-blk-accent").trim(),
      );
  await page.getByRole("radio", { name: "Зелёный" }).check({ force: true });
  await expect(stage).toHaveAttribute("data-accent", "mint");
  expect(await accent("[data-accent]")).toBe("#a8dcc4");
  expect(await accent("[data-landing]")).toBe("#f47fc4");
});

test("честные тексты: QR — без распознавания лица, Казахстан — в планах", async ({
  page,
}) => {
  await page.goto("/");
  const body = await page.locator("[data-landing]").textContent();
  expect(body).not.toMatch(/Face ID|распознавани|сканирование лица/i);
  await expect(page.locator("#security")).toContainText("Планируется");
  await expect(page.locator("#unique-title")).toHaveText("Особенности");
});

test("Instagram не задан, WhatsApp скрыт: почта и Telegram на месте", async ({
  page,
}) => {
  for (const p of PAGES) {
    await page.goto(p.path);
    await expect(page.locator('a[href*="instagram.com"]')).toHaveCount(0);
    const ld = await page
      .locator('script[type="application/ld+json"]')
      .textContent();
    expect(ld).not.toContain("instagram.com");
    const contacts = page.locator("#contacts li a");
    await expect(contacts).toHaveCount(2);
    await expect(contacts.nth(0)).toHaveAttribute("href", /^mailto:/);
    await expect(contacts.nth(1)).toHaveAttribute("href", /t\.me/);
    await expect(page.locator('a[href*="wa.me"]')).toHaveCount(0);
  }
});

test("SEO: robots, sitemap, hreflang, JSON-LD, noindex кабинетов, /welcome → /", async ({
  page,
}) => {
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toMatch(/Disallow: \/api\//);
  expect(robots).toMatch(/Sitemap: .+\/sitemap\.xml/);

  const sitemap = await (await page.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/kk</loc>");
  expect(sitemap).toContain("/en</loc>");
  expect(sitemap).toMatch(/hreflang="en"/);

  for (const path of ["/login", "/auth/mfa"]) {
    const res = await page.request.get(path, { maxRedirects: 0 });
    expect(res.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
  }

  await page.goto("/en");
  const meta = (sel: string) => page.locator(sel).getAttribute("content");
  expect(await meta('meta[name="robots"]')).toBe("index, follow");
  expect(await meta('meta[property="og:image"]')).toMatch(
    /\/en\/opengraph-image/,
  );
  expect(await meta('meta[property="og:locale"]')).toBe("en_US");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/en$/,
  );
  for (const [lang, href] of [
    ["ru", /:\d+\/?$/],
    ["kk", /\/kk$/],
    ["en", /\/en$/],
    ["x-default", /:\d+\/?$/],
  ] as const)
    await expect(
      page.locator(`link[rel="alternate"][hreflang="${lang}"]`),
    ).toHaveAttribute("href", href);
  const ld = await page
    .locator('script[type="application/ld+json"]')
    .textContent();
  const types = (JSON.parse(ld!) as { "@graph": { "@type": string }[] })[
    "@graph"
  ].map((n) => n["@type"]);
  expect(types).toEqual(["Organization", "SoftwareApplication"]);

  await page.goto("/login");
  expect(await meta('meta[name="robots"]')).toBe("noindex, nofollow");

  const old = await page.request.get("/welcome", { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers()["location"]).toBe("/");
});

test("вошедший на лендинге — сразу в своём кабинете", async ({ page }) => {
  await login(page, "student");
  const home =
    page.viewportSize()!.width < 500 ? /\/m\/student$/ : /\/student$/;
  for (const path of ["/", "/kk", "/en"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(home);
  }
});
