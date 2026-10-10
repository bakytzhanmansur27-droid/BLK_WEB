/**
 * Картинки PWA из public/icon-source.png: maskable-иконки (Android), значок
 * push-уведомлений и стартовые экраны iOS. Запуск: node scripts/pwa-images.mjs
 * (sharp ставится вместе с next). Список экранов iOS — тот же, что IOS_SPLASH
 * в lib/pwa.ts: меняются вместе.
 */
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const BG = "#0a0a0c";
const SOURCE = "public/icon-source.png";

/**
 * Maskable: логотип по центру на ровном BG, края растворяются —
 * заставка Android (фон = background_color) без видимого квадрата.
 * Надпись занимает ~64% диаметра — внутри безопасного круга 80%.
 */
async function maskable(size) {
  const inner = Math.round(size * 0.88);
  const r = inner / 2;
  const fade = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}">
      <defs><radialGradient id="g" cx="50%" cy="50%" r="50%">
        <stop offset="0.62" stop-color="#fff" stop-opacity="1"/>
        <stop offset="1" stop-color="#fff" stop-opacity="0"/>
      </radialGradient></defs>
      <circle cx="${r}" cy="${r}" r="${r}" fill="url(#g)"/>
    </svg>`,
  );
  // Свечение фона исходника гасим до BG (уровни + «не темнее BG»), буквы остаются
  const flat = await sharp({
    create: { width: inner, height: inner, channels: 3, background: BG },
  })
    .composite([
      {
        input: await sharp(SOURCE)
          .resize(inner, inner)
          .linear(1.31, -71)
          .toBuffer(),
        blend: "lighten",
      },
    ])
    .png()
    .toBuffer();
  // sharp применяет только последний composite — маска отдельным проходом
  const logo = await sharp(flat)
    .ensureAlpha()
    .composite([{ input: fade, blend: "dest-in" }])
    .png()
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 3, background: BG },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png()
    .toFile(`public/icons/icon-maskable-${size}.png`);
}

/**
 * Значок push-уведомления в строке состояния Android: только альфа-канал
 * (цвет рисует система) — белые буквы логотипа на прозрачном фоне.
 */
async function badge(size) {
  // Буквы — по центру исходника: поля обрезаем, чтобы логотип занял ширину
  const { width = 1024 } = await sharp(SOURCE).metadata();
  const margin = Math.round(width * 0.12);
  const alpha = await sharp(SOURCE)
    .extract({
      left: margin,
      top: margin,
      width: width - 2 * margin,
      height: width - 2 * margin,
    })
    .resize(size, size)
    .greyscale()
    .linear(1.6, -90)
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 3, background: "#fff" },
  })
    .joinChannel(alpha, { raw: { width: size, height: size, channels: 1 } })
    .png()
    .toFile(`public/icons/badge-${size}.png`);
}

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
  // Ровный фон приложения: дальше надпись рисует MobileIntro
  await sharp({
    create: { width: w * dpr, height: h * dpr, channels: 3, background: BG },
  })
    .png({ compressionLevel: 9, palette: true })
    .toFile(`public/splash/splash-${w * dpr}x${h * dpr}.png`);
}

mkdirSync("public/splash", { recursive: true });
await Promise.all([
  maskable(192),
  maskable(512),
  badge(96),
  ...IOS.map(splash),
]);
console.log("ok");
