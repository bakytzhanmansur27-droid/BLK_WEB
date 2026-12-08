import { expect, test } from "@playwright/test";
import { adminDb, login, simulatePendingSchema } from "../helpers";
import { E2E_EMAIL } from "../config";

/**
 * «Память Blink» в профиле мобилки студента (миграция
 * 20261126120000_blink_memory на staging): список фактов, удалить один,
 * выключатель, «Очистить всё». Факты кладёт подготовка секретным ключом —
 * как сервер после ответа Blink; база видит только свои (RLS).
 */
const FACTS = [
  { fact: "Слабая дисциплина — философия", category: "weak_subject" },
  { fact: "Просит объяснять проще, с примерами", category: "learning_style" },
  { fact: "Готовится к зимней сессии", category: "goal" },
];

async function studentProfile() {
  const { data, error } = await adminDb()
    .from("profiles")
    .select("id, institution_id")
    .eq("email", E2E_EMAIL.student)
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string; institution_id: string };
}

async function facts(profileId: string) {
  const { data, error } = await adminDb()
    .from("blink_memory")
    .select("fact")
    .eq("profile_id", profileId);
  if (error)
    throw new Error(
      `blink_memory: ${error.message} — примените миграцию 20261126120000_blink_memory на staging`,
    );
  return (data ?? []).map((r) => r.fact as string);
}

async function reset(profile: { id: string; institution_id: string }, seed: boolean) {
  const db = adminDb();
  await db.from("profiles").update({ blink_memory_enabled: true }).eq("id", profile.id);
  await db
    .from("institution_settings")
    .update({ blink_memory_allowed: true })
    .eq("institution_id", profile.institution_id);
  await db.from("blink_memory").delete().eq("profile_id", profile.id);
  if (!seed) return;
  // По одному: свежие сверху — порядок как на экране
  for (const f of [...FACTS].reverse()) {
    const { error } = await db.from("blink_memory").insert({
      profile_id: profile.id,
      institution_id: profile.institution_id,
      ...f,
    });
    if (error)
      throw new Error(
        `blink_memory: ${error.message} — примените миграцию 20261126120000_blink_memory на staging`,
      );
  }
}

test("студент: «Память Blink» — список, удаление, выключатель, очистка", async ({
  page,
}) => {
  const profile = await studentProfile();
  await reset(profile, true);
  try {
    await login(page, "student");
    await expect(page).toHaveURL(/\/m\/student/);

    const panel = page.locator("[data-blink-memory]").filter({ visible: true });

    await test.step("Профиль → «Память Blink»: три факта", async () => {
      await page.getByRole("button", { name: /^Профиль/ }).first().click();
      await page.locator('[data-open="memory"]').filter({ visible: true }).click();
      await expect(panel).toBeVisible();
      for (const f of FACTS) await expect(panel.getByText(f.fact)).toBeVisible();
      await expect(panel.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    });

    await test.step("удалить один — исчез на экране и в базе", async () => {
      await panel.getByRole("button", { name: `Удалить: ${FACTS[0].fact}` }).click();
      await expect(panel.getByText(FACTS[0].fact)).toHaveCount(0);
      await expect.poll(() => facts(profile.id)).not.toContain(FACTS[0].fact);
    });

    await test.step("выключатель: выключить и включить — флаг профиля", async () => {
      const sw = panel.getByRole("switch");
      await sw.click();
      await expect(sw).toHaveAttribute("aria-checked", "false");
      await expect
        .poll(async () => {
          const { data } = await adminDb()
            .from("profiles")
            .select("blink_memory_enabled")
            .eq("id", profile.id)
            .single();
          return data?.blink_memory_enabled;
        })
        .toBe(false);
      await sw.click();
      await expect(sw).toHaveAttribute("aria-checked", "true");
    });

    await test.step("«Очистить всё» с подтверждением — пусто, пояснение одной строкой", async () => {
      await panel.getByRole("button", { name: "Очистить всё" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Очистить" }).click();
      await expect(
        panel.getByText("Blink запоминает только то, что помогает учиться. Личные данные не сохраняются."),
      ).toBeVisible();
      await expect(panel.getByRole("list")).toHaveCount(0);
      await expect.poll(() => facts(profile.id)).toEqual([]);
    });
  } finally {
    await reset(profile, false);
  }
});

test("студент: «Память Blink» до миграции — «Функция появится…», профиль работает", async ({
  page,
}) => {
  await simulatePendingSchema(page, {
    tables: ["blink_memory"],
    rpcs: ["set_my_blink_memory"],
  });
  await login(page, "student");
  await expect(page).toHaveURL(/\/m\/student/);
  await page.getByRole("button", { name: /^Профиль/ }).first().click();
  await page.locator('[data-open="memory"]').filter({ visible: true }).click();
  await expect(
    page.getByText(/Функция появится после обновления базы данных/).filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("switch").filter({ visible: true })).toHaveCount(0);
});

test("студент: статус памяти — «Включена», «Выключена», «Выключена учреждением»", async ({
  page,
}) => {
  const profile = await studentProfile();
  await reset(profile, false);
  const db = adminDb();
  try {
    await login(page, "student");
    await expect(page).toHaveURL(/\/m\/student/);
    const panel = page.locator("[data-blink-memory]").filter({ visible: true });
    const status = panel.locator("[data-blink-memory-status]");
    const open = async () => {
      // После перезагрузки остаётся прежний экран — сначала Главная
      await page.locator('[data-open="home"]').filter({ visible: true }).click();
      await page.getByRole("button", { name: /^Профиль/ }).first().click();
      await page.locator('[data-open="memory"]').filter({ visible: true }).click();
      await expect(panel).toBeVisible();
    };

    await test.step("включена: заголовок «Память Blink», статус «Включена»", async () => {
      await open();
      await expect(panel.getByText("Память Blink", { exact: true })).toBeVisible();
      await expect(status).toHaveText("Включена");
      await expect(panel.getByRole("switch")).toBeEnabled();
    });

    await test.step("выключена пользователем — «Выключена»", async () => {
      await panel.getByRole("switch").click();
      await expect(status).toHaveText("Выключена");
      await expect(panel.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    });

    await test.step("выключена учреждением — статус и неактивный переключатель", async () => {
      await db.from("profiles").update({ blink_memory_enabled: true }).eq("id", profile.id);
      await db
        .from("institution_settings")
        .update({ blink_memory_allowed: false })
        .eq("institution_id", profile.institution_id);
      await page.reload();
      await open();
      await expect(status).toHaveText("Выключена учреждением");
      const sw = panel.getByRole("switch");
      await expect(sw).toBeDisabled();
      await expect(sw).toHaveAttribute("aria-checked", "false");
      await expect(panel.getByText("Память включена")).toHaveCount(0);
      await expect(panel.getByText("Память Blink выключена учебным заведением.")).toBeVisible();
    });
  } finally {
    await reset(profile, false);
  }
});
