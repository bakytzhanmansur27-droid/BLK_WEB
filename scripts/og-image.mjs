/**
 * Картинки Open Graph лендинга (1200×630): app/opengraph-image.png (ru) и
 * app/kk/opengraph-image.png (kk) + alt-тексты рядом. Рендер HTML в
 * Chromium (Playwright): матовый чёрный, шёлковая лента, «Blvck.App»
 * металлом. Шрифты — Google Fonts (нужна сеть). Запуск после изменения
 * слогана: node scripts/og-image.mjs
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");

const VARIANTS = [
  {
    out: "app",
    lang: "ru",
    tagline: "Платформа учебного процесса",
    sub: "Расписание · Журнал · Тесты с ИИ · QR-посещаемость",
    alt: "Blvck.App — платформа учебного процесса для колледжей и вузов",
  },
  {
    out: "app/kk",
    lang: "kk",
    tagline: "Оқу процесінің платформасы",
    sub: "Сабақ кестесі · Журнал · ЖИ-тесттер · QR-қатысу",
    alt: "Blvck.App — колледждер мен ЖОО-ларға арналған оқу процесінің платформасы",
  },
];

// Та же лента, что в components/landing/silk.tsx: нити между двумя кривыми
const A = [
  -200, 760, 150, 560, 520, 900, 860, 600, 1200, 300, 1450, 330, 1800, 200,
];
const B = [
  -200, 420, 220, 660, 480, 340, 860, 560, 1240, 780, 1500, 560, 1800, 680,
];
const strands = Array.from({ length: 46 }, (_, i) => {
  const t = i / 45;
  const p = A.map((v, k) => Math.round(v + (B[k] - v) * t));
  const o = Math.min(
    0.85,
    0.07 +
      0.6 * Math.exp(-(((t - 0.26) / 0.09) ** 2)) +
      0.35 * Math.exp(-(((t - 0.74) / 0.07) ** 2)),
  );
  return `<path d="M${p[0]} ${p[1]}C${p.slice(2, 8).join(" ")} ${p.slice(8, 14).join(" ")}" stroke-opacity="${o.toFixed(2)}"/>`;
}).join("");

const html = (
  v,
) => `<!doctype html><html lang="${v.lang}"><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600&family=Poppins:wght@500;600&display=block">
<style>
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;background:#060607;font-family:Poppins,Montserrat,sans-serif;color:#f3f3f5}
svg{position:absolute;inset:-40px;width:1280px;height:710px;transform:rotate(-4deg)}
.glow{position:absolute;left:50%;top:62%;width:1100px;height:620px;translate:-50% -50%;background:radial-gradient(closest-side,rgb(226 168 184/.22),transparent)}
.vig{position:absolute;inset:0;background:radial-gradient(ellipse 48% 42% at 50% 46%,rgb(6 6 7/.7),transparent),linear-gradient(to top,#060607,transparent 35%)}
.wrap{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.plate{padding:38px 68px 30px;border:1px solid rgb(255 255 255/.12);border-radius:36px;background:linear-gradient(180deg,rgb(255 255 255/.08),rgb(255 255 255/.02));box-shadow:inset 0 1px 0 rgb(255 255 255/.2),0 40px 90px -30px #000,0 0 90px -20px rgb(226 168 184/.3);display:flex;flex-direction:column;align-items:center}
.mark{display:inline-flex;align-items:baseline;font-size:118px;font-weight:600;letter-spacing:-.035em;line-height:1}
.m{background:linear-gradient(100deg,#8a7c82,#ece5e8 18%,#a99aa0 34%,#fbf8f9 50%,#b8a6ad 66%,#ede4e7 82%,#8c7d83);-webkit-background-clip:text;color:transparent}
.r{background:linear-gradient(100deg,#a07280,#f5d8e0 22%,#c88b9c 42%,#fde9ee 60%,#c17f91 80%,#9b6c79);-webkit-background-clip:text;color:transparent}
.dot{width:.2em;height:.2em;margin:0 .05em 0 .07em;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#f6dbe2 22%,#d199a9 58%,#7d5663);box-shadow:0 0 .35em rgb(226 168 184/.55)}
.rule{width:64px;height:1px;margin:24px 0 16px;background:linear-gradient(90deg,transparent,#e2a8b8,transparent)}
.tag{font-family:Montserrat,Poppins,sans-serif;font-size:20px;font-weight:500;letter-spacing:.3em;text-transform:uppercase;color:#b5b5be}
.sub{margin-top:40px;font-family:Montserrat,Poppins,sans-serif;font-size:24px;font-weight:500;color:#a5a5ae}
.url{position:absolute;bottom:34px;right:48px;font-size:20px;color:#8a8a93}
</style></head><body>
<div class="glow"></div>
<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" x2="1600" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#e2a8b8" stop-opacity="0"/><stop offset=".18" stop-color="#e2a8b8"/><stop offset=".45" stop-color="#f6f0f2"/><stop offset=".62" stop-color="#c98a9c"/><stop offset=".85" stop-color="#efe6ea"/><stop offset="1" stop-color="#e2a8b8" stop-opacity="0"/></linearGradient></defs><g fill="none" stroke="url(#g)" stroke-width="1.3">${strands}</g></svg>
<div class="vig"></div>
<div class="wrap">
  <div class="plate"><span class="mark"><span class="m">Blvck</span><span class="dot"></span><span class="r">App</span></span><span class="rule"></span><span class="tag">${v.tagline}</span></div>
  <p class="sub">${v.sub}</p>
</div>
<span class="url">blvckapp.com</span>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const v of VARIANTS) {
  await page.setContent(html(v), { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const file = join(root, v.out, "opengraph-image.png");
  await page.screenshot({ path: file });
  writeFileSync(join(root, v.out, "opengraph-image.alt.txt"), v.alt);
  console.log("→", file);
}
await browser.close();
