import { defineConfig } from "@playwright/test";
import { E2E_BASE } from "./scripts/e2e/config";

/**
 * E2E: локальный next start + Supabase staging (scripts/e2e/config.ts —
 * защита от продакшена, как у нагрузочного теста), Gemini — мок.
 *
 *   npm run test:e2e                  — сборка + сид + все сценарии
 *   E2E_SKIP_BUILD=1 npm run test:e2e — без сборки
 *   npm run test:e2e -- --project=phone -g Blink
 *
 * Массовая заливка (pagination.desktop) — отдельным проектом в самом конце:
 * тысячи строк с триггерами и аудитом нагружают staging, а соседние сценарии
 * упирались в statement_timeout.
 *
 * Скриншоты и trace — при падении (test-results/), отчёт —
 * playwright-report/. Последовательно (workers: 1): общий staging,
 * режим обслуживания включается на всю платформу.
 */
const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

export default defineConfig({
  testDir: "scripts/e2e/tests",
  outputDir: "test-results",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  globalSetup: "./scripts/e2e/global-setup.ts",
  globalTeardown: "./scripts/e2e/global-teardown.ts",
  use: {
    baseURL: E2E_BASE,
    locale: "ru-RU",
    timezoneId: "Asia/Almaty",
    // Приложение только в тёмной теме — проверяем, что светлая ОС его не ломает
    colorScheme: "light",
    // Без заставки и долгих анимаций: сценарии быстрее и стабильнее
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  webServer: {
    command: "npx tsx scripts/e2e/server.ts",
    url: `${E2E_BASE}/login`,
    timeout: 15 * 60_000,
    reuseExistingServer: !!process.env.E2E_REUSE_SERVER,
    stdout: "pipe",
    stderr: "pipe",
  },
  projects: [
    {
      name: "phone",
      testMatch: /\.(phone|common)\.spec\.ts$/,
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent: PHONE_UA,
      },
    },
    {
      // Чат Blink в WebKit (движок Safari / PWA на iPhone): вёрстка,
      // прокрутка и поле ввода; снимки пилота. Запуск: --project=phone-webkit
      name: "phone-webkit",
      testMatch: /(blink-chat|pilot-shots)\.phone\.spec\.ts$/,
      use: {
        browserName: "webkit",
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent: PHONE_UA,
      },
    },
    {
      name: "desktop",
      testMatch: /\.(desktop|common)\.spec\.ts$/,
      testIgnore: /pagination\.desktop\.spec\.ts$/,
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "desktop-bulk",
      testMatch: /pagination\.desktop\.spec\.ts$/,
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
