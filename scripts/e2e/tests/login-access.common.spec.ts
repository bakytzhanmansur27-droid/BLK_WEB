import { expect, test, type Page } from "@playwright/test";
import { login } from "../helpers";

/**
 * Вход и доступ к разделам: без входа proxy уводит на /login ещё на сервере
 * (оболочка админки не рендерится), форма входа одна для всех ролей, без
 * сессии app_status не вызывается, вошедший в чужой раздел попадает в свой.
 */
const studentHome = (page: Page) =>
  page.viewportSize()!.width < 500 ? /\/m\/student$/ : /\/student$/;

test("без входа: защищённые страницы → /login на сервере, без сайдбара", async ({
  page,
}) => {
  // Ответ сервера — сразу редирект, страница раздела не отдаётся
  for (const [path, location] of [
    ["/admin", "/login?next=%2Fadmin"],
    ["/analytics", "/login?next=%2Fanalytics"],
    ["/teacher", "/login?next=%2Fteacher"],
    ["/m/student", "/login?next=%2Fm%2Fstudent"],
    ["/dev", "/login?next=%2Fdev"],
  ] as const) {
    const res = await page.request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(res.headers()["location"], path).toBe(location);
  }

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin$/);
  await expect(
    page.getByRole("button", { name: "Войти в систему" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Аналитика" })).toHaveCount(0);
  await expect(page.getByText("Войдите как администратор")).toHaveCount(0);
});

test("форма входа: без выбора роли и упоминания стека, app_status без сессии не зовётся", async ({
  page,
}) => {
  const statusCalls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/rpc/app_status")) statusCalls.push(r.url());
  });
  await page.goto("/login");
  const identifier = page.getByLabel("Логин или email");
  await expect(identifier).toBeVisible();
  await expect(identifier).toHaveAttribute("placeholder", "Логин или email");
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
  await expect(page.getByText(/Supabase/)).toHaveCount(0);
  // Возврат во вкладку тоже спрашивает статус — без сессии запроса нет
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await page.waitForTimeout(2_000);
  expect(statusCalls).toEqual([]);
});

test("вошедший студент в чужом разделе — в свой кабинет", async ({ page }) => {
  await login(page, "student");
  await expect(page).toHaveURL(studentHome(page));
  for (const path of ["/admin", "/students", "/teacher", "/m/teacher", "/dev"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(studentHome(page));
  }
  // Вошедший на /login — тоже в кабинет
  await page.goto("/login");
  await expect(page).toHaveURL(studentHome(page));
});
