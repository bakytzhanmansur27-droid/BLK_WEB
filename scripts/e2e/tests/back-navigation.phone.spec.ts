import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * «Назад» как в приложении: каждый экран мобилки студента — своя запись
 * истории. Кнопка «Назад» браузера (Android, свайп Safari) возвращает на
 * прежний экран, а не закрывает кабинет; «Вперёд» — снова туда; прокрутка
 * прежнего экрана возвращается; страница при этом не перезагружается.
 * Свайп от края — только в приложении с экрана «Домой» (navigator.standalone).
 *
 *   npm run test:e2e -- --project=phone -g "Назад как в приложении"
 */

const title = (page: Page) =>
  page
    .locator(
      "main [data-screen]:not([hidden]):not([data-nav-leaving]) header h1",
    )
    .filter({ visible: true });
const tile = (page: Page, id: string) =>
  page.locator(`[data-open="${id}"]`).filter({ visible: true }).first();

/** Свайп пальцем от левого края главного блока до x. */
async function edgeSwipe(page: Page, to: number) {
  await page.evaluate(async (to) => {
    const main = document.querySelector("main")!;
    const target =
      main.querySelector("[data-screen]:not([hidden])")?.firstElementChild ??
      main;
    const at = (x: number) =>
      new Touch({ identifier: 1, target, clientX: x, clientY: 400 });
    target.dispatchEvent(
      new TouchEvent("touchstart", {
        touches: [at(5)],
        changedTouches: [at(5)],
        bubbles: true,
      }),
    );
    for (let i = 1; i <= 8; i++) {
      const x = 5 + ((to - 5) * i) / 8;
      target.dispatchEvent(
        new TouchEvent("touchmove", {
          touches: [at(x)],
          changedTouches: [at(x)],
          bubbles: true,
          cancelable: true,
        }),
      );
      await new Promise((r) => setTimeout(r, 30));
    }
    target.dispatchEvent(
      new TouchEvent("touchend", {
        touches: [],
        changedTouches: [at(to)],
        bubbles: true,
      }),
    );
  }, to);
}

test("Назад как в приложении: история экранов студента", async ({ page }) => {
  await login(page, "student");
  await expect(page).toHaveURL(/\/m\/student/);
  let loads = 0;
  page.on("load", () => loads++);

  await test.step("Главная → Оценки → «Назад» браузера → «Вперёд»", async () => {
    await tile(page, "grades").click();
    await expect(title(page)).toHaveText("Оценки");
    await expect(page).toHaveURL(/#grades$/);
    await page.goBack();
    await expect(page.getByRole("button", { name: /^GPA/ })).toBeVisible();
    await expect(page).toHaveURL(/\/m\/student$/);
    await page.goForward();
    await expect(title(page)).toHaveText("Оценки");
    await page
      .getByRole("button", { name: "Назад" })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("button", { name: /^GPA/ })).toBeVisible();
  });

  await test.step("Профиль → Справки → «Назад»: прокрутка Профиля на месте", async () => {
    await tile(page, "profile").click();
    await expect(title(page)).toHaveText("Профиль");
    await page.evaluate(() => window.scrollTo(0, 150));
    const y = await page.evaluate(() => window.scrollY);
    await tile(page, "certificates").click();
    await expect(title(page)).toHaveText("Справки");
    await page.goBack();
    await expect(title(page)).toHaveText("Профиль");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
  });

  await test.step("остров «Главная» — к первой записи, без лишних шагов назад", async () => {
    const island = page.getByRole("navigation", { name: "Навигация" });
    await island.getByRole("button", { name: "Главная" }).click();
    await expect(page.getByRole("button", { name: /^GPA/ })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => history.state?.blkDepth))
      .toBe(0);
  });

  expect(loads).toBe(0);
});

test("Назад как в приложении: свайп от края в PWA iPhone", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { get: () => true }),
  );
  await login(page, "student");
  await expect(page).toHaveURL(/\/m\/student/);
  await tile(page, "profile").click();
  await tile(page, "certificates").click();
  await expect(title(page)).toHaveText("Справки");

  // Меньше 35% ширины и медленно — экран возвращается на место
  await edgeSwipe(page, 100);
  await page.waitForTimeout(500);
  await expect(title(page)).toHaveText("Справки");
  // Дальше 35% — «Назад»
  await edgeSwipe(page, 220);
  await expect(title(page)).toHaveText("Профиль");
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelector("main")!.style.transform),
    )
    .toBe("");
  // Слои переходов вернулись в поток: без своих стилей, виден один экран
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main > [data-screen]")]
          .filter(
            (s) =>
              !s.hidden ||
              s.style.cssText ||
              s.hasAttribute("data-nav-leaving"),
          )
          .map((s) => s.dataset.screen),
      ),
    )
    .toEqual(["profile"]);
});

test("Назад как в приложении: запись по якорю (#schedule) — без перезагрузки, вкладка на месте", async ({
  page,
}) => {
  await login(page, "student");
  await expect(page).toHaveURL(/\/m\/student/);
  // Переход по якорю в том же документе: у записи history.state = null
  await page.goto("/m/student#schedule");
  let loads = 0;
  page.on("load", () => loads++);
  await expect(title(page)).toHaveText("Расписание");
  await page.getByRole("tab", { name: "Экзамены" }).click();
  await page
    .locator("#m-schedule-panel-exams")
    .getByRole("button", { name: "Подготовиться" })
    .first()
    .click();
  await expect(title(page)).not.toHaveText("Расписание");
  await page
    .getByRole("button", { name: "Назад" })
    .filter({ visible: true })
    .first()
    .click();
  await expect(title(page)).toHaveText("Расписание");
  await expect(page.getByRole("tab", { name: "Экзамены" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.goForward();
  await expect(title(page)).not.toHaveText("Расписание");
  await page.goBack();
  await expect(title(page)).toHaveText("Расписание");
  expect(loads, "страница не перезагружалась").toBe(0);
});
