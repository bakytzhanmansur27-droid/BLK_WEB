/**
 * Иконки Blvck.App из design/icon-source.jpg (квадрат, чёрный фон, стеклянная
 * «B» с розовой точкой). Ресайз — Lanczos (sharp ставится вместе с next).
 * Запуск: node scripts/make-icons.mjs
 *
 * Имена с суффиксом -v2: старые иконки сидят в кеше браузеров, CDN Vercel и
 * ярлыков PWA — новый адрес их обходит. Следующая смена картинки — -v3.
 *
 *   public/icons/icon-v2-{192,512}.png      manifest, purpose any
 *   public/icons/icon-v2-maskable-512.png   manifest, purpose maskable
 *   public/icons/apple-touch-icon-v2.png    180, ярлык iOS
 *   public/icons/icon-v2-32.png             <link rel="icon"> png
 *   public/icons/icon-v2-{96,256}.png       для мест внутри сайта
 *   public/icons/badge-v2-96.png            значок push в строке состояния Android
 *   app/favicon.ico                         16, 32, 48 (PNG внутри ICO)
 */
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const SOURCE = "design/icon-source.jpg";
const OUT = "public/icons";
const KERNEL = sharp.kernel.lanczos3;

const resized = (size) =>
  sharp(SOURCE).resize(size, size, { kernel: KERNEL }).png({
    compressionLevel: 9,
  });

/** Цвет фона maskable — цвет углов исходника (среднее по 4 углам). */
async function cornerColor() {
  const { data, info } = await sharp(SOURCE)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x, y) => (y * info.width + x) * info.channels;
  const m = 4;
  const points = [
    at(m, m),
    at(info.width - 1 - m, m),
    at(m, info.height - 1 - m),
    at(info.width - 1 - m, info.height - 1 - m),
  ];
  const [r, g, b] = [0, 1, 2].map((c) =>
    Math.round(points.reduce((s, i) => s + data[i + c], 0) / points.length),
  );
  return { r, g, b };
}

/**
 * Maskable: вся картинка на 80% по центру, вокруг — фон цвета углов.
 * Безопасная зона маски Android — круг 80% диаметра: «B.» внутри неё.
 */
async function maskable(size, background) {
  const inner = Math.round(size * 0.8);
  await sharp({
    create: { width: size, height: size, channels: 3, background },
  })
    .composite([
      {
        input: await sharp(SOURCE)
          .resize(inner, inner, { kernel: KERNEL })
          .toBuffer(),
        gravity: "center",
      },
    ])
    .png({ compressionLevel: 9 })
    .toFile(`${OUT}/icon-v2-maskable-${size}.png`);
}

/**
 * Значок push (строка состояния Android): система берёт только альфа-канал.
 * Светлые кромки «B» и точка → непрозрачные, тёмное стекло и фон → прозрачные;
 * кромки утолщены, чтобы контур читался в 24 dp. Отражение под базовой линией
 * отрезается, знак центрируется с полем 8%.
 */
async function badge(size) {
  const N = size * 4;
  const BRIGHT = 100; // порог яркости кромок (0–255)
  const GROW = 2; // утолщение, пикселей рабочей сетки N
  const BASELINE = 0.725; // низ «B.» в долях исходника — ниже только отражение
  const { width = 1024, height = width } = await sharp(SOURCE).metadata();
  const cut = Math.round(height * BASELINE);
  const grey = await sharp(SOURCE)
    .extract({ left: 0, top: 0, width, height: cut })
    .greyscale()
    .resize(N, Math.round((N * cut) / width), { kernel: KERNEL, fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: gw, height: gh } = grey.info;
  const lit = (x, y) => grey.data[y * gw + x] > BRIGHT;
  const mask = new Uint8Array(gw * gh);
  let [x0, y0, x1, y1] = [gw, gh, -1, -1];
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      let on = false;
      for (let dy = -GROW; dy <= GROW && !on; dy++)
        for (let dx = -GROW; dx <= GROW && !on; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          on = xx >= 0 && yy >= 0 && xx < gw && yy < gh && lit(xx, yy);
        }
      if (!on) continue;
      mask[y * gw + x] = 255;
      [x0, y0, x1, y1] = [
        Math.min(x0, x),
        Math.min(y0, y),
        Math.max(x1, x),
        Math.max(y1, y),
      ];
    }
  const box = { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  const inner = Math.round(size * 0.84);
  const glyph = await sharp(Buffer.from(mask), {
    raw: { width: gw, height: gh, channels: 1 },
  })
    .extract(box)
    .resize(inner, inner, {
      kernel: KERNEL,
      fit: "contain",
      background: { r: 0, g: 0, b: 0 },
    })
    .png()
    .toBuffer();
  const alpha = await sharp({
    create: { width: size, height: size, channels: 3, background: "#000" },
  })
    .composite([{ input: glyph, gravity: "center" }])
    .extractChannel(0)
    .raw()
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 3, background: "#fff" },
  })
    .joinChannel(alpha, { raw: { width: size, height: size, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(`${OUT}/badge-v2-${size}.png`);
}

/**
 * ICO с PNG внутри (понимают все современные браузеры и Windows Vista+).
 * PNG — RGBA: ICO с RGB внутри не читают ни Windows, ни сборка Next.
 */
async function favicon(sizes, file) {
  const images = await Promise.all(
    sizes.map((s) => resized(s).ensureAlpha().toBuffer()),
  );
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 — иконка
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((png, i) => {
    const e = 6 + 16 * i;
    const s = sizes[i];
    header.writeUInt8(s >= 256 ? 0 : s, e);
    header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt8(0, e + 2); // палитра
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4); // плоскости
    header.writeUInt16LE(32, e + 6); // бит на пиксель
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  writeFileSync(file, Buffer.concat([header, ...images]));
}

const background = await cornerColor();
await Promise.all([
  ...[512, 192, 256, 96, 32].map((s) =>
    resized(s).toFile(`${OUT}/icon-v2-${s}.png`),
  ),
  resized(180).toFile(`${OUT}/apple-touch-icon-v2.png`),
  maskable(512, background),
  badge(96),
  favicon([16, 32, 48], "app/favicon.ico"),
]);
console.log("ok, фон maskable:", background);
