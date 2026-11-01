/**
 * Панель #perf: вход студента с #perf в адресе — панель с цифрами на экране
 * входа и «кабинет готов» после перехода; без #perf панели и заголовка нет.
 *
 *   npx tsx scripts/e2e/server.ts   (в другом окне; E2E_SKIP_BUILD=1)
 *   npx tsx scripts/perf/perf-panel-check.ts [путь для скриншота]
 */
import { chromium } from "@playwright/test";
import { E2E_BASE, E2E_EMAIL } from "../e2e/config";
import { accounts } from "../e2e/helpers";

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    baseURL: E2E_BASE,
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  let header: string | null | undefined;
  page.on("response", (r) => {
    if (r.url().endsWith("/api/auth/login"))
      header = r.headers()["server-timing"];
  });
  await page.goto("/login#perf");
  await page.getByLabel("Логин или email").fill(E2E_EMAIL.student);
  await page.getByLabel("Пароль", { exact: true }).fill(accounts().password);
  await page.getByRole("button", { name: "Войти в систему" }).click();
  await page.waitForURL(/\/student/, { timeout: 45_000 });
  await page.waitForFunction(
    () => document.body.innerText.includes("нажатие → кабинет готов"),
    undefined,
    { timeout: 30_000 },
  );
  console.log(
    (
      await page
        .getByRole("status")
        .filter({ hasText: "Замеры входа" })
        .innerText()
    ).replace(/\n+/g, " | "),
  );
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
  console.log("Server-Timing с #perf:", header ? "есть" : "нет");

  // Без #perf — ни панели, ни заголовка
  const plain = await browser.newContext({
    baseURL: E2E_BASE,
    reducedMotion: "reduce",
  });
  const p2 = await plain.newPage();
  let plainHeader: string | null | undefined;
  p2.on("response", (r) => {
    if (r.url().endsWith("/api/auth/login"))
      plainHeader = r.headers()["server-timing"];
  });
  await p2.goto("/login");
  await p2.getByLabel("Логин или email").fill(E2E_EMAIL.student);
  await p2.getByLabel("Пароль", { exact: true }).fill(accounts().password);
  await p2.getByRole("button", { name: "Войти в систему" }).click();
  await p2.waitForURL(/\/student/, { timeout: 45_000 });
  console.log(
    "без #perf: Server-Timing",
    plainHeader ? "ЕСТЬ (ошибка)" : "нет",
    "| панель",
    (await p2.getByText("Замеры входа").count()) ? "ЕСТЬ (ошибка)" : "нет",
  );
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
