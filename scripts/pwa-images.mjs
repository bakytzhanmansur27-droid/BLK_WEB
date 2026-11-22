/**
 * Стартовые экраны iOS для PWA — ровный фон приложения (дальше заставку
 * рисует AppIntro). Запуск: node scripts/pwa-images.mjs (sharp ставится вместе
 * с next). Список экранов — тот же, что IOS_SPLASH в lib/pwa.ts: меняются
 * вместе. Иконки, maskable и значок push — scripts/make-icons.mjs.
 */
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const BG = "#0a0a0c";

/** Портретные экраны iPhone: CSS-ширина × высота @ плотность. */
const IOS = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [428, 926, 3],
  [393, 852, 3],
  [430, 932, 3],
  [402, 874, 3],
  [420, 912, 3],
  [440, 956, 3],
];

async function splash([w, h, dpr]) {
  // Ровный фон приложения: дальше надпись рисует AppIntro
  await sharp({
    create: { width: w * dpr, height: h * dpr, channels: 3, background: BG },
  })
    .png({ compressionLevel: 9, palette: true })
    .toFile(`public/splash/splash-${w * dpr}x${h * dpr}.png`);
}

mkdirSync("public/splash", { recursive: true });
await Promise.all(IOS.map(splash));
console.log("ok");
