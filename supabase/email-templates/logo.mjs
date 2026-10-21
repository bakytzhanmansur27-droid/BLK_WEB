/**
 * Логотип писем «Blvck.App» (металлический перелив, как на фирменных обоях):
 *   node supabase/email-templates/logo.mjs
 * → public/email/blvck-logo.png, 560×120 (2x; в письме — width="280").
 *
 * Рендер — Chromium (Playwright) из HTML с background-clip: text, фон
 * прозрачный. Poppins грузится с Google Fonts только здесь, при сборке
 * картинки (лицензия OFL); в письма и приложение шрифт не попадает.
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "public", "email", "blvck-logo.png");
const WIDTH = 280;
const HEIGHT = 60;

const HTML = `<!DOCTYPE html>
<html><head>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;700&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; background: transparent; }
  #logo {
    width: ${WIDTH}px; height: ${HEIGHT}px;
    display: flex; align-items: center; justify-content: center;
    font-family: Poppins, sans-serif; font-size: 44px; line-height: 1;
    letter-spacing: -0.5px;
  }
  .metal { background-clip: text; -webkit-background-clip: text; color: transparent; }
  /* Blvck: почти белый → светлый серебристо-розовый → пыльно-розовый, с бликом */
  .blvck {
    font-weight: 700;
    background-image: linear-gradient(172deg,
      #fbf3f7 0%, #f6eaf0 22%, #fdf8fa 34%, #e9d4dd 52%, #d6b3c1 72%, #b98a9b 100%);
  }
  .dot {
    display: inline-block; width: 8px; height: 8px; border-radius: 50%;
    margin: 0 3px 0 4px; align-self: flex-end; margin-bottom: 15px;
    background: radial-gradient(circle at 35% 30%, #f7d4df 0%, #e2a8b8 55%, #b97d90 100%);
  }
  /* App: розовый металлик */
  .app {
    font-weight: 300;
    background-image: linear-gradient(172deg,
      #f9dbe5 0%, #eebccb 30%, #f6d0dc 42%, #e2a8b8 62%, #c48a9c 85%, #a9707f 100%);
  }
</style>
</head><body>
<div id="logo"><span class="metal blvck">Blvck</span><span class="dot"></span><span class="metal app">App</span></div>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.setContent(HTML, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const ok = await page.evaluate(() =>
    ["300", "700"].every((w) => document.fonts.check(`${w} 44px Poppins`)),
  );
  if (!ok) throw new Error("Poppins не загрузился (нужна сеть к fonts.googleapis.com)");
  mkdirSync(dirname(OUT), { recursive: true });
  await page.locator("#logo").screenshot({ path: OUT, omitBackground: true });
  console.log(`Логотип: ${OUT} (${WIDTH * 2}×${HEIGHT * 2})`);
} finally {
  await browser.close();
}
