/**
 * Картинки Open Graph лендинга (1200×630): app/opengraph-image.png (ru),
 * app/kk/opengraph-image.png, app/en/opengraph-image.png и alt-тексты рядом.
 * Рендер HTML в headless Chromium (Playwright): фон и стекло как в кабинетах.
 * Шрифт Geist — Google Fonts (нужна сеть). Заголовки — те же, что hero
 * лендинга. Запуск после изменения текста: node scripts/og-image.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const text = (lang) =>
  JSON.parse(
    readFileSync(
      join(root, "lib", "i18n", "messages", lang, "landing.json"),
      "utf8",
    ),
  );

const VARIANTS = [
  { out: "app", lang: "ru" },
  { out: "app/kk", lang: "kk" },
  { out: "app/en", lang: "en" },
];

const html = (lang) => {
  const t = text(lang);
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=block&subset=cyrillic,cyrillic-ext">
<style>
*{margin:0;box-sizing:border-box}
body{position:relative;width:1200px;height:630px;overflow:hidden;font-family:Geist,sans-serif;color:#f5f5f8;background:
radial-gradient(620px 500px at 8% 12%,rgb(226 130 160/.26),transparent 72%),
radial-gradient(620px 520px at 96% 56%,rgb(120 140 220/.24),transparent 72%),
radial-gradient(560px 340px at 38% 104%,rgb(226 130 160/.16),transparent 72%),#07070b}
.text{position:absolute;left:72px;top:64px;width:640px;height:502px;display:flex;flex-direction:column}
.mark{display:flex;align-items:baseline;font-size:40px;font-weight:700;letter-spacing:-.02em}
.mark i{width:8px;height:8px;margin:0 3px 0 4px;border-radius:50%;background:#e2a8b8;box-shadow:0 0 12px #e2a8b8}
.mark span{font-weight:500;color:#b4b6c2}
h1{margin-top:auto;font-size:68px;font-weight:600;line-height:1.06;letter-spacing:-.03em;text-wrap:balance}
p{margin-top:24px;font-size:26px;color:#b4b6c2}
.url{margin-top:auto;font-size:22px;color:#b4b6c2}
.phone{position:absolute;right:72px;top:64px;width:300px;height:640px;padding:20px 18px;border:1px solid rgb(255 255 255/.22);border-radius:44px;background:linear-gradient(145deg,rgb(255 255 255/.1),rgb(255 255 255/.02) 50%,rgb(255 255 255/.06)),rgb(6 6 10/.3);box-shadow:inset 1.5px 1.5px 1px -.5px rgb(255 255 255/.55),0 24px 60px rgb(0 0 0/.5)}
.next{height:176px;padding:20px;border-radius:26px;background:linear-gradient(145deg,rgb(226 130 160/.28),rgb(255 255 255/.04));box-shadow:0 0 26px rgb(226 130 160/.32),inset 0 0 0 1.5px rgb(240 190 205/.55)}
.bar{width:45%;height:10px;border-radius:5px;background:rgb(255 255 255/.5)}
.title{width:78%;height:26px;margin-top:22px;border-radius:8px;background:#f5f5f8}
.chips{display:flex;gap:8px;margin-top:22px}.chips i{width:88px;height:30px;border-radius:15px;background:rgb(255 255 255/.14)}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
.tiles i{height:104px;border-radius:22px;border:1px solid rgb(255 255 255/.14);background:rgb(255 255 255/.06);box-shadow:inset 1.5px 1.5px 1px -.5px rgb(255 255 255/.35)}
</style></head><body>
<div class="text">
<div class="mark">Blvck<i></i><span>App</span></div>
<h1>${t["hero.title"]}</h1>
<p>${t["footer.tagline"]}</p>
<div class="url">blvckapp.com</div>
</div>
<div class="phone"><div class="next"><div class="bar"></div><div class="title"></div><div class="chips"><i></i><i></i></div></div><div class="tiles"><i></i><i></i><i></i><i></i></div></div>
</body></html>`;
};

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const v of VARIANTS) {
  await page.setContent(html(v.lang), { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const file = join(root, v.out, "opengraph-image.png");
  await page.screenshot({ path: file });
  writeFileSync(
    join(root, v.out, "opengraph-image.alt.txt"),
    text(v.lang)["meta.title"],
  );
  console.log("→", file);
}
await browser.close();
