import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, type E2ERole } from "../config";
import {
  accountFullName,
  adminDb,
  login,
  openSettingsSection,
  supabaseOrigin,
} from "../helpers";
import { TERMS_VERSION } from "../../../lib/legal/terms";

/**
 * Пользовательское соглашение (миграция 20261119120000_terms_acceptance).
 * Пока миграция не применена к TEST, сценарии с принятием пропускаются;
 * сценарий «до миграции» идёт всегда: app_status без ключей соглашения —
 * экрана нет, текст в настройках открывается.
 *
 * Состояние «не принимал» подставляется в ответ app_status() в браузере,
 * а не в базе: сценарии других файлов под тем же аккаунтом идут параллельно
 * и не должны упереться в экран соглашения. Сам accept_terms идёт в базу.
 */
const PENDING =
  "миграция 20261119120000_terms_acceptance ещё не применена к TEST";

async function migrated() {
  const { error } = await adminDb()
    .from("profiles")
    .select("terms_version")
    .limit(1);
  return !error;
}

/** Ответ app_status: подменить поля соглашения или убрать их (до миграции). */
async function fakeStatus(
  page: Page,
  patch: Record<string, unknown> | "strip",
) {
  await page.route(
    `${supabaseOrigin()}/rest/v1/rpc/app_status`,
    async (route) => {
      // Страница могла уйти дальше (вход, перезагрузка) — ответ уже не нужен
      try {
        const response = await route.fetch();
        const json = await response.json();
        if (patch === "strip") {
          delete json.terms_version;
          delete json.terms_accepted_at;
        } else Object.assign(json, patch);
        await route.fulfill({ response, json });
      } catch {
        await route.continue().catch(() => {});
      }
    },
  );
}

/**
 * Экран принятия (TermsGate). Окно соглашения в настройках — тоже dialog с
 * тем же именем, поэтому экран — по своему атрибуту.
 */
const gate = (page: Page) =>
  page
    .locator("[data-terms-gate]")
    .and(page.getByRole("dialog", { name: "Пользовательское соглашение" }));

/** Строка «Пользовательское соглашение» в настройках своей роли. */
async function openTermsEntry(page: Page, role: E2ERole, phone: boolean) {
  if (role === "admin") {
    await page.goto("/settings");
    await openSettingsSection(page, "О приложении");
  } else if (phone) {
    await page.goto(`/m/${role}`);
    await page
      .getByRole("navigation", { name: "Навигация" })
      .getByRole("button", { name: "Настройки" })
      .click();
    await openSettingsSection(page, "О приложении");
  } else {
    await page.goto(`/${role}#settings`);
    await openSettingsSection(page.locator("#panel-settings"), "Помощь");
  }
  // Строка версии — из package.json
  await expect(page.getByText("0.9.0").filter({ visible: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Пользовательское соглашение" })
    .filter({ visible: true })
    .click();
  return page.getByRole("dialog", { name: "Пользовательское соглашение" });
}

const accountTerms = async (role: E2ERole) => {
  const { data } = await adminDb()
    .from("profiles")
    .select("terms_version, terms_accepted_at")
    .eq("email", E2E_EMAIL[role])
    .single();
  return data as { terms_version: string | null; terms_accepted_at: string };
};

for (const role of ["student", "teacher", "admin"] as const) {
  test(`${role}: до миграции экрана нет, текст — в настройках`, async ({
    page,
  }, info) => {
    const phone = info.project.name === "phone";
    test.skip(role === "admin" && phone, "админка — только десктоп");
    await fakeStatus(page, "strip");
    await login(page, role);
    const dialog = await openTermsEntry(page, role, phone);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(`Версия ${TERMS_VERSION}`)).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "4. Персональные данные" }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Принимаю" })).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(gate(page)).toHaveCount(0);
  });

  test(`${role}: первый вход — соглашение, «Принимаю» пускает в кабинет`, async ({
    page,
  }, info) => {
    const phone = info.project.name === "phone";
    test.skip(role === "admin" && phone, "админка — только десктоп");
    test.skip(!(await migrated()), PENDING);
    await fakeStatus(page, { terms_version: null, terms_accepted_at: null });
    await login(page, role);

    await test.step("экран соглашения поверх кабинета, кабинет недоступен", async () => {
      await expect(gate(page)).toBeVisible();
      await expect(
        gate(page).getByRole("region", { name: "Текст соглашения" }),
      ).toBeVisible();
      await expect(page.locator("[inert]").first()).toBeAttached();
      await expect(
        gate(page).getByRole("button", { name: "Выйти" }),
      ).toBeVisible();
      // Строка согласия над «Принимаю» — с ФИО аккаунта, перенос без обрезки
      const consent = gate(page).locator("[data-terms-consent]");
      await expect(consent).toContainText(/^Я, .+ ознакомился\(-ась\)/);
      const name = await accountFullName(role);
      expect(name, "ФИО аккаунта").not.toBe("");
      await expect(consent).toContainText(name);
      expect(
        await consent.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
      ).toBe(false);
    });

    await test.step("«Принимаю» — экран уходит, версия записана в профиль", async () => {
      const before = Date.now();
      await gate(page).getByRole("button", { name: "Принимаю" }).click();
      await expect(gate(page)).toHaveCount(0);
      await expect(page.locator("[inert]")).toHaveCount(0);
      const saved = await accountTerms(role);
      expect(saved.terms_version).toBe(TERMS_VERSION);
      expect(new Date(saved.terms_accepted_at).getTime()).toBeGreaterThan(
        before - 60_000,
      );
    });

    await test.step("после перезагрузки экрана нет: версия — из базы", async () => {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      const status = page.waitForResponse((r) =>
        r.url().includes("/rpc/app_status"),
      );
      await page.reload();
      const json = await (await status).json();
      expect(json.terms_version).toBe(TERMS_VERSION);
      await page.waitForLoadState("networkidle");
      await expect(gate(page)).toHaveCount(0);
      await expect(page.locator("[inert]")).toHaveCount(0);
    });

    await test.step("в настройках — дата и версия принятия", async () => {
      const dialog = await openTermsEntry(page, role, phone);
      await expect(
        dialog.getByText(new RegExp(`^Принято .+ · версия ${TERMS_VERSION}$`)),
      ).toBeVisible();
      // Только чтение: кнопки принятия нет, экрана принятия тоже
      await expect(
        dialog.getByRole("button", { name: "Принимаю" }),
      ).toHaveCount(0);
      await expect(gate(page)).toHaveCount(0);
    });
  });
}

test("версия соглашения сменилась — экран снова, «Выйти» ведёт на вход", async ({
  page,
}, info) => {
  test.skip(!(await migrated()), PENDING);
  const phone = info.project.name === "phone";
  await fakeStatus(page, { terms_version: "2000-01" });
  await login(page, "student");
  await expect(page).toHaveURL(phone ? /\/m\/student/ : /\/student/);
  await expect(gate(page)).toBeVisible();
  await gate(page).getByRole("button", { name: "Выйти" }).click();
  await page.waitForURL(/\/login/);
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeVisible();
  // В базе ничего не поменялось: версия — та, что принял сид
  expect((await accountTerms("student")).terms_version).toBe(TERMS_VERSION);
});

test("на входе и публичных страницах экрана нет", async ({ page }) => {
  await fakeStatus(page, { terms_version: null, terms_accepted_at: null });
  for (const path of ["/login", "/"]) {
    await page.goto(path);
    await expect(gate(page)).toHaveCount(0);
  }
});
