/**
 * Куки сессий E2E-студента, E2E-преподавателя и E2E-админа (вход через
 * форму, как в сценариях; админ — с 2FA) → scripts/e2e/.state/sessions.json
 * — для Lighthouse по staging
 * (npm run perf:lighthouse -- --target staging). Нужен запущенный сервер E2E:
 *
 *   npx tsx scripts/e2e/server.ts   (в другом окне)
 *   npx tsx scripts/e2e/sessions.ts
 *
 * Куки привязаны к хосту 127.0.0.1 (без порта) — подходят серверу замера.
 */
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { E2E_BASE, STATE_DIR } from "./config";
import { login } from "./helpers";

const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

async function main() {
  const browser = await chromium.launch();
  const out: Record<string, { cookie: string }> = {};
  for (const role of ["student", "teacher", "admin"] as const) {
    const context = await browser.newContext({
      baseURL: E2E_BASE,
      userAgent: PHONE_UA,
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await login(page, role);
    const cookies = await context.cookies(E2E_BASE);
    out[role] = {
      cookie: cookies
        .filter((c) => c.name.startsWith("sb-") || c.name.startsWith("blk_"))
        .map((c) => `${c.name}=${c.value}`)
        .join("; "),
    };
    await context.close();
  }
  await browser.close();
  writeFileSync(join(STATE_DIR, "sessions.json"), JSON.stringify(out));
  console.log("Сессии: scripts/e2e/.state/sessions.json");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
