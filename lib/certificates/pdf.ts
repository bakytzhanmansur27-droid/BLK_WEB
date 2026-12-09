/**
 * PDF справки (A4): строгий чёрно-белый документ в стиле транскрипта —
 * логотип и название учреждения, «СПРАВКА», номер и дата, текст по шаблону,
 * подписант, подпись и печать картинками, QR-код и ссылка проверки
 * подлинности. Собирается на сервере (/api/certificates, предпросмотр —
 * /api/admin/certificates/preview); байты PDF хранятся, их sha256 — в базе.
 * Шрифт — PT Sans (OFL, lib/certificates/fonts): кириллица и казахские буквы.
 */
import fontkit from "@pdf-lib/fontkit";
import {
  degrees,
  PDFDocument,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import qrcode from "qrcode-generator";
import { pruneFont } from "./font-prune";
import { BRAND } from "@/lib/data/institution";

export type CertificateImage = { bytes: Uint8Array; type: "png" | "jpg" };

export type CertificatePdfInput = {
  institution: string;
  logo: CertificateImage | null;
  number: string;
  /** ДД.ММ.ГГГГ */
  date: string;
  /** Текст справки (шаблон с подставленными полями) */
  text: string;
  signerName: string;
  signerPosition: string;
  stamp: Uint8Array | null;
  signature: Uint8Array | null;
  verify: { url: string; label: string; code: string };
  issuedAt: Date;
  /** Предпросмотр: «ОБРАЗЕЦ» по диагонали */
  sample?: boolean;
  fonts: { regular: Uint8Array; bold: Uint8Array };
};

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = { x: 62, top: 56, bottom: 52 };
const INK = rgb(0.067, 0.067, 0.067);
const MUTED = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.8, 0.8, 0.8);
const TITLE = "СПРАВКА";
const VERIFY_TITLE = "Проверить подлинность:";
const VERIFY_NOTE =
  "Наведите камеру телефона на QR-код или откройте ссылку: страница покажет номер, дату выдачи и статус справки.";
const SAMPLE = "ОБРАЗЕЦ";
/** Подписи документа, кроме данных: их символы нужны в шрифте */
const LABELS = [
  TITLE,
  VERIFY_TITLE,
  VERIFY_NOTE,
  SAMPLE,
  "№ от",
  "Код проверки:",
  "Сформировано в Blvck App",
  "М. П.",
  "0123456789.,:;-–—/()«»",
];

/** Точка в «Blvck.App» — тёмный бренда, как в транскрипте (виден на белом) */
const BRAND_DOT = rgb(
  ...([1, 3, 5].map((i) => parseInt(BRAND.deep.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ]),
);

/**
 * Строки по ширине (первая — firstWidth): слова не рвём, слишком длинное
 * слово — по символам.
 */
function wrap(
  text: string,
  font: PDFFont,
  size: number,
  width: number,
  firstWidth = width,
) {
  const lines: string[][] = [];
  let line: string[] = [];
  let lineWidth = 0;
  const space = font.widthOfTextAtSize(" ", size);
  const limit = () => (lines.length ? width : firstWidth);
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    const parts: string[] = [];
    let word = raw;
    while (font.widthOfTextAtSize(word, size) > width && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width)
        n--;
      parts.push(word.slice(0, n));
      word = word.slice(n);
    }
    parts.push(word);
    for (const w of parts) {
      const ww = font.widthOfTextAtSize(w, size);
      if (line.length && lineWidth + space + ww > limit()) {
        lines.push(line);
        line = [];
        lineWidth = 0;
      }
      lineWidth += (line.length ? space : 0) + ww;
      line.push(w);
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * Абзац по ширине (последняя строка — влево), первая строка — с отступом.
 * Возвращает y под абзацем.
 */
function paragraph(
  page: PDFPage,
  text: string,
  opts: {
    font: PDFFont;
    size: number;
    x: number;
    y: number;
    width: number;
    leading: number;
    indent: number;
  },
) {
  const { font, size, x, width, leading, indent } = opts;
  let y = opts.y;
  const space = font.widthOfTextAtSize(" ", size);
  const all = wrap(text, font, size, width, width - indent);
  all.forEach((words, i) => {
    const left = x + (i === 0 ? indent : 0);
    const avail = width - (i === 0 ? indent : 0);
    const last = i === all.length - 1;
    const widths = words.map((w) => font.widthOfTextAtSize(w, size));
    const total = widths.reduce((a, b) => a + b, 0);
    const gap =
      !last && words.length > 1 ? (avail - total) / (words.length - 1) : space;
    let cx = left;
    words.forEach((w, j) => {
      page.drawText(w, { x: cx, y, size, font, color: INK });
      cx += widths[j] + gap;
    });
    y -= leading;
  });
  return y;
}

/** Картинка в рамке maxW × maxH с сохранением пропорций. */
function fit(img: PDFImage, maxW: number, maxH: number) {
  const k = Math.min(maxW / img.width, maxH / img.height, 1e9);
  return { width: img.width * k, height: img.height * k };
}

/** QR (уровень M) квадратом size в точке (x, y — левый нижний угол). */
function drawQr(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  size: number,
) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = size / n;
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      if (!qr.isDark(row, col)) {
        col++;
        continue;
      }
      let end = col;
      while (end + 1 < n && qr.isDark(row, end + 1)) end++;
      page.drawRectangle({
        x: x + col * cell,
        y: y + size - (row + 1) * cell,
        width: (end - col + 1) * cell,
        height: cell,
        color: INK,
      });
      col = end + 1;
    }
  }
}

export async function buildCertificatePdf(
  input: CertificatePdfInput,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // Шрифт — только с глифами этого документа (font-prune.ts)
  const chars = [
    ...LABELS,
    input.institution,
    input.number,
    input.date,
    input.text,
    input.signerName,
    input.signerPosition,
    input.verify.label,
    input.verify.code,
  ].join("");
  const regular = await doc.embedFont(pruneFont(input.fonts.regular, chars), {
    subset: false,
  });
  const bold = await doc.embedFont(pruneFont(input.fonts.bold, chars), {
    subset: false,
  });
  const page = doc.addPage([A4.width, A4.height]);
  const width = A4.width - MARGIN.x * 2;

  doc.setTitle(`Справка № ${input.number}`);
  doc.setAuthor(input.institution);
  doc.setSubject("Справка с места учёбы");
  doc.setCreator("Blvck.App");
  doc.setProducer("Blvck.App");
  doc.setLanguage("ru-RU");
  doc.setCreationDate(input.issuedAt);
  doc.setModificationDate(input.issuedAt);

  // --- Шапка: логотип и название учреждения, справа — Blvck.App
  let y = A4.height - MARGIN.top;
  const headTop = y;
  let textX = MARGIN.x;
  if (input.logo) {
    const logo =
      input.logo.type === "png"
        ? await doc.embedPng(input.logo.bytes)
        : await doc.embedJpg(input.logo.bytes);
    const box = fit(logo, 52, 52);
    page.drawImage(logo, {
      x: MARGIN.x,
      y: headTop - 52 + (52 - box.height) / 2,
      ...box,
    });
    textX = MARGIN.x + 64;
  }
  const brandSize = 10;
  const brandWidth =
    bold.widthOfTextAtSize("Blvck", brandSize) +
    bold.widthOfTextAtSize("App", brandSize) +
    brandSize * 0.32;
  const nameWidth = MARGIN.x + width - textX - brandWidth - 24;
  const nameLines = wrap(input.institution, bold, 13, nameWidth).slice(0, 3);
  const nameHeight = nameLines.length * 16;
  let ny = headTop - Math.max(0, (52 - nameHeight) / 2) - 12;
  for (const words of nameLines) {
    page.drawText(words.join(" "), {
      x: textX,
      y: ny,
      size: 13,
      font: bold,
      color: INK,
    });
    ny -= 16;
  }
  const brandX = MARGIN.x + width - brandWidth;
  const brandY = headTop - 30;
  page.drawText("Blvck", {
    x: brandX,
    y: brandY,
    size: brandSize,
    font: bold,
    color: MUTED,
  });
  const dotX =
    brandX + bold.widthOfTextAtSize("Blvck", brandSize) + brandSize * 0.16;
  page.drawCircle({
    x: dotX,
    y: brandY + 1.1,
    size: brandSize * 0.1,
    color: BRAND_DOT,
  });
  page.drawText("App", {
    x: dotX + brandSize * 0.16,
    y: brandY,
    size: brandSize,
    font: bold,
    color: MUTED,
  });
  y = Math.min(headTop - 52, ny + 4) - 12;
  page.drawLine({
    start: { x: MARGIN.x, y },
    end: { x: MARGIN.x + width, y },
    thickness: 1.5,
    color: INK,
  });

  // --- Заголовок, номер и дата
  y -= 52;
  const title = TITLE;
  const titleSize = 20;
  // Разрядка заголовка — посимвольно
  const tracking = 3;
  const titleWidth =
    [...title].reduce((w, ch) => w + bold.widthOfTextAtSize(ch, titleSize), 0) +
    tracking * (title.length - 1);
  let tx = MARGIN.x + (width - titleWidth) / 2;
  for (const ch of title) {
    page.drawText(ch, { x: tx, y, size: titleSize, font: bold, color: INK });
    tx += bold.widthOfTextAtSize(ch, titleSize) + tracking;
  }
  y -= 22;
  const sub = `№ ${input.number} от ${input.date}`;
  page.drawText(sub, {
    x: MARGIN.x + (width - regular.widthOfTextAtSize(sub, 11)) / 2,
    y,
    size: 11,
    font: regular,
    color: INK,
  });

  // --- Текст
  y -= 44;
  for (const para of input.text
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    y = paragraph(page, para, {
      font: regular,
      size: 12,
      x: MARGIN.x,
      y,
      width,
      leading: 19,
      indent: 28,
    });
    y -= 6;
  }

  // --- Подписант: должность слева, подпись по центру, ФИО справа; печать поверх
  y -= 56;
  const signY = y;
  const posLines = wrap(input.signerPosition || "", regular, 11.5, 190);
  posLines.forEach((words, i) =>
    page.drawText(words.join(" "), {
      x: MARGIN.x,
      y: signY - i * 15,
      size: 11.5,
      font: regular,
      color: INK,
    }),
  );
  if (input.signerName) {
    const w = regular.widthOfTextAtSize(input.signerName, 11.5);
    page.drawText(input.signerName, {
      x: MARGIN.x + width - w,
      y: signY,
      size: 11.5,
      font: regular,
      color: INK,
    });
  }
  const lineFrom = MARGIN.x + 215;
  const lineTo = MARGIN.x + width - 150;
  page.drawLine({
    start: { x: lineFrom, y: signY - 3 },
    end: { x: lineTo, y: signY - 3 },
    thickness: 0.6,
    color: RULE,
  });
  if (input.stamp) {
    const stamp = await doc.embedPng(input.stamp);
    const box = fit(stamp, 118, 118);
    page.drawImage(stamp, {
      x: lineFrom - 30,
      y: signY - box.height / 2 - 8,
      ...box,
    });
  }
  if (input.signature) {
    const signature = await doc.embedPng(input.signature);
    const box = fit(signature, lineTo - lineFrom - 10, 54);
    page.drawImage(signature, {
      x: lineFrom + (lineTo - lineFrom - box.width) / 2,
      y: signY - 8,
      ...box,
    });
  }
  page.drawText("М. П.", {
    x: MARGIN.x,
    y: signY - Math.max(posLines.length, 1) * 15 - 22,
    size: 9.5,
    font: regular,
    color: MUTED,
  });

  // --- Проверка подлинности: QR и ссылка
  const qrSize = 78;
  const qrY = MARGIN.bottom + 26;
  page.drawLine({
    start: { x: MARGIN.x, y: qrY + qrSize + 14 },
    end: { x: MARGIN.x + width, y: qrY + qrSize + 14 },
    thickness: 0.6,
    color: RULE,
  });
  drawQr(page, input.verify.url, MARGIN.x, qrY, qrSize);
  const vx = MARGIN.x + qrSize + 16;
  page.drawText(VERIFY_TITLE, {
    x: vx,
    y: qrY + qrSize - 14,
    size: 10.5,
    font: bold,
    color: INK,
  });
  page.drawText(input.verify.label, {
    x: vx,
    y: qrY + qrSize - 30,
    size: 10.5,
    font: regular,
    color: INK,
  });
  page.drawText(`Код проверки: ${input.verify.code}`, {
    x: vx,
    y: qrY + qrSize - 46,
    size: 9.5,
    font: regular,
    color: MUTED,
  });
  wrap(VERIFY_NOTE, regular, 8.5, width - qrSize - 16).forEach((words, i) =>
    page.drawText(words.join(" "), {
      x: vx,
      y: qrY + 10 - i * 11,
      size: 8.5,
      font: regular,
      color: MUTED,
    }),
  );
  const generated = `Сформировано в Blvck.App ${input.issuedAt.toLocaleString(
    "ru-RU",
    {
      timeZone: "Asia/Almaty",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  )}`;
  page.drawText(generated, {
    x: MARGIN.x + width - regular.widthOfTextAtSize(generated, 8),
    y: MARGIN.bottom - 18,
    size: 8,
    font: regular,
    color: MUTED,
  });

  if (input.sample) {
    const mark = SAMPLE;
    const size = 96;
    const w = bold.widthOfTextAtSize(mark, size);
    page.drawText(mark, {
      x: A4.width / 2 - (w / 2) * Math.cos(Math.PI / 6),
      y: A4.height / 2 - (w / 2) * Math.sin(Math.PI / 6),
      size,
      font: bold,
      color: rgb(0.85, 0.85, 0.85),
      opacity: 0.55,
      rotate: degrees(30),
    });
  }

  return doc.save({ useObjectStreams: false });
}
