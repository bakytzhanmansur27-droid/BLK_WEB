import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_BASE, E2E_EMAIL, type E2ERole } from "../config";
import { login, setAccountLocale } from "../helpers";

/**
 * Интерфейс не выделяется (globals.css), поля и [data-selectable] — да.
 * Выделение — двойным кликом: синтетический long-press в Chromium с эмуляцией
 * телефона не выделяет текст даже без наших стилей, сам жест и меню iOS
 * проверяются руками на устройстве. Свайп — настоящий, через CDP.
 */
const userSelect = (el: Locator) =>
  el.evaluate((node) => getComputedStyle(node).userSelect);

const selected = (page: Page) =>
  page.evaluate(() => window.getSelection()?.toString() ?? "");

/** Выделение после двойного клика в середину элемента. */
async function selectByDoubleClick(page: Page, el: Locator) {
  // По центру: снизу экран закрывает навигация
  await el.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const box = await el.boundingBox();
  if (!box) throw new Error("Элемент не на экране");
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await page.mouse.dblclick(
    box.x + Math.min(box.width / 2, 40),
    box.y + box.height / 2,
  );
  return selected(page);
}

async function swipeLeft(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number) => [{ x, y: 420 }];
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: point(320),
  });
  for (let x = 300; x >= 60; x -= 40)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(x),
    });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

const navButton = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("button", { name });

test("студент: выделяется только нужное, текст виден читалкам", async ({
  page,
}) => {
  await login(page, "student");
  await navButton(page, "Профиль").click();

  const email = page
    .getByText(E2E_EMAIL.student, { exact: true })
    .filter({ visible: true })
    .first();
  await expect(email).toBeVisible();
  expect(await userSelect(email)).toBe("text");
  expect(await selectByDoubleClick(page, email)).not.toBe("");

  const plain = page
    .getByText("Основа обучения")
    .filter({ visible: true })
    .first();
  expect(await userSelect(plain)).toBe("none");
  expect(await selectByDoubleClick(page, plain)).toBe("");

  // Читалка получает тот же текст: имя роли считается из дерева доступности
  await expect(page.getByRole("link", { name: /Полная версия/ })).toBeVisible();
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.body).getPropertyValue(
        "-webkit-tap-highlight-color",
      ),
    ),
  ).toBe("rgba(0, 0, 0, 0)");
});

test("свайп между экранами и нажатия работают как прежде", async ({ page }) => {
  await login(page, "student");
  const grades = page
    .getByRole("button", { name: /Все тесты/ })
    .filter({ visible: true });
  await expect(navButton(page, "Главная")).toBeVisible();
  await expect(grades).toHaveCount(0);
  await swipeLeft(page);
  await expect(grades).toBeVisible();
  await navButton(page, "Главная").click();
  await expect(grades).toHaveCount(0);
});

test("поля ввода принимают текст и выделяются; публичные страницы — как были", async ({
  page,
}) => {
  await page.goto("/login");
  const field = page.getByLabel("Логин или email");
  await field.fill("student@example.com");
  expect(await userSelect(field)).toBe("text");
  await field.selectText();
  expect(
    await field.evaluate((el: HTMLInputElement) =>
      el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0),
    ),
  ).toBe("student@example.com");
  expect(await userSelect(page.getByRole("heading").first())).toBe("none");

  await page.goto("/");
  expect(await userSelect(page.getByRole("heading").first())).toBe("text");
  await page.goto("/verify");
  expect(await userSelect(page.getByRole("heading").first())).toBe("text");
});

test.describe("390 px: ни один экран навигации не шире телефона", () => {
  const roles: [E2ERole, string][] = [
    ["student", "/m/student"],
    ["teacher", "/m/teacher"],
  ];
  for (const [role, home] of roles) {
    test.afterEach(() => setAccountLocale(role, "ru"));

    test(`${role}: ru, kk, en`, async ({ page, context }) => {
      await login(page, role);
      for (const locale of ["ru", "kk", "en"]) {
        await setAccountLocale(role, locale);
        await context.addCookies([
          { name: "blk_locale", value: locale, url: E2E_BASE },
        ]);
        await page.goto(home);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        const nav = page.getByRole("navigation").getByRole("button");
        await expect(nav.nth(4)).toBeVisible();
        // Третья кнопка — QR: камера и окно, не экран
        for (const index of [0, 1, 3, 4]) {
          await nav.nth(index).click();
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(overflow, `${locale}, кнопка ${index}`).toBeLessThanOrEqual(0);
        }
      }
    });
  }
});
