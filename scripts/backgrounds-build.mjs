/**
 * Фоны кабинета студента: design/backgrounds/src → public/backgrounds/opt
 * (исходники в деплой не попадают).
 * Запуск: npm run backgrounds:build (новый фон — файл IMG_NNNN.* в src и строка
 * с названием и категорией в lib/backgrounds.ts).
 *
 * Для каждой картинки:
 *   1. Полосы по краям (чёрные / белые, как у скриншота IMG_0923) — обрезаются.
 *   2. Телефон — 9:19.5 (1200 × 2600), cover с фокусом sharp «attention» (или
 *      ручная точка FOCUS): главный объект остаётся в кадре.
 *   3. Веб — 16:9 (1920 × 1080): картинка в центре во всю высоту, края —
 *      размытое продолжение той же картинки, переход мягкий, без чёрных полос.
 *   4. Светлый верх (шапка, ~20 % высоты) — запекается мягкий тёмный градиент.
 *   5. minDim — наименьшее затемнение слоя, при котором серые подписи
 *      (--color-blk-muted при выбранном фоне — #c4c6ce; белый проходит раньше)
 *      дают ≥ 4.5:1 в зонах текста, без размытия слоя (ползунок — от 0):
 *      шапка — на фоне под градиентом .g-bg-edges, середина — на стеклянных
 *      карточках (при выбранном фоне подложка стекла плотнее — glass.css), низ — на острове под нижним градиентом; веб — карточки по
 *      всему экрану. Фон под строкой текста — среднее по блоку 12 × 12 px,
 *      в каждой зоне должны проходить 95 % блоков.
 *   6. WebP: телефон ~1200, веб ~1920, миниатюра 300 px. Имя — с хэшем
 *      содержимого: пересобранный фон получает новый адрес (кеш браузера).
 *
 * Итог — lib/backgrounds-data.ts (сгенерирован, руками не править).
 */
import sharp from "sharp";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const SRC = "design/backgrounds/src";
const OUT = "public/backgrounds/opt";
const DATA = "lib/backgrounds-data.ts";
const PUBLIC_PREFIX = "/backgrounds/opt";

const MOBILE = { w: 1200, h: 2600 };
const WEB = { w: 1920, h: 1080 };
/** Ширина картинки в центре веб-версии (остальное — размытые края). */
const WEB_CENTER_W = 1000;
const WEB_FEATHER = 150;
const THUMB = { w: 300, h: 650 };
const QUALITY = { mobile: 78, web: 78, thumb: 70 };
const MAX_TOTAL_MB = 15;

/** Затемнение слоя: границы ползунка (lib/backgrounds.ts — те же). */
const DIM_MAX = 0.75;
/** Экраны в CSS px: телефон (Главная 390 × 844) и веб. */
const SCREEN = { w: 390, h: 844 };
const WEB_SCREEN = { w: 1440, h: 900 };
/** Блок «фон под строкой текста», px. */
const BLOCK = 12;
/** Зоны Главной мобилки по высоте, px: шапка, карточки, остров. */
const HEADER_END = 95;
const ISLAND_START = 740;
/** Градиенты слоя (.g-bg-edges): сверху 0.55 → 0 за 160 px, снизу 0.6 → 0 за 180 px. */
const EDGE_TOP = { alpha: 0.55, px: 160 };
const EDGE_BOTTOM = { alpha: 0.6, px: 180 };
/**
 * Стеклянная карточка при выбранном фоне (app/glass.css, html[data-student-bg]):
 * --g-scrim 0.4 и самый светлый край --g-fill.
 */
const CARD_SCRIM = 0.4;
const CARD_FILL = 0.08;
/** Остров при выбранном фоне: --g-scrim-island 0.5 и светлый край --g-fill-island. */
const ISLAND_SCRIM = 0.5;
const ISLAND_FILL = 0.1;
/** Серые подписи при выбранном фоне (--color-blk-muted) — самые тёмные из текстов. */
const MUTED = "#c4c6ce";
const CONTRAST = 4.5;
/** Доля блоков зоны, где контраст должен выполняться. */
const COVERAGE = 0.95;
/** Ручная поправка minDim (доли) после просмотра сетки: фон → не ниже. */
const MIN_DIM_OVERRIDE = {};
/** Светлый верх: выше этого среднего (0…1) запекаем градиент. */
const LIGHT_TOP = 0.32;

/**
 * Ручная точка фокуса (доли 0…1 от ширины / высоты исходника после обрезки
 * полос) — где «attention» промахивается. Заполняется после просмотра сетки.
 */
const FOCUS = {
  // attention выбирает закат, а человек на машине уходит за левый край
  "0907": { x: 0.4, y: 0.62 },
  // веб: пагода внизу кадра срезалась
  "0913": { y: 0.62 },
};

// ---------------------------------------------------------------------------

const lin = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const MUTED_L = lum(...hex(MUTED));
/** Наибольшая яркость подложки, при которой серый текст даёт CONTRAST. */
const MAX_BG_L = (MUTED_L + 0.05) / CONTRAST - 0.05;

const hash = (buf) =>
  createHash("sha256").update(buf).digest("hex").slice(0, 8);

/** Полосы по краям: ряд почти одного цвета, чёрный или белый. */
async function trimBars(file) {
  const { data, info } = await sharp(file)
    .rotate()
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const isBar = (values) => {
    let sum = 0;
    for (const v of values) sum += v;
    const mean = sum / values.length;
    let dev = 0;
    for (const v of values) dev += (v - mean) ** 2;
    const sd = Math.sqrt(dev / values.length);
    return sd < 4 && (mean < 8 || mean > 247);
  };
  const row = (y) => data.subarray(y * w, y * w + w);
  const col = (x) => {
    const out = new Uint8Array(h);
    for (let y = 0; y < h; y++) out[y] = data[y * w + x];
    return out;
  };
  // Полоса — меньше 15 % стороны: дальше это тёмная (светлая) часть кадра
  const limitY = Math.floor(h * 0.15);
  const limitX = Math.floor(w * 0.15);
  let top = 0;
  while (top < limitY && isBar(row(top))) top++;
  let bottom = 0;
  while (bottom < limitY && isBar(row(h - 1 - bottom))) bottom++;
  let left = 0;
  while (left < limitX && isBar(col(left))) left++;
  let right = 0;
  while (right < limitX && isBar(col(w - 1 - right))) right++;
  // Тонкая кромка в пару пикселей — шум сжатия, не полоса
  const cut = (n, size) =>
    n >= Math.max(4, size * 0.01) && n < Math.floor(size * 0.15) ? n : 0;
  top = cut(top, h);
  bottom = cut(bottom, h);
  left = cut(left, w);
  right = cut(right, w);
  const region = {
    left,
    top,
    width: w - left - right,
    height: h - top - bottom,
  };
  const buf = await sharp(file).rotate().extract(region).toBuffer();
  return {
    buf,
    width: region.width,
    height: region.height,
    trimmed: { top, bottom, left, right },
  };
}

/** Кадр нужной пропорции вокруг ручной точки фокуса. */
function focusBox(width, height, aspect, focus) {
  // aspect = высота / ширина
  if (height / width < aspect) {
    const cw = Math.round(height / aspect);
    const left = Math.min(
      width - cw,
      Math.max(0, Math.round(focus.x * width - cw / 2)),
    );
    return { left, top: 0, width: cw, height };
  }
  const ch = Math.round(width * aspect);
  const top = Math.min(
    height - ch,
    Math.max(0, Math.round(focus.y * height - ch / 2)),
  );
  return { left: 0, top, width, height: ch };
}

/** cover с фокусом: ручная точка или sharp attention. */
async function cover(src, w, h, focus) {
  if (focus) {
    const box = focusBox(src.width, src.height, h / w, {
      x: 0.5,
      y: 0.5,
      ...focus,
    });
    return sharp(src.buf)
      .extract(box)
      .resize(w, h, { kernel: "lanczos3" })
      .toBuffer();
  }
  return sharp(src.buf)
    .resize(w, h, {
      fit: "cover",
      position: sharp.strategy.attention,
      kernel: "lanczos3",
    })
    .toBuffer();
}

/** Средняя яркость (0…1) всей картинки и верхней зоны. */
async function brightness(buf, w, h) {
  // stats() считает по входу, а не по результату цепочки — сначала буфер
  const grey = await sharp(buf).greyscale().toBuffer();
  const all = await sharp(grey).stats();
  const topBuf = await sharp(grey)
    .extract({ left: 0, top: 0, width: w, height: Math.round(h * 0.2) })
    .toBuffer();
  const top = await sharp(topBuf).stats();
  return {
    luma: all.channels[0].mean / 255,
    topLuma: top.channels[0].mean / 255,
  };
}

/** Мягкий тёмный градиент сверху: от alpha до нуля на 32 % высоты. */
function topShade(w, h, alpha) {
  return Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#000" stop-opacity="${alpha}"/>
        <stop offset="0.12" stop-color="#000" stop-opacity="${(alpha * 0.8).toFixed(3)}"/>
        <stop offset="0.32" stop-color="#000" stop-opacity="0"/>
      </linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
    </svg>`,
  );
}

const shadeAlpha = (topLuma) =>
  topLuma > LIGHT_TOP ? Math.min(0.6, Math.max(0.3, (topLuma - 0.2) * 1.6)) : 0;

async function withShade(buf, w, h, alpha) {
  if (!alpha) return buf;
  return sharp(buf)
    .composite([{ input: topShade(w, h, alpha) }])
    .toBuffer();
}

/** Веб 16:9: картинка в центре, края — размытое продолжение. */
async function webVersion(src, focus) {
  const back = await sharp(await cover(src, WEB.w, WEB.h, focus))
    .blur(45)
    .modulate({ brightness: 0.82, saturation: 1.1 })
    .toBuffer();
  const centerRaw = await cover(src, WEB_CENTER_W, WEB.h, focus);
  const mask = Buffer.from(
    `<svg width="${WEB_CENTER_W}" height="${WEB.h}" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity="0"/>
        <stop offset="${WEB_FEATHER / WEB_CENTER_W}" stop-color="#fff" stop-opacity="1"/>
        <stop offset="${1 - WEB_FEATHER / WEB_CENTER_W}" stop-color="#fff" stop-opacity="1"/>
        <stop offset="1" stop-color="#fff" stop-opacity="0"/>
      </linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
    </svg>`,
  );
  const center = await sharp(centerRaw)
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  return sharp(back)
    .composite([
      { input: center, left: Math.round((WEB.w - WEB_CENTER_W) / 2), top: 0 },
    ])
    .toBuffer();
}

/** Средний цвет блоков BLOCK × BLOCK картинки, вписанной в экран cover. */
async function blocks(buf, screen) {
  const { data } = await sharp(buf)
    .resize(screen.w, screen.h, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = [];
  for (let by = 0; by + BLOCK <= screen.h; by += BLOCK)
    for (let bx = 0; bx + BLOCK <= screen.w; bx += BLOCK) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = by; y < by + BLOCK; y++)
        for (let x = bx; x < bx + BLOCK; x++) {
          const i = (y * screen.w + x) * 3;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
      const n = BLOCK * BLOCK;
      out.push({ y: by + BLOCK / 2, rgb: [r / n, g / n, b / n] });
    }
  return out;
}

const edge = (alpha, px, dist) => Math.max(0, alpha * (1 - dist / px));

/** Что лежит над фоном в блоке телефона: множитель и добавка (sRGB). */
function mobileCover(y) {
  if (y < HEADER_END)
    return {
      k: 1 - edge(EDGE_TOP.alpha, EDGE_TOP.px, y),
      add: 0,
      zone: "шапка",
    };
  if (y >= ISLAND_START) {
    const k =
      (1 - edge(EDGE_BOTTOM.alpha, EDGE_BOTTOM.px, SCREEN.h - y)) *
      (1 - ISLAND_SCRIM) *
      (1 - ISLAND_FILL);
    return { k, add: 255 * ISLAND_FILL, zone: "остров" };
  }
  return {
    k: (1 - CARD_SCRIM) * (1 - CARD_FILL),
    add: 255 * CARD_FILL,
    zone: "карточки",
  };
}
const WEB_COVER = {
  k: (1 - CARD_SCRIM) * (1 - CARD_FILL),
  add: 255 * CARD_FILL,
  zone: "веб",
};

/**
 * Наименьшее затемнение (шаг 0.05), при котором подписи читаются во всех
 * зонах текста телефона и веба. Возвращает и зону, которая его задала.
 */
async function minDim(mobile, web) {
  const cells = [
    ...(await blocks(mobile, SCREEN)).map((c) => ({
      ...c,
      ...mobileCover(c.y),
    })),
    ...(await blocks(web, WEB_SCREEN)).map((c) => ({ ...c, ...WEB_COVER })),
  ];
  const zones = [...new Set(cells.map((c) => c.zone))];
  let binding = null;
  for (let step = 0; step <= DIM_MAX * 100; step += 5) {
    const d = step / 100;
    let worst = null;
    for (const zone of zones) {
      const ls = cells
        .filter((c) => c.zone === zone)
        .map(({ rgb, k, add }) => lum(...rgb.map((v) => v * (1 - d) * k + add)))
        .sort((a, b) => a - b);
      const p = ls[Math.min(ls.length - 1, Math.floor(ls.length * COVERAGE))];
      if (p > MAX_BG_L) worst = zone;
    }
    if (!worst) return { minDim: d, reached: true, zone: binding };
    binding = worst;
    if (step + 5 > DIM_MAX * 100)
      return { minDim: DIM_MAX, reached: false, zone: worst };
  }
  return { minDim: DIM_MAX, reached: false, zone: null };
}

// ---------------------------------------------------------------------------

const sources = readdirSync(SRC)
  .filter((f) => /^IMG_\d+\.(jpe?g|png|webp)$/i.test(f))
  .sort();
if (!sources.length) throw new Error(`Нет картинок в ${SRC}`);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const entries = [];
let total = 0;
for (const file of sources) {
  const id = file.match(/^IMG_(\d+)/i)[1];
  const focus = FOCUS[id];
  const src = await trimBars(join(SRC, file));

  const mobileRaw = await cover(src, MOBILE.w, MOBILE.h, focus);
  const { luma, topLuma } = await brightness(mobileRaw, MOBILE.w, MOBILE.h);
  const shade = shadeAlpha(topLuma);
  let mobile = await withShade(mobileRaw, MOBILE.w, MOBILE.h, shade);
  let web = await withShade(await webVersion(src, focus), WEB.w, WEB.h, shade);
  let { minDim: dim, reached, zone } = await minDim(mobile, web);
  // Слишком светлый даже при DIM_MAX — приглушаем саму картинку, пока не уложится
  let dimmed = 1;
  while (!reached && dimmed > 0.6) {
    dimmed = +(dimmed - 0.1).toFixed(2);
    const darker = (buf) =>
      sharp(buf).modulate({ brightness: dimmed }).toBuffer();
    mobile = await darker(
      await withShade(mobileRaw, MOBILE.w, MOBILE.h, shade),
    );
    web = await darker(
      await withShade(await webVersion(src, focus), WEB.w, WEB.h, shade),
    );
    ({ minDim: dim, reached, zone } = await minDim(mobile, web));
  }
  if (dimmed < 1) console.log(`${id}: картинка приглушена до ${dimmed}`);
  if (MIN_DIM_OVERRIDE[id] > dim) dim = MIN_DIM_OVERRIDE[id];

  const outputs = {
    mobile: await sharp(mobile)
      .webp({ quality: QUALITY.mobile, effort: 6 })
      .toBuffer(),
    web: await sharp(web).webp({ quality: QUALITY.web, effort: 6 }).toBuffer(),
    thumb: await sharp(mobile)
      .resize(THUMB.w, THUMB.h, { kernel: "lanczos3" })
      .webp({ quality: QUALITY.thumb, effort: 6 })
      .toBuffer(),
  };
  const paths = {};
  for (const [kind, buf] of Object.entries(outputs)) {
    const name = `${id}-${kind[0]}.${hash(buf)}.webp`;
    writeFileSync(join(OUT, name), buf);
    paths[kind] = `${PUBLIC_PREFIX}/${name}`;
    total += buf.length;
  }
  entries.push({
    id,
    ...paths,
    minDim: dim,
    luma: +luma.toFixed(3),
    topLuma: +topLuma.toFixed(3),
    shade: +shade.toFixed(2),
  });
  const t = src.trimmed;
  const trimmed =
    t.top || t.bottom || t.left || t.right
      ? ` полосы ${t.top}/${t.right}/${t.bottom}/${t.left}`
      : "";
  console.log(
    `${id}: яркость ${luma.toFixed(2)}, верх ${topLuma.toFixed(2)}` +
      `${shade ? `, градиент ${shade.toFixed(2)}` : ""}, minDim ${dim}` +
      `${zone ? ` · ${zone}` : ""}${reached ? "" : " (предел)"}${trimmed}${focus ? " · фокус вручную" : ""}`,
  );
}

const lines = entries.map(
  (e) =>
    `  { id: "${e.id}", mobile: "${e.mobile}", web: "${e.web}", thumb: "${e.thumb}", minDim: ${e.minDim}, luma: ${e.luma}, topLuma: ${e.topLuma}, shade: ${e.shade} },`,
);
writeFileSync(
  DATA,
  `// Сгенерировано scripts/backgrounds-build.mjs (npm run backgrounds:build) — не править руками.
// minDim — наименьшее затемнение слоя (0…1), luma / topLuma — средняя яркость
// всей картинки и верхних 20 %, shade — запечённый градиент сверху (0 — нет).

export type BackgroundFile = {
  id: string;
  mobile: string;
  web: string;
  thumb: string;
  minDim: number;
  luma: number;
  topLuma: number;
  shade: number;
};

export const BACKGROUND_FILES: readonly BackgroundFile[] = [
${lines.join("\n")}
];
`,
);

const mb = total / 1024 / 1024;
console.log(
  `\n${entries.length} фонов, всего ${mb.toFixed(1)} МБ → ${OUT}, ${DATA}`,
);
if (mb > MAX_TOTAL_MB) {
  console.error(`Больше ${MAX_TOTAL_MB} МБ — уменьшите качество в QUALITY`);
  process.exit(1);
}
// statSync — чтобы каталог точно существовал к концу (Windows держит дескрипторы)
statSync(OUT);
