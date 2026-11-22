/**
 * Иконки Blvck.App из design/icon-source-v4-1024.png (квадрат 1024, почти
 * чёрный фон, раскрытая стеклянная книга с «B», розовая дуга и искра).
 * Рабочий исходник 1024 сделан из design/icon-source-v4.jpg (1502, Lanczos3).
 * Ресайз — Lanczos3 (sharp ставится вместе с next), каждый размер — прямо из
 * исходника 1024, не цепочкой из меньших. Все PNG — без потерь.
 * Запуск: node scripts/make-icons.mjs
 *
 * Имена с суффиксом -v3: старые иконки сидят в кеше браузеров, CDN Vercel и
 * ярлыков PWA — новый адрес их обходит. Следующая смена картинки — -v4.
 *
 *   public/icons/icon-v3-{192,512}.png      manifest, purpose any
 *   public/icons/icon-v3-maskable-512.png   manifest, purpose maskable
 *   public/icons/apple-touch-icon-v3.png    180, ярлык iOS
 *   public/icons/icon-v3-32.png             <link rel="icon"> png
 *   public/icons/icon-v3-{96,256}.png       знак внутри сайта (BlkMark)
 *   public/icons/badge-v3-96.png            значок push в строке состояния Android
 *   public/icons/mark-v3-{96,256,512}.png   знак без фона (по высоте) для BlkMark
 *   app/favicon.ico                         16, 32, 48 (PNG RGBA внутри ICO)
 */
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const SOURCE = "design/icon-source-v4-1024.png";
const OUT = "public/icons";
const KERNEL = sharp.kernel.lanczos3;
/** Резкость после уменьшения — крупным иконкам (ярлык, manifest, сайт). */
const SHARPEN = { sigma: 0.5 };
const SHARP_SIZES = new Set([180, 192, 256, 512]);
/** Искра справа от «B» в исходнике 1024 (с запасом на лучи). */
const SPARKLE = { x0: 852, y0: 426, x1: 934, y1: 507 };

/** Обычная иконка: без прозрачности, углы квадратные (маску ставит система). */
function resized(size) {
  let img = sharp(SOURCE).removeAlpha().resize(size, size, { kernel: KERNEL });
  if (SHARP_SIZES.has(size)) img = img.sharpen(SHARPEN);
  return img.png({ compressionLevel: 9, adaptiveFiltering: true });
}

/** Средний цвет рамки исходника шириной 8 px — фон maskable. */
async function frameColor() {
  const F = 8;
  const { data, info } = await sharp(SOURCE)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      const edge =
        x < F || y < F || x >= info.width - F || y >= info.height - F;
      if (!edge) continue;
      const i = (y * info.width + x) * info.channels;
      for (let c = 0; c < 3; c++) sum[c] += data[i + c];
      n++;
    }
  const [r, g, b] = sum.map((v) => Math.round(v / n));
  return { r, g, b };
}

/**
 * Maskable: знак на 78% по центру, вокруг — средний цвет рамки исходника.
 * Фон исходника — градиент, поэтому картинка переносится не квадратом, а по
 * силуэту знака (с искрой) с мягким краем: вокруг знака остаётся немного его
 * родного фона и растворяется в ровном цвете — квадрата не видно. Безопасная
 * зона Android — круг 80% диаметра: книга, «B» и искра внутри неё.
 */
async function maskable(size, background) {
  const inner = Math.round(size * 0.78);
  const { mask, W, H } = await signMask({ withSparkle: true });
  // Мягкий край: размытие силуэта ×2 — внутри знака 1, снаружи спад к 0
  const soft = await sharp(Buffer.from(mask.map((v) => v * 255)), {
    raw: { width: W, height: H, channels: 1 },
  })
    .blur(28)
    .linear(2, 0)
    .extractChannel(0)
    .raw()
    .toBuffer();
  const alpha = await sharp(soft, { raw: { width: W, height: H, channels: 1 } })
    .resize(inner, inner, { kernel: KERNEL })
    .extractChannel(0)
    .raw()
    .toBuffer();
  // Отдельным шагом: joinChannel sharp применяет до resize
  const small = await sharp(SOURCE)
    .removeAlpha()
    .resize(inner, inner, { kernel: KERNEL })
    .sharpen(SHARPEN)
    .raw()
    .toBuffer();
  const sign = await sharp(small, {
    raw: { width: inner, height: inner, channels: 3 },
  })
    .joinChannel(alpha, { raw: { width: inner, height: inner, channels: 1 } })
    .png()
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 3, background },
  })
    .composite([{ input: sign, gravity: "center" }])
    .removeAlpha()
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(`${OUT}/icon-v3-maskable-${size}.png`);
}

/**
 * Маска знака по исходнику 1024 (0/1 на пиксель). Светлые кромки стекла и
 * розовые элементы → закрытие (утолщение, заливка всего, что не достижимо
 * снаружи, обратное сужение) — сплошной силуэт без щелей в кромках.
 *   withSparkle — оставить искру (иначе только самая крупная область: книга с «B»);
 *   details     — вырезать внутренние кромки (страницы, корешок, контур «B»)
 *                 и розовую дугу — по ним знак узнаётся и в 24 dp;
 *   noSparkle   — искру не брать в силуэт вовсе (её кромки не учитываются):
 *                 иначе закрытие заливает фоном вогнутости между лучами.
 */
async function signMask({
  withSparkle = false,
  details = false,
  noSparkle = false,
} = {}) {
  const { data, info } = await sharp(SOURCE)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const N = W * H;
  const lit = new Uint8Array(N);
  const pink = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const [r, g, b] = [data[p * 3], data[p * 3 + 1], data[p * 3 + 2]];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    pink[p] = r > 140 && r - g > 55 && b - g > 15 ? 1 : 0;
    lit[p] = lum > 80 || pink[p] ? 1 : 0;
  }
  // Только заметно розовые пиксели искры, включая левый луч (до 30 px левее
  // рамки): серебряная кромка «B» рядом — с лёгким розовым отсветом — остаётся
  if (noSparkle)
    for (let y = SPARKLE.y0 - 4; y <= SPARKLE.y1 + 4; y++)
      for (let x = SPARKLE.x0 - 30; x <= SPARKLE.x1; x++) {
        const p = y * W + x;
        if (data[p * 3] - data[p * 3 + 1] > 50) lit[p] = 0;
      }
  // Максимум по квадратному окну 2R+1 — построчно и по столбцам
  const dilate = (m, R) => {
    const pass = (src, horizontal) => {
      const out = new Uint8Array(N);
      const [outer, inner] = horizontal ? [H, W] : [W, H];
      for (let o = 0; o < outer; o++) {
        const at = (i) => (horizontal ? o * W + i : i * W + o);
        let count = 0;
        for (let i = 0; i < Math.min(R, inner); i++) count += src[at(i)];
        for (let i = 0; i < inner; i++) {
          if (i + R < inner) count += src[at(i + R)];
          if (i - R - 1 >= 0) count -= src[at(i - R - 1)];
          out[at(i)] = count > 0 ? 1 : 0;
        }
      }
      return out;
    };
    return pass(pass(m, true), false);
  };
  const invert = (m) => m.map((v) => 1 - v);
  const erode = (m, R) => invert(dilate(invert(m), R));
  // Связные области (4-связность) того, где m = 1
  const regions = (m) => {
    const label = new Int32Array(N);
    const sizes = [0];
    for (let s = 0; s < N; s++) {
      if (!m[s] || label[s]) continue;
      const id = sizes.length;
      let count = 0;
      const q = [s];
      label[s] = id;
      while (q.length) {
        const p = q.pop();
        count++;
        const x = p % W;
        const near = [p - W, p + W, x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1];
        for (const n of near) {
          if (n < 0 || n >= N || !m[n] || label[n]) continue;
          label[n] = id;
          q.push(n);
        }
      }
      sizes.push(count);
    }
    return { label, sizes };
  };
  // Закрытие с заливкой: всё, что не связано с краем кадра, — внутри
  const CLOSE = 10;
  const grown = dilate(lit, CLOSE);
  const gaps = regions(invert(grown));
  const edgeIds = new Set();
  for (let i = 0; i < W; i++)
    edgeIds.add(gaps.label[i]).add(gaps.label[N - 1 - i]);
  for (let i = 0; i < H; i++)
    edgeIds.add(gaps.label[i * W]).add(gaps.label[i * W + W - 1]);
  const filled = new Uint8Array(N);
  for (let p = 0; p < N; p++)
    filled[p] = grown[p] || !edgeIds.has(gaps.label[p]) ? 1 : 0;
  let mask = erode(filled, CLOSE);
  // Книга с «B» — самая крупная область, искра — вторая
  const { label, sizes } = regions(mask);
  const order = sizes
    .map((v, i) => [v, i])
    .slice(1)
    .sort((a, b) => b[0] - a[0]);
  const keep = new Set(order.slice(0, withSparkle ? 2 : 1).map(([, i]) => i));
  for (let p = 0; p < N; p++) mask[p] = keep.has(label[p]) ? 1 : 0;
  if (details) {
    // Внутренние кромки — светлые пиксели не ближе DEPTH к краю силуэта
    const DEPTH = 34;
    const deep = erode(mask, DEPTH);
    const inner = new Uint8Array(N);
    for (let p = 0; p < N; p++)
      inner[p] = (lit[p] && deep[p]) || (pink[p] && mask[p]) ? 1 : 0;
    const cut = dilate(inner, 6);
    for (let p = 0; p < N; p++) if (cut[p]) mask[p] = 0;
  }
  return { mask, W, H };
}

/**
 * Значок push (строка состояния Android): система берёт только альфа-канал.
 * Белый силуэт на прозрачном фоне, знак по центру с полем 8%.
 */
async function badge(size) {
  const { mask, W, H } = await signMask({ details: true });
  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (mask[y * W + x]) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  const inner = Math.round(size * 0.84);
  const glyph = await sharp(Buffer.from(mask.map((v) => v * 255)), {
    raw: { width: W, height: H, channels: 1 },
  })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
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
    .toFile(`${OUT}/badge-v3-${size}.png`);
}

/**
 * Знак без фона — для интерфейса (BlkMark): книга с «B», дуга и искра на
 * прозрачном фоне, высота 96 / 256 / 512, ширина — по пропорции знака.
 *
 * Тело знака — силуэт signMask (внутри всё непрозрачно: тёмное стекло книги
 * остаётся, дыр нет). Край — сужение на 1 px и размытие (feather ~1,5 px):
 * пиксели фона в кромку не попадают, тёмного ореола нет. Снаружи силуэта
 * (сама искра, свечение дуги и искры, блики у книги) прозрачность считается
 * вычитанием фона: фон в точке — гладкая оценка по окрестности без знака;
 * пиксель светлее фона получает альфу по разнице и цвет без примеси фона,
 * темнее фона (тень) — прозрачен.
 */
const MARK_HEIGHTS = [96, 256, 512];
async function transparentMark() {
  const { data, info } = await sharp(SOURCE)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const N = W * H;
  const { mask } = await signMask({ noSparkle: true });

  // Мягкий край тела: сузить на 1 px, размыть
  const shrunk = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      const all =
        mask[p] && mask[p - 1] && mask[p + 1] && mask[p - W] && mask[p + W];
      shrunk[p] = all ? 255 : 0;
    }
  const body = await sharp(Buffer.from(shrunk), {
    raw: { width: W, height: H, channels: 1 },
  })
    .blur(0.8)
    .extractChannel(0)
    .raw()
    .toBuffer();

  // Расстояние до силуэта (квадратное окно) — через утолщение маски
  const grow = (m, R) => {
    const pass = (src, horizontal) => {
      const res = new Uint8Array(N);
      const [outer, inner] = horizontal ? [H, W] : [W, H];
      for (let o = 0; o < outer; o++) {
        const at = (i) => (horizontal ? o * W + i : i * W + o);
        let count = 0;
        for (let i = 0; i < Math.min(R, inner); i++) count += src[at(i)];
        for (let i = 0; i < inner; i++) {
          if (i + R < inner) count += src[at(i + R)];
          if (i - R - 1 >= 0) count -= src[at(i - R - 1)];
          res[at(i)] = count > 0 ? 1 : 0;
        }
      }
      return res;
    };
    return pass(pass(m, true), false);
  };
  const near6 = grow(mask, 6);
  const near16 = grow(mask, 16);
  // Искра и её свечение — по форме самой искры (розовые пиксели), не рамкой
  const core = new Uint8Array(N);
  for (let y = SPARKLE.y0; y <= SPARKLE.y1; y++)
    for (let x = SPARKLE.x0; x <= SPARKLE.x1; x++) {
      const p = y * W + x;
      const [r, g] = [data[p * 3], data[p * 3 + 1]];
      if (r - g > 20 && r > 70 && !mask[p]) core[p] = 1;
    }
  const sparkleGlow = grow(core, 28);
  const inSparkle = (p) => sparkleGlow[p] === 1;

  // Фон: нормированное размытие (два прохода box 2R+1) по пикселям вне знака
  const boxBlur = (src, R) => {
    const tmp = new Float32Array(N);
    const res = new Float32Array(N);
    const cx = (x) => Math.min(W - 1, Math.max(0, x));
    const cy = (y) => Math.min(H - 1, Math.max(0, y));
    for (let y = 0; y < H; y++) {
      let acc = 0;
      for (let x = -R; x <= R; x++) acc += src[y * W + cx(x)];
      for (let x = 0; x < W; x++) {
        tmp[y * W + x] = acc;
        acc += src[y * W + cx(x + R + 1)] - src[y * W + cx(x - R)];
      }
    }
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (let y = -R; y <= R; y++) acc += tmp[cy(y) * W + x];
      for (let y = 0; y < H; y++) {
        res[y * W + x] = acc;
        acc += tmp[cy(y + R + 1) * W + x] - tmp[cy(y - R) * W + x];
      }
    }
    return res;
  };
  const BG_R = 48;
  const smooth = (src) => boxBlur(boxBlur(src, BG_R), BG_R);
  const weight = new Float32Array(N);
  for (let p = 0; p < N; p++) weight[p] = near6[p] || inSparkle(p) ? 0 : 1;
  const wSum = smooth(weight);
  const bg = [0, 1, 2].map((c) => {
    const ch = new Float32Array(N);
    for (let p = 0; p < N; p++) ch[p] = data[p * 3 + c] * weight[p];
    const sum = smooth(ch);
    for (let p = 0; p < N; p++) sum[p] = wSum[p] > 0 ? sum[p] / wSum[p] : 0;
    return sum;
  });

  // Снаружи тела — вычитание фона, только рядом со знаком (дальше — шум
  // JPEG). Зона с плавной границей: у резкой на бликах была бы прямая кромка
  const zoneBits = Buffer.alloc(N);
  for (let p = 0; p < N; p++) zoneBits[p] = near16[p] || inSparkle(p) ? 255 : 0;
  const zone = await sharp(zoneBits, {
    raw: { width: W, height: H, channels: 1 },
  })
    .blur(6)
    .extractChannel(0)
    .raw()
    .toBuffer();
  const DEAD = 10; // разница с фоном, которая считается шумом (0–255)
  const out = Buffer.alloc(N * 4);
  for (let p = 0; p < N; p++) {
    const a1 = body[p] / 255;
    let a2 = 0;
    const fg = [0, 0, 0];
    if (a1 < 1 && zone[p] > 0) {
      for (let c = 0; c < 3; c++) {
        const B = bg[c][p];
        const d = data[p * 3 + c] - B - DEAD;
        if (d > 0) a2 = Math.max(a2, d / (255 - B - DEAD));
      }
      a2 = Math.min(1, a2) * (zone[p] / 255);
      if (a2 > 0)
        for (let c = 0; c < 3; c++) {
          const B = bg[c][p];
          const v = B + (data[p * 3 + c] - B) / a2;
          fg[c] = Math.min(255, Math.max(0, v));
        }
    }
    // Тело поверх свечения (через премультипликацию)
    const alpha = a1 + (1 - a1) * a2;
    for (let c = 0; c < 3; c++) {
      const premul = a1 * data[p * 3 + c] + (1 - a1) * a2 * fg[c];
      out[p * 4 + c] = alpha > 0 ? Math.round(premul / alpha) : 0;
    }
    out[p * 4 + 3] = Math.round(alpha * 255);
  }

  // Границы знака по альфе и поле 4%
  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (out[(y * W + x) * 4 + 3] > 6) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  const left = Math.max(0, x0 - pad);
  const top = Math.max(0, y0 - pad);
  const box = {
    left,
    top,
    width: Math.min(W - 1, x1 + pad) - left + 1,
    height: Math.min(H - 1, y1 + pad) - top + 1,
  };
  const crop = await sharp(out, { raw: { width: W, height: H, channels: 4 } })
    .extract(box)
    .png()
    .toBuffer();
  const aspect = box.width / box.height;
  await Promise.all(
    MARK_HEIGHTS.map((h) =>
      sharp(crop)
        .resize(Math.round(h * aspect), h, { kernel: KERNEL, fit: "fill" })
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toFile(`${OUT}/mark-v3-${h}.png`),
    ),
  );
  return aspect;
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

const background = await frameColor();
await Promise.all([
  ...[512, 256, 192, 96, 32].map((s) =>
    resized(s).toFile(`${OUT}/icon-v3-${s}.png`),
  ),
  resized(180).toFile(`${OUT}/apple-touch-icon-v3.png`),
  maskable(512, background),
  badge(96),
  favicon([16, 32, 48], "app/favicon.ico"),
]);
const aspect = await transparentMark();
console.log("ok, фон maskable:", background);
// Должно совпадать с MARK_ASPECT в components/brand/BlkMark.tsx
console.log("знак без фона, ширина / высота:", aspect.toFixed(4));
