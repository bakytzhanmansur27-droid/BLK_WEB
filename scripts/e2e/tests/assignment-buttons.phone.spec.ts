import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * Карточка задания у студента (мобилка, «Учёба»): «Прикрепить файл» и
 * «Сдать» — одной высоты (44–48 px), поровну по ширине, текст в одну строку
 * на 320–430 px (пилот 27.11: «Прикрепить файл» переносился на 2 строки и
 * становился выше «Сдать»). Узкая карточка — «Файл» со скрепкой.
 *
 *   npm run test:e2e -- --project=phone -g "кнопки задания"
 */

const WIDTHS = [320, 360, 390, 430];

async function openStudy(page: Page) {
  await page.goto("/m/student");
  await page.getByRole("button", { name: /^Учёба/ }).click();
  const subject = page
    .getByRole("button", { name: /Алгоритмы/ })
    .filter({ visible: true })
    .last();
  if ((await subject.getAttribute("aria-expanded")) !== "true") await subject.click();
}

test("кнопки задания: одной высоты, поровну, в одну строку на 320–430 px", async ({
  page,
}) => {
  await login(page, "student");
  for (const width of WIDTHS) {
    await test.step(`${width} px`, async () => {
      await page.setViewportSize({ width, height: 844 });
      await openStudy(page);
      const row = page.locator("[data-solution-actions]").filter({ visible: true }).first();
      await expect(row).toBeVisible();
      await row.scrollIntoViewIfNeeded();
      const m = await row.evaluate((el) =>
        [...el.querySelectorAll<HTMLButtonElement>("button")].slice(0, 2).map((b) => {
          const r = b.getBoundingClientRect();
          // Видимая подпись: одна строка — одна «коробка» текста
          const label = [...b.querySelectorAll("span")].find(
            (s) => getComputedStyle(s).display !== "none",
          );
          const lines = label ? label.getClientRects().length : 0;
          const lineHeight = label ? parseFloat(getComputedStyle(label).lineHeight) : 0;
          const labelHeight = label ? label.getBoundingClientRect().height : 0;
          return {
            w: r.width,
            h: r.height,
            lines,
            wrapped: labelHeight > lineHeight * 1.5,
            text: label?.textContent ?? "",
          };
        }),
      );
      expect(m).toHaveLength(2);
      const [attach, submit] = m;
      expect(attach.h).toBeGreaterThanOrEqual(44);
      expect(attach.h).toBeLessThanOrEqual(48);
      expect(Math.abs(attach.h - submit.h)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(attach.w - submit.w)).toBeLessThanOrEqual(1);
      for (const b of m) {
        expect(b.wrapped, `${width}: «${b.text}» перенесён`).toBe(false);
        expect(b.lines).toBe(1);
      }
      expect(["Прикрепить файл", "Файл", "Заменить файл"]).toContain(attach.text);
      await page.screenshot({
        path: test.info().outputPath(`assignment-buttons-${width}.png`),
      });
    });
  }
});
