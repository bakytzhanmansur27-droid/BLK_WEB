import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { E2E_INSTITUTION } from "../config";
import { E2E } from "../seed";
import { adminDb, login, simulatePendingSchema } from "../helpers";

/**
 * Справки (миграции 20261111120000_group_study_form, 20261111120100_certificates):
 * админ настраивает шаблон (печать и подпись — PNG) → студент получает
 * справку (PDF, sha256 файла = хэш в базе) → /verify/<код> без входа —
 * «Действительна» → админ аннулирует в журнале → «Аннулирована».
 * Без миграций на staging — проверяется код раньше SQL: понятное сообщение
 * вместо ошибки, полный сценарий пропускается.
 */

/** PNG RGBA без зависимостей (печать и подпись для шаблона). */
function png(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      Buffer.from(pixel(x, y)).copy(raw, y * (width * 4 + 1) + 1 + x * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Круглая синяя печать: два кольца на прозрачном фоне. */
const stamp = () =>
  png(240, 240, (x, y) => {
    const r = Math.hypot(x - 120, y - 120);
    const ink =
      (r > 108 && r < 116) || (r > 84 && r < 88) || (r < 22 && r > 18);
    return ink ? [36, 64, 160, 210] : [0, 0, 0, 0];
  });

/** Подпись: синусоида на прозрачном фоне. */
const signature = () =>
  png(320, 110, (x, y) => {
    const line = 55 + 30 * Math.sin(x / 22) * Math.exp(-x / 400);
    return Math.abs(y - line) < 2.2 && x > 16 && x < 300
      ? [20, 30, 90, 255]
      : [0, 0, 0, 0];
  });

const pending = async () => {
  const { error } = await adminDb()
    .from("certificate_templates")
    .select("institution_id")
    .limit(1);
  return ["PGRST205", "42P01"].includes(error?.code ?? "");
};

const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

test("справки до миграции: вместо ошибки — «появится после обновления базы данных»", async ({
  page,
}, testInfo) => {
  await simulatePendingSchema(page, {
    tables: ["certificates", "certificate_templates"],
    rpcs: ["certificates_configured"],
  });
  await login(page, "student");
  await page.goto("/student#certificates");
  await expect(
    page.getByText(/Функция появится после обновления базы данных/),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("certificates-before-migration.png"),
  });
});

test("справки: шаблон → справка студента → проверка → аннулирование → «Аннулирована»", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(
    await pending(),
    "на staging не применены миграции 20261111120000_group_study_form и 20261111120100_certificates",
  );
  test.setTimeout(300_000);
  const db = adminDb();

  await test.step("чистый старт: без шаблона и справок, форма обучения группы", async () => {
    // Секретный ключ: строки справок удаляет только сервер (реестр)
    await db
      .from("certificates")
      .delete()
      .eq("institution_id", E2E_INSTITUTION);
    await db
      .from("certificate_templates")
      .delete()
      .eq("institution_id", E2E_INSTITUTION);
    // Только форма обучения: специальность у группы уже своя (сид)
    const { error } = await db
      .from("groups")
      .update({ study_form: "full_time" })
      .eq("institution_id", E2E_INSTITUTION)
      .eq("id", E2E.group);
    expect(error).toBeNull();
  });

  await test.step("админ: шаблон, подписант, печать и подпись, PDF-образец", async () => {
    await login(page, "admin");
    await page.goto("/institution#certificates");
    await expect(page.getByText(/Шаблон ещё не сохранён/)).toBeVisible();
    await page.getByLabel("ФИО", { exact: true }).fill("Жумабаев А. К.");
    await page
      .getByLabel("Должность")
      .fill("Заместитель директора по учебной работе");
    const text = page.getByLabel("Текст справки");
    await text.click();
    await text.press("End");
    await text.pressSequentially(" Учебный год: ");
    await page.getByRole("button", { name: "{учебный год}" }).click();
    await expect(text).toHaveValue(/Учебный год: \{учебный год\}$/);
    await page.getByLabel("Печать").setInputFiles({
      name: "stamp.png",
      mimeType: "image/png",
      buffer: stamp(),
    });
    await page.getByLabel("Подпись").setInputFiles({
      name: "signature.png",
      mimeType: "image/png",
      buffer: signature(),
    });
    await expect(page.getByRole("img", { name: "Печать" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Подпись" })).toBeVisible();
    // По умолчанию — первый по алфавиту; нужен студент сценария
    await page
      .getByLabel("Студент для предпросмотра")
      .selectOption(E2E.students.me);
    const preview = page.getByLabel("Предпросмотр справки");
    await expect(preview).toContainText(E2E.names.me.split(" ")[1]);
    await expect(preview).toContainText("форма обучения — очная");

    const sample = page.waitForEvent("download");
    await page.getByRole("button", { name: "Скачать PDF-образец" }).click();
    await (await sample).saveAs(testInfo.outputPath("certificate-sample.pdf"));

    await page.getByRole("button", { name: "Сохранить шаблон" }).click();
    await expect(
      toast(page, "Шаблон сохранён — студенты могут получать справки"),
    ).toBeVisible();
    await expect(page.getByText(/Справки настроены/)).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("certificates-admin-template.png"),
      fullPage: true,
    });
  });

  let code = "";
  let number = "";
  const studentContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    reducedMotion: "reduce",
  });
  const student = await studentContext.newPage();
  await test.step("студент: «Получить справку» — сразу PDF, справка в списке", async () => {
    await login(student, "student");
    await student.goto("/student#certificates");
    const download = student.waitForEvent("download");
    await student.getByRole("button", { name: "Получить справку" }).click();
    const file = await download;
    const path = testInfo.outputPath("certificate.pdf");
    await file.saveAs(path);
    const bytes = readFileSync(path);
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    const { data: row } = await db
      .from("certificates")
      .select("number, code, pdf_sha256, status, fields")
      .eq("institution_id", E2E_INSTITUTION)
      .order("issued_at", { ascending: false })
      .limit(1)
      .single();
    expect(row).toBeTruthy();
    code = row!.code as string;
    number = row!.number as string;
    expect(number).toMatch(/^\d{4}\/\d{6}$/);
    // Хэш в базе — ровно от того файла, что скачал студент
    expect(row!.pdf_sha256).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
    expect(JSON.stringify(row!.fields)).not.toMatch(/iin/i);

    const list = student.getByRole("region", { name: "Мои справки" });
    await expect(list.getByText(`№ ${number}`)).toBeVisible();
    await expect(list.getByText("Действительна")).toBeVisible();
    await student.screenshot({
      path: testInfo.outputPath("certificates-student-list.png"),
    });
  });

  const guestContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
  });
  const guest = await guestContext.newPage();
  await test.step("проверка без входа: «Действительна», ФИО с маской; неизвестный код", async () => {
    await guest.goto(`/verify/${code}`);
    const result = guest.getByRole("region", { name: "Результат проверки" });
    await expect(result.getByText("Действительна")).toBeVisible();
    await expect(result.getByText(`№ ${number}`)).toBeVisible();
    // «Тестова Айгерим» → «Айгерим Т.»: фамилия — инициалом
    const [surname, name] = E2E.names.me.split(" ");
    await expect(result.getByText(`${name} ${surname[0]}.`)).toBeVisible();
    await expect(guest.getByText(surname)).toHaveCount(0);
    await guest.screenshot({
      path: testInfo.outputPath("verify-valid.png"),
      fullPage: true,
    });

    await guest.goto("/verify/ZZZZZZZZZZZZZZZZZZZZ");
    await expect(guest.getByText("Справка не найдена")).toBeVisible();
  });

  await test.step("админ: журнал — аннулировать с причиной", async () => {
    await page.goto("/certificates");
    const row = page.getByRole("row").filter({ hasText: `№ ${number}` });
    await expect(row.getByText(E2E.names.me)).toBeVisible();
    await row
      .getByRole("button", { name: `Аннулировать справку № ${number}` })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Аннулировать" }).click();
    await expect(dialog.getByText(/Укажите причину/)).toBeVisible();
    await dialog.getByLabel("Причина").fill("Выдана для проверки E2E");
    await dialog.getByRole("button", { name: "Аннулировать" }).click();
    await expect(toast(page, `Справка № ${number} аннулирована`)).toBeVisible();
    await expect(row.getByText("Аннулирована")).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("certificates-admin-journal.png"),
      fullPage: true,
    });
    const { data: audit } = await db
      .from("audit_log")
      .select("id")
      .eq("institution_id", E2E_INSTITUTION)
      .eq("table_name", "certificates")
      .eq("action", "UPDATE");
    expect(audit?.length).toBeGreaterThan(0);
  });

  await test.step("проверка снова: «Аннулирована»; у студента — тоже", async () => {
    await guest.goto(`/verify/${code}`);
    const result = guest.getByRole("region", { name: "Результат проверки" });
    await expect(result.getByText("Аннулирована")).toBeVisible();
    await guest.screenshot({
      path: testInfo.outputPath("verify-revoked.png"),
      fullPage: true,
    });
    await student.reload();
    await expect(
      student
        .getByRole("region", { name: "Мои справки" })
        .getByText("Аннулирована"),
    ).toBeVisible();
  });

  await studentContext.close();
  await guestContext.close();
});
