import { expect, test } from "@playwright/test";
import { login } from "../helpers";

/**
 * Вложения Blink в веб-кабинете (/student#blink): скрепка, без «Камеры»
 * (мышь — съёмки нет), превью, сообщение с фото и плашка «Blink». Storage и
 * ответ ИИ подменены в браузере — сценарий не зависит от миграции на
 * staging (настоящая загрузка — blink-attachments.phone.spec.ts).
 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("веб: скрепка без камеры, фото в сообщении, плашка Blink", async ({
  page,
}) => {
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
          ? { url: "/object/upload/sign/blink-attachments/x?token=e2e" }
          : { Key: "x" },
    });
  });
  await page.route("**/api/ai/blink", (route) =>
    route.fulfill({
      json: { text: "На фото — схема цепи. Давай разберём, как течёт ток." },
    }),
  );

  await login(page, "student");
  await page.goto("/student#blink");
  const composer = page.getByLabel("Вопрос для Blink");
  await expect(composer).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: test.info().outputPath("blink-web-empty.png") });

  await page.getByRole("button", { name: "Прикрепить файл" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Фото" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Файл" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Камера" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("blink-web-menu.png") });
  await page.keyboard.press("Escape");

  await page
    .locator('input[data-blink-input="photo"]')
    .first()
    .setInputFiles({ name: "skhema.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator("[data-blink-drafts] li")).toHaveCount(1);
  await expect(page.locator("[data-blink-drafts] [aria-busy]")).toHaveCount(0);
  // Только файл, без текста — тоже можно отправить
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText("На фото — схема цепи")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Открыть фото «skhema\.png»/ }),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("blink-web-message.png"),
  });
});
