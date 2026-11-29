import { expect, test, type Page } from "@playwright/test";
import { E2E_INSTITUTION } from "../config";
import { E2E } from "../seed";
import { adminDb, login } from "../helpers";

/**
 * Кураторская группа (миграция 20261201120000_curator_group), только TEST:
 * админ снимает куратора с группы E2E → у преподавателя нет «Моя группа»;
 * назначает снова → раздел есть: студенты, правка контакта (строка в
 * student_contacts), «Скачать Excel» (файл .xlsx и EXPORT в журнале),
 * подтверждение справки студента (curator_confirmed_at). Синтетические
 * данные сида E2E; в конце — куратор назначен, как в сиде.
 */

const pending = async () => {
  const { error } = await adminDb().from("student_contacts").select("student_id").limit(1);
  return ["PGRST205", "42P01"].includes(error?.code ?? "");
};

const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text }).first();

async function setCuratorInUi(page: Page, teacherId: string | "") {
  await page.goto("/groups");
  await page.getByRole("row").filter({ hasText: E2E.group }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Редактировать" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Куратор").selectOption(teacherId);
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  // После сохранения снова карточка группы — с новым куратором
  await expect(page.getByRole("dialog").getByText(teacherId ? /Куратор: Тестов/ : /Куратор: не назначен/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const curatorOf = async () => {
  const { data } = await adminDb()
    .from("groups")
    .select("curator_id")
    .eq("institution_id", E2E_INSTITUTION)
    .eq("id", E2E.group)
    .single();
  return data?.curator_id ?? null;
};

test("куратор: админ назначает и снимает — раздел «Моя группа» только у куратора, Excel", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const teacherContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    reducedMotion: "reduce",
    acceptDownloads: true,
  });
  const teacher = await teacherContext.newPage();
  try {
    await test.step("админ снимает куратора — у преподавателя нет раздела", async () => {
      await login(page, "admin");
      await setCuratorInUi(page, "");
      expect(await curatorOf()).toBeNull();
      await login(teacher, "teacher");
      await teacher.goto("/teacher");
      await expect(teacher.getByRole("tab", { name: "Ведомость" })).toBeVisible();
      await expect(teacher.getByRole("tab", { name: "Моя группа" })).toHaveCount(0);
      // Прямая ссылка без кураторской группы — «Обзор»
      await teacher.goto("/teacher#curator");
      await expect(teacher.getByRole("tab", { name: "Обзор" })).toHaveAttribute("aria-selected", "true");
    });

    await test.step("админ назначает куратора — колонка в списке групп", async () => {
      await setCuratorInUi(page, E2E.teacher);
      expect(await curatorOf()).toBe(E2E.teacher);
      await expect(page.getByRole("row").filter({ hasText: E2E.group }).first()).toContainText("Тестов А. С.");
      await page.screenshot({ path: testInfo.outputPath("curator-admin-groups.png") });
    });

    await test.step("преподаватель: «Моя группа» — студенты, успеваемость, расписание", async () => {
      await teacher.goto("/teacher#curator");
      await teacher.reload();
      await expect(teacher.getByRole("tab", { name: "Моя группа" })).toHaveAttribute("aria-selected", "true");
      const panel = teacher.locator("#curator-panel-students");
      await expect(panel.getByText(E2E.names.me).filter({ visible: true })).toBeVisible();
      await expect(panel.getByText(E2E.names.second).filter({ visible: true })).toBeVisible();
      await teacher.screenshot({ path: testInfo.outputPath("curator-students.png"), fullPage: true });
      await teacher.locator("#curator-tab-progress").click();
      await expect(teacher.locator("#curator-panel-progress").getByText(E2E.names.me)).toBeVisible();
      await teacher.locator("#curator-tab-schedule").click();
      await expect(teacher.locator("#curator-panel-schedule").getByText("Расписание на неделю")).toBeVisible();
    });

    await test.step("«Скачать Excel» — файл .xlsx", async () => {
      const download = teacher.waitForEvent("download");
      await teacher.getByRole("button", { name: "Скачать Excel" }).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/.xlsx$/);
      await file.saveAs(testInfo.outputPath("curator-group.xlsx"));
    });
  } finally {
    await adminDb()
      .from("groups")
      .update({ curator_id: E2E.teacher })
      .eq("institution_id", E2E_INSTITUTION)
      .eq("id", E2E.group);
    await teacherContext.close();
  }
});

test("куратор (после миграции): контакт, журнал выгрузки, подтверждение справки", async ({
  page,
  browser,
}, testInfo) => {
  void page;
  test.skip(await pending(), "на TEST не применена миграция 20261201120000_curator_group");
  test.setTimeout(300_000);
  const db = adminDb();

  // Справка студента группы (как от сервера): нужен шаблон учреждения
  let createdTemplate = false;
  let certId = "";
  await test.step("данные: шаблон справки и справка студента, контакты — пусто", async () => {
    await db.from("student_contacts").delete().eq("institution_id", E2E_INSTITUTION);
    const { data: tpl } = await db
      .from("certificate_templates")
      .select("institution_id")
      .eq("institution_id", E2E_INSTITUTION)
      .maybeSingle();
    if (!tpl) {
      const { error } = await db
        .from("certificate_templates")
        .insert({ institution_id: E2E_INSTITUTION, body: "Справка E2E: {ФИО}, группа {группа}" });
      expect(error).toBeNull();
      createdTemplate = true;
    }
    const { data: cert, error } = await db
      .from("certificates")
      .insert({ institution_id: E2E_INSTITUTION, student_id: E2E.students.second })
      .select("id, number")
      .single();
    expect(error).toBeNull();
    certId = cert!.id as string;
  });

  const teacherContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    reducedMotion: "reduce",
    acceptDownloads: true,
  });
  const teacher = await teacherContext.newPage();

  try {
    await test.step("куратор назначен, вход преподавателя", async () => {
      await db
        .from("groups")
        .update({ curator_id: E2E.teacher })
        .eq("institution_id", E2E_INSTITUTION)
        .eq("id", E2E.group);
      await login(teacher, "teacher");
    });

    await test.step("преподаватель: «Моя группа» — студенты группы", async () => {
      await teacher.goto("/teacher#curator");
      await teacher.reload();
      await expect(teacher.getByRole("tab", { name: "Моя группа" })).toHaveAttribute("aria-selected", "true");
      const panel = teacher.locator("#curator-panel-students");
      await expect(panel.getByText(E2E.names.me).filter({ visible: true })).toBeVisible();
      await expect(panel.getByText(E2E.names.second).filter({ visible: true })).toBeVisible();
      await teacher.screenshot({ path: testInfo.outputPath("curator-students.png"), fullPage: true });
    });

    await test.step("правка контакта студента", async () => {
      await teacher
        .getByRole("button", { name: `Изменить контакты: ${E2E.names.me}` })
        .filter({ visible: true })
        .click();
      const dialog = teacher.getByRole("dialog");
      await dialog.getByLabel("Телефон").fill("+7 700 123 45 67");
      await dialog.getByLabel("Контактный email").fill("Parent.E2E@example.com");
      await dialog.getByRole("button", { name: "Сохранить" }).click();
      await expect(toast(teacher, "Контакты сохранены")).toBeVisible();
      const { data } = await db
        .from("student_contacts")
        .select("phone, email")
        .eq("institution_id", E2E_INSTITUTION)
        .eq("student_id", E2E.students.me)
        .single();
      expect(data).toEqual({ phone: "+7 700 123 45 67", email: "parent.e2e@example.com" });
      await expect(teacher.locator("#curator-panel-students").getByText("+7 700 123 45 67")).toBeVisible();
    });

    await test.step("«Скачать Excel» — .xlsx и строка журнала", async () => {
      const since = new Date().toISOString();
      const download = teacher.waitForEvent("download");
      await teacher.getByRole("button", { name: "Скачать Excel" }).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
      await file.saveAs(testInfo.outputPath("curator-group.xlsx"));
      await expect(async () => {
        const { count } = await db
          .from("audit_log")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", E2E_INSTITUTION)
          .eq("action", "EXPORT")
          .eq("table_name", "curator_group")
          .gte("created_at", since);
        expect(count).toBeGreaterThan(0);
      }).toPass({ timeout: 10_000 });
    });

    await test.step("справки: подтвердить справку студента группы", async () => {
      await teacher.locator("#curator-tab-certificates").click();
      const panel = teacher.locator("#curator-panel-certificates");
      const item = panel.getByRole("listitem").filter({ hasText: E2E.names.second }).first();
      await expect(item.getByText("Ждёт подтверждения")).toBeVisible();
      await item.getByRole("button", { name: "Подтвердить" }).click();
      await expect(item.getByText("Подтверждена куратором")).toBeVisible();
      const { data } = await db.from("certificates").select("curator_confirmed_at, status").eq("id", certId).single();
      expect(data?.status).toBe("valid");
      expect(data?.curator_confirmed_at).toBeTruthy();
      await teacher.screenshot({ path: testInfo.outputPath("curator-certificates.png"), fullPage: true });
    });

    await test.step("успеваемость, расписание и оплата открываются", async () => {
      for (const part of ["progress", "schedule", "payments"]) {
        await teacher.locator(`#curator-tab-${part}`).click();
        await expect(teacher.locator(`#curator-panel-${part}`)).toBeVisible();
      }
      await teacher.locator("#curator-tab-progress").click();
      await expect(teacher.locator("#curator-panel-progress").getByText(E2E.names.me)).toBeVisible();
    });
  } finally {
    // Как в сиде: куратор назначен; справка и контакты — убрать
    await db
      .from("groups")
      .update({ curator_id: E2E.teacher })
      .eq("institution_id", E2E_INSTITUTION)
      .eq("id", E2E.group);
    if (certId) await db.from("certificates").delete().eq("id", certId);
    if (createdTemplate)
      await db.from("certificate_templates").delete().eq("institution_id", E2E_INSTITUTION);
    await db.from("student_contacts").delete().eq("institution_id", E2E_INSTITUTION);
    await teacherContext.close();
  }
});
