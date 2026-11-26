/**
 * Имя приложения при установке (PWA): headless Chromium открывает страницы и
 * проверяет серверный <head> — ровно один apple-mobile-web-app-title и один
 * application-name, оба = PWA_NAME («BlvckApp»); манифест страницы — name и
 * short_name тоже PWA_NAME. Только headless.
 *
 *   MSYS_NO_PATHCONV=1 npx tsx scripts/pwa-name-check.ts --base http://localhost:3210 [--pages /,/m/student,/m/teacher]
 */
import { chromium, devices } from "@playwright/test";
import { PWA_NAME } from "../lib/pwa";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = opt("base", "http://localhost:3210");
const pages = opt("pages", "/,/kk,/en,/login,/m/student,/m/teacher,/student,/teacher").split(",");

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  const page = await context.newPage();
  const problems: string[] = [];
  for (const path of pages) {
    // HTML страницы с сервера — его <head> видит установка; JS (редирект
    // роли в демо) не нужен
    const html = await (await page.request.get(`${base}${path}`)).text();
    const metas = (name: string) =>
      [...html.matchAll(new RegExp(`<meta[^>]+name="${name}"[^>]*>`, "g"))].map(
        (m) => /content="([^"]*)"/.exec(m[0])?.[1] ?? null,
      );
    const head = {
      url: path,
      apple: metas("apple-mobile-web-app-title"),
      app: metas("application-name"),
      manifest: [...html.matchAll(/<link[^>]+rel="manifest"[^>]*>/g)].map(
        (m) => /href="([^"]*)"/.exec(m[0])?.[1] ?? null,
      ),
      title: /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "",
    };
    let manifest: { name?: string; short_name?: string } | null = null;
    if (head.manifest.length === 1) {
      const res = await page.request.get(new URL(head.manifest[0]!, base).href);
      manifest = (await res.json()) as { name?: string; short_name?: string };
    }
    const ok =
      head.apple.length === 1 &&
      head.apple[0] === PWA_NAME &&
      head.app.length === 1 &&
      head.app[0] === PWA_NAME &&
      head.manifest.length === 1 &&
      manifest?.name === PWA_NAME &&
      manifest?.short_name === PWA_NAME &&
      !/BLK\./.test(head.title);
    const line = `${ok ? "ok  " : "FAIL"} ${path} → ${head.url} · apple-mobile-web-app-title ${JSON.stringify(head.apple)} · application-name ${JSON.stringify(head.app)} · manifest ${head.manifest.join(",")} (name ${manifest?.name}, short_name ${manifest?.short_name}) · title «${head.title}»`;
    console.log(line);
    if (!ok) problems.push(line);
  }
  await browser.close();
  if (problems.length) process.exit(1);
}

void main();
