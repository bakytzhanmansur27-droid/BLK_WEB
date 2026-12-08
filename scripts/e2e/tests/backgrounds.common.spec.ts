import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_EMAIL } from "../config";
import {
  adminDb,
  login,
  openSettingsSection,
  simulatePendingSchema,
} from "../helpers";

/**
 * Своё фото фона (миграция 20261208120000_student_background_photo):
 * загрузить (сжимается в браузере до ≤ 1920 px, WebP), ползунки, применить,
 * перезайти без кеша — фото с сервера; заменить — старый файл удалён;
 * «Без фона»; удалить. Телефон — Настройки мобилки, десктоп — вкладка
 * «Настройки» веба. Пока миграция не применена к TEST, сценарий
 * пропускается с этой причиной.
 */
const PENDING =
  "миграция 20261208120000_student_background_photo ещё не применена к TEST";
const BUCKET = "student-backgrounds";

async function migrated() {
  const { error } = await adminDb()
    .from("ui_prefs")
    .select("background_photo")
    .limit(1);
  return !error;
}

async function studentId() {
  const { data, error } = await adminDb()
    .from("profiles")
    .select("id")
    .eq("email", E2E_EMAIL.student)
    .single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

type Row = {
  background_id: string | null;
  background_blur: number;
  background_dim: number;
  background_photo: string | null;
  background_photo_version: number | null;
};

async function savedRow(profileId: string) {
  const { data } = await adminDb()
    .from("ui_prefs")
    .select(
      "background_id, background_blur, background_dim, background_photo, background_photo_version",
    )
    .eq("profile_id", profileId)
    .maybeSingle();
  return data as Row | null;
}

async function files(profileId: string) {
  const { data } = await adminDb().storage.from(BUCKET).list(profileId);
  return (data ?? []).map((f) => ({
    name: f.name,
    size: (f.metadata as { size?: number } | null)?.size ?? 0,
  }));
}

async function cleanup(profileId: string) {
  await adminDb().from("ui_prefs").delete().eq("profile_id", profileId);
  await adminDb()
    .storage.from(BUCKET)
    .remove([`${profileId}/bg.webp`, `${profileId}/bg.jpg`]);
}

/** Большое фото: 3000 × 2000, шум — чтобы сжатие было заметным. */
async function bigPhoto(color: { r: number; g: number; b: number }) {
  const width = 3000;
  const height = 2000;
  const noise = Buffer.alloc(width * height * 3);
  for (let i = 0; i < noise.length; i += 3) {
    const n = (i * 2654435761) % 64;
    noise[i] = Math.min(255, color.r + n);
    noise[i + 1] = Math.min(255, color.g + n);
    noise[i + 2] = Math.min(255, color.b + n);
  }
  return sharp(noise, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 95 })
    .toBuffer();
}

async function openBackgrounds(page: Page, phone: boolean) {
  if (phone) {
    await page.goto("/m/student");
    await page.getByRole("button", { name: "Настройки" }).last().click();
  } else await page.goto("/student#settings");
  await openSettingsSection(page, "Фоны");
}

const layer = (page: Page) => page.locator(".g-bg:not(.g-bg-preview)");

test("студент: своё фото — загрузить, применить, перезайти, заменить, удалить", async ({
  page,
}, info) => {
  test.skip(!(await migrated()), PENDING);
  test.setTimeout(120_000);
  const phone = info.project.name === "phone";
  const profileId = await studentId();
  await cleanup(profileId);
  try {
    await login(page, "student");
    await openBackgrounds(page, phone);
    const scope = page.locator("main, body").first();
    const input = page.getByTestId("background-photo-input").first();

    await test.step("по умолчанию — «Без фона», слоя нет", async () => {
      await expect(
        scope.getByRole("radio", { name: "Без фона" }).filter({ visible: true }),
      ).toHaveAttribute("aria-checked", "true");
      await expect(layer(page)).toHaveCount(0);
    });

    await test.step("загрузить — сжато, в своей папке, сразу применено", async () => {
      await input.setInputFiles({
        name: "photo.jpg",
        mimeType: "image/jpeg",
        buffer: await bigPhoto({ r: 40, g: 90, b: 160 }),
      });
      await expect(page.getByText("Фото загружено и применено")).toBeVisible({
        timeout: 30_000,
      });
      await expect(layer(page)).toHaveAttribute("data-ready", "true");
      const row = await savedRow(profileId);
      expect(row?.background_id).toBe("photo");
      expect(row?.background_photo).toMatch(
        new RegExp(`^${profileId}/bg\\.(webp|jpg)$`),
      );
      const list = await files(profileId);
      expect(list).toHaveLength(1);
      expect(list[0].size).toBeGreaterThan(0);
      expect(list[0].size).toBeLessThanOrEqual(1024 * 1024);
    });

    await test.step("ползунки и «Применить»", async () => {
      await scope
        .getByRole("slider", { name: /Размытие/ })
        .filter({ visible: true })
        .fill("12");
      await scope
        .getByRole("slider", { name: /Затемнение/ })
        .filter({ visible: true })
        .fill("55");
      await scope
        .getByRole("button", { name: "Применить" })
        .filter({ visible: true })
        .click();
      await expect(page.getByText("Фон применён")).toBeVisible();
      await expect
        .poll(async () => {
          const r = await savedRow(profileId);
          return r && [r.background_blur, r.background_dim];
        })
        .toEqual([12, 55]);
    });

    await test.step("перезайти без кеша устройства — фото с сервера", async () => {
      await page.context().clearCookies();
      await page.evaluate(async () => {
        localStorage.clear();
        await caches.delete("blk-bg-v1");
      });
      await login(page, "student");
      await expect(layer(page)).toHaveAttribute("data-ready", "true", {
        timeout: 20_000,
      });
    });

    await test.step("заменить — новая версия, файл один", async () => {
      const before = (await savedRow(profileId))?.background_photo_version;
      await openBackgrounds(page, phone);
      await input.setInputFiles({
        name: "photo2.png",
        mimeType: "image/png",
        buffer: await sharp(await bigPhoto({ r: 160, g: 60, b: 90 }))
          .png()
          .toBuffer(),
      });
      await expect(page.getByText("Фото загружено и применено")).toBeVisible({
        timeout: 30_000,
      });
      await expect
        .poll(async () => (await savedRow(profileId))?.background_photo_version)
        .not.toBe(before);
      expect(await files(profileId)).toHaveLength(1);
    });

    await test.step("«Без фона» — слоя нет, фото остаётся", async () => {
      await scope
        .getByRole("radio", { name: "Без фона" })
        .filter({ visible: true })
        .click();
      await scope
        .getByRole("button", { name: "Применить" })
        .filter({ visible: true })
        .click();
      await expect(layer(page)).toHaveCount(0);
      // Слой убирается сразу, запись в базу — следом
      await expect
        .poll(async () => (await savedRow(profileId))?.background_id ?? null)
        .toBeNull();
      const row = await savedRow(profileId);
      expect(row?.background_photo).not.toBeNull();
    });

    await test.step("удалить — ни файла, ни пути", async () => {
      await scope
        .getByRole("button", { name: "Удалить" })
        .filter({ visible: true })
        .click();
      await expect(page.getByText("Фото удалено")).toBeVisible();
      await expect
        .poll(async () => (await savedRow(profileId))?.background_photo ?? null)
        .toBeNull();
      await expect.poll(() => files(profileId)).toHaveLength(0);
    });
  } finally {
    await cleanup(profileId);
  }
});

test("студент: файл не того типа — понятное сообщение", async ({ page }, info) => {
  test.skip(!(await migrated()), PENDING);
  const phone = info.project.name === "phone";
  await login(page, "student");
  await openBackgrounds(page, phone);
  await page
    .getByTestId("background-photo-input")
    .first()
    .setInputFiles({
      name: "doc.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
  await expect(
    page.getByText("Подойдёт фото в формате JPG, PNG или WebP"),
  ).toBeVisible();
});

test("студент: до миграции — загрузка объясняет, кабинет без фона", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await simulatePendingSchema(page, {
    tables: ["ui_prefs"],
    rpcs: ["set_my_background", "set_my_background_photo"],
  });
  await page.route("**/storage/v1/object/student-backgrounds/**", (route) =>
    route.fulfill({
      status: 400,
      json: { statusCode: "404", error: "Bucket not found", message: "Bucket not found" },
    }),
  );
  await login(page, "student");
  await openBackgrounds(page, phone);
  await page
    .getByTestId("background-photo-input")
    .first()
    .setInputFiles({
      name: "photo.jpg",
      mimeType: "image/jpeg",
      buffer: await bigPhoto({ r: 40, g: 90, b: 160 }),
    });
  await expect(
    page.getByText(/Функция появится после обновления базы данных/),
  ).toBeVisible({ timeout: 30_000 });
  await expect(layer(page)).toHaveCount(0);
});
