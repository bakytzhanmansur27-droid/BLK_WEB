import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * Blink при протухшей сессии (пилот 27.11: на любое сообщение — «Сейчас не
 * могу ответить», до модели не доходило). Маршрут отвечает 401 { code: auth }
 * — подменой fetch в странице (сессия E2E на staging живая): клиент один раз
 * обновляет сессию (Supabase Auth staging) и повторяет запрос; не вышло —
 * «Сессия истекла — войди заново» с «Войти», сообщение пользователя остаётся.
 *
 *   npm run test:e2e -- --project=phone -g "Blink: протухшая сессия"
 */

const field = (page: Page) => page.getByLabel("Вопрос для Blink");
const root = (page: Page) => page.locator("[data-blink-root]").filter({ visible: true });

/**
 * /api/ai/blink: первые `fail` запросов — 401 auth, дальше — ответ. refresh —
 * true: настоящий запрос обновления токена, false — отказ Auth.
 */
async function mockSession(page: Page, { fail, refresh }: { fail: number; refresh: boolean }) {
  await page.addInitScript(
    ({ fail, refresh }) => {
      const original = window.fetch.bind(window);
      const w = window as unknown as { __blinkCalls: number; __refreshCalls: number };
      w.__blinkCalls = 0;
      w.__refreshCalls = 0;
      window.fetch = async (input, init) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.includes("/auth/v1/token") && url.includes("refresh_token")) {
          w.__refreshCalls++;
          if (!refresh)
            return new Response(
              JSON.stringify({ error: "invalid_grant", error_description: "Invalid Refresh Token" }),
              { status: 400, headers: { "content-type": "application/json" } },
            );
        }
        if (!url.includes("/api/ai/blink")) return original(input, init);
        w.__blinkCalls++;
        if (w.__blinkCalls <= fail)
          return new Response(
            JSON.stringify({ error: "Сессия истекла — войди заново.", code: "auth" }),
            { status: 401, headers: { "content-type": "application/json" } },
          );
        return new Response(JSON.stringify({ text: "Ответ после обновления сессии." }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      };
    },
    { fail, refresh },
  );
}

async function ask(page: Page, text: string) {
  await login(page, "student");
  await page.goto("/m/student#blink");
  await expect(field(page)).toBeVisible();
  await field(page).fill(text);
  await page.getByRole("button", { name: "Отправить" }).click();
}

test("Blink: протухшая сессия — refresh и повтор, ответ приходит", async ({ page }) => {
  await mockSession(page, { fail: 1, refresh: true });
  await ask(page, "Почему небо голубое?");
  await expect(root(page).getByText("Ответ после обновления сессии.")).toBeVisible();
  await expect(root(page).getByText(/Сейчас не могу ответить/)).toHaveCount(0);
  const calls = await page.evaluate(() => (window as unknown as { __blinkCalls: number }).__blinkCalls);
  expect(calls).toBe(2);
});

test("Blink: протухшая сессия — refresh не удался → «Сессия истекла» и «Войти»", async ({
  page,
}) => {
  await mockSession(page, { fail: 99, refresh: false });
  await ask(page, "Почему небо голубое?");
  // Отказ refresh снимает сессию (SIGNED_OUT) — кабинет может сам увести на
  // вход; иначе на экране «Сессия истекла» и «Войти»
  const expired = root(page).getByText("Сессия истекла — войди заново.");
  await expect
    .poll(async () => /\/login/.test(page.url()) || (await expired.isVisible()))
    .toBe(true);
  if (!/\/login/.test(page.url())) {
    await expect(root(page).getByText(/Сейчас не могу ответить/)).toHaveCount(0);
    await expect(root(page).getByText("Почему небо голубое?")).toBeVisible();
    await root(page).getByRole("button", { name: "Войти" }).click();
  }
  await expect(page).toHaveURL(/\/login\?next=%2Fm%2Fstudent/);
  // Сообщение пользователя и ответ «Сессия истекла» — в истории чата
  const history = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("blk:blink-chat:"))
      .map((k) => localStorage.getItem(k) ?? "")
      .join(""),
  );
  expect(history).toContain("Почему небо голубое?");
  expect(history).not.toContain("Сейчас не могу ответить");
});
