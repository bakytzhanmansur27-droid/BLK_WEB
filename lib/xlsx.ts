import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Минимальный генератор .xlsx без зависимостей: листы с жирной строкой
 * заголовков (закреплена, с автофильтром), шириной колонок по содержимому,
 * необязательной шапкой отчёта над таблицей, итогами под ней и подсветкой
 * значений ниже порога.
 * Формат — Office Open XML в ZIP без сжатия (метод STORE), его открывают
 * Excel, LibreOffice, Numbers и Google Таблицы.
 */

export type Cell = string | number | null | undefined;

const encoder = new TextEncoder();

// ─── CRC-32 (для ZIP) ──────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// ─── ZIP (STORE) ───────────────────────────────────────────────────────────
export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const now = new Date();
  const time =
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date =
    ((now.getFullYear() - 1980) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();

  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // версия для распаковки
    lv.setUint16(6, 0x0800, true); // имена в UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);

    locals.push(local, file.data);
    centrals.push(central);
    offset += local.length + size;
  }

  const centralSize = centrals.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

// ─── Лист ──────────────────────────────────────────────────────────────────
function escapeXml(value: string) {
  return value
    .replace(/[^\x09\x0A\x0D\x20-퟿-�]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 0 → «A», 26 → «AA». */
function columnName(index: number) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function cellXml(value: Cell, ref: string, style: number) {
  const s = style ? ` s="${style}"` : "";
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number" && Number.isFinite(value))
    return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
}

/** Строка заголовков таблицы (с 1) и последняя строка данных. */
function tableRows(s: Sheet) {
  // Шапка отчёта, пустая строка, затем таблица
  const header = s.preamble?.length ? s.preamble.length + 2 : 1;
  return { header, last: header + s.rows.length };
}

/** Диапазон таблицы для автофильтра: «A6:G30». */
function tableRange(s: Sheet) {
  const { header, last } = tableRows(s);
  return `A${header}:${columnName(s.header.length - 1)}${last}`;
}

function rowXml(
  r: number,
  cells: Cell[],
  style: (v: Cell, c: number) => number,
) {
  return `<row r="${r}">${cells
    .map((v, c) => cellXml(v, `${columnName(c)}${r}`, style(v, c)))
    .join("")}</row>`;
}

function sheetXml(s: Sheet) {
  const text = s.textColumns ?? [];
  const footer = s.footer ?? [];
  const rows = tableRows(s);
  // Ширина — по таблице и итогам; длинная шапка отчёта просто выходит вправо.
  // Заголовок жирный (кириллица в нём ~1,2 ширины символа) и с кнопкой
  // автофильтра (~3 символа) — иначе «Экзаме…»
  const widths = s.header.map((h, col) =>
    Math.min(
      60,
      Math.max(
        8,
        Math.ceil(h.length * 1.2) + 5,
        ...[...s.rows, ...footer].map((r) => String(r[col] ?? "").length + 2),
      ),
    ),
  );
  const warn = new Set((s.warn ?? []).map(([r, c]) => `${r}:${c}`));
  const isDanger = (v: Cell, c: number) =>
    s.danger !== undefined &&
    s.danger.columns.includes(c) &&
    typeof v === "number" &&
    v < s.danger.below;

  const body = [
    ...(s.preamble ?? []).map((p, i) =>
      rowXml(i + 1, [p.text], () => (p.title ? 4 : 0)),
    ),
    rowXml(rows.header, s.header, () => 1),
    ...s.rows.map((row, i) =>
      rowXml(rows.header + 1 + i, row, (v, c) =>
        isDanger(v, c)
          ? 3
          : warn.has(`${i}:${c}`)
            ? 6
            : text.includes(c)
              ? 2
              : 0,
      ),
    ),
    // Итоги — через пустую строку, вне автофильтра: сортировка их не тронет
    ...footer.map((row, i) => rowXml(rows.last + 2 + i, row, () => 5)),
  ].join("");

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${rows.header}" topLeftCell="A${rows.header + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${rows.header + 1}" sqref="A${rows.header + 1}"/></sheetView></sheetViews>` +
    `<cols>${widths
      .map(
        (w, i) =>
          `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${text.includes(i) ? ' style="2"' : ""}/>`,
      )
      .join("")}</cols>` +
    `<sheetData>${body}</sheetData>` +
    `<autoFilter ref="${tableRange(s)}"/>` +
    `</worksheet>`
  );
}

const contentTypes = (sheets: number) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
  Array.from(
    { length: sheets },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join("") +
  `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
  `</Types>`;

const ROOT_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
  `</Relationships>`;

// rId1..N — листы, rId(N+1) — стили
const workbookRels = (sheets: number) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  Array.from(
    { length: sheets },
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join("") +
  `<Relationship Id="rId${sheets + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
  `</Relationships>`;

// Стили ячеек: 0 — обычный, 1 — заголовки таблицы (жирный, серый фон, линия
// снизу), 2 — текст (формат «@»), 3 — ниже порога (красный фон и текст),
// 4 — название отчёта (жирный 14), 5 — итоги (жирный), 6 — внимание (жёлтый)
const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF9C0006"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF9C5700"/><name val="Calibri"/></font></fonts>` +
  `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFEB9C"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="7">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` +
  `<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
  `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="4" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

export type Sheet = {
  name: string;
  header: string[];
  rows: Cell[][];
  /** Колонки (с 0) с текстовым форматом: ИИН, телефоны — без потери нулей */
  textColumns?: number[];
  /** Шапка отчёта над таблицей (по строке в колонке A); title — крупно и жирно */
  preamble?: { text: string; title?: boolean }[];
  /** Итоги под таблицей (через пустую строку), жирным */
  footer?: Cell[][];
  /** Подсветка: числа ниже below в этих колонках (с 0) — красным */
  danger?: { columns: number[]; below: number };
  /** Ячейки [строка данных, колонка] (с 0) — жёлтым, «обратите внимание» */
  warn?: [number, number][];
};

/** Имя листа: до 31 символа, без []:*?/\ */
const sheetName = (name: string) =>
  name.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);

/** Книга .xlsx из нескольких листов: байты файла. */
/** Заголовок на языке пользователя: «Дата 1», «Группа*» — по основе. */
function headerLabel(header: string) {
  const [, base, tail] = /^(.*?)((?: \d+)?\*?)$/.exec(header) ?? ["", header, ""];
  return valueLabel(base) + tail;
}

export function buildWorkbook(source: Sheet[]): Uint8Array {
  const sheets = source.map((s) => ({
    ...s,
    header: s.header.map(headerLabel),
  }));
  const names = sheets.map((s) => escapeXml(sheetName(s.name)));
  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${names
      .map(
        (n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join("")}</sheets>` +
    `<definedNames>${sheets
      .map(
        (s, i) =>
          `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${names[i].replace(/'/g, "''")}'!${tableRange(s).replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}</definedName>`,
      )
      .join("")}</definedNames>` +
    `</workbook>`;
  const text = (s: string) => encoder.encode(s);
  return zip([
    { name: "[Content_Types].xml", data: text(contentTypes(sheets.length)) },
    { name: "_rels/.rels", data: text(ROOT_RELS) },
    { name: "xl/workbook.xml", data: text(workbook) },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: text(workbookRels(sheets.length)),
    },
    { name: "xl/styles.xml", data: text(STYLES) },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: text(sheetXml(s)),
    })),
  ]);
}

/** Книга .xlsx с одним листом: байты файла. */
export function buildXlsx(
  sheetName: string,
  header: string[],
  rows: Cell[][],
): Uint8Array {
  return buildWorkbook([{ name: sheetName, header, rows }]);
}

export const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// ─── Чтение .xlsx и .csv ───────────────────────────────────────────────────

/** Файл не прочитан — текст для пользователя. */
export class SpreadsheetError extends Error {}

/** Распакованный файл архива больше лимита (zip-бомба в чужом файле). */
export class ZipTooLargeError extends Error {}

async function inflateRaw(
  data: Uint8Array,
  maxBytes?: number,
): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  if (maxBytes === undefined)
    return new Uint8Array(await new Response(stream).arrayBuffer());
  // С лимитом — по кускам: дальше лимита не распаковываем
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > maxBytes) {
      void reader.cancel();
      throw new ZipTooLargeError("zip entry too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Файлы ZIP-архива по именам (без ZIP64 — для таблиц не нужен). Им же читается .docx. */
export async function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new SpreadsheetError(tr("errors.xlsx.fayl_povrezhden_ili_eto_ne"));
  const count = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  // maxBytes — потолок распакованного файла (ZipTooLargeError)
  const files = new Map<string, (maxBytes?: number) => Promise<Uint8Array>>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50)
      throw new SpreadsheetError(tr("errors.xlsx.fayl_povrezhden_ili_eto_ne"));
    const method = view.getUint16(pos + 10, true);
    const size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const offset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    const dataStart =
      offset +
      30 +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true);
    const data = bytes.subarray(dataStart, dataStart + size);
    files.set(name, async (maxBytes?: number) => {
      if (method === 0) {
        if (maxBytes !== undefined && data.length > maxBytes)
          throw new ZipTooLargeError("zip entry too large");
        return data;
      }
      if (method === 8) return inflateRaw(data, maxBytes);
      throw new SpreadsheetError(tr("errors.xlsx.nepodderzhivaemoe_szhatie_v_xlsx"));
    });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

export function unescapeXml(value: string) {
  return value
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Текст из <si>/<is>: все <t>, кроме фонетических подсказок <rPh>. */
function richText(xml: string) {
  return [
    ...xml
      .replace(/<rPh\b[\s\S]*?<\/rPh>/g, "")
      .matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g),
  ]
    .map((m) => unescapeXml(m[1]))
    .join("");
}

function columnIndex(ref: string) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/** Первый лист .xlsx как таблица строк. */
export async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const files = await unzip(bytes);
  const read = async (name: string) => {
    const get = files.get(name);
    return get ? new TextDecoder().decode(await get()) : null;
  };
  const workbook = await read("xl/workbook.xml");
  if (!workbook) throw new SpreadsheetError(tr("errors.xlsx.eto_ne_kniga_excel_xlsx"));
  const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(workbook)?.[1];
  const rels = (await read("xl/_rels/workbook.xml.rels")) ?? "";
  const target = rid
    ? (new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(
        rels,
      )?.[1] ??
      new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(
        rels,
      )?.[1])
    : undefined;
  const sheetPath = target
    ? target.startsWith("/")
      ? target.slice(1)
      : `xl/${target}`
    : "xl/worksheets/sheet1.xml";
  const sheet = await read(sheetPath);
  if (!sheet) throw new SpreadsheetError(tr("errors.xlsx.v_knige_net_listov"));

  const shared = [
    ...((await read("xl/sharedStrings.xml")) ?? "").matchAll(
      /<si>([\s\S]*?)<\/si>/g,
    ),
  ].map((m) => richText(m[1]));

  const table: string[][] = [];
  for (const row of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(/\br="(\d+)"/.exec(row[1])?.[1] ?? table.length + 1) - 1;
    const cells: string[] = [];
    let col = 0;
    for (const c of row[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const ref = /\br="([A-Z]+\d*)"/.exec(attrs)?.[1];
      if (ref) col = columnIndex(ref);
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const body = c[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = "";
      if (type === "s") value = shared[Number(v)] ?? "";
      else if (type === "inlineStr") value = richText(body);
      else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
      else if (v !== undefined) value = unescapeXml(v);
      cells[col] = value;
      col++;
    }
    table[r] = Array.from(cells, (x) => x ?? "");
  }
  return Array.from(table, (x) => x ?? []);
}

/** CSV: разделитель «;», «,» или табуляция; кавычки по RFC 4180. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [";", ",", "\t"].reduce((best, d) =>
    firstLine.split(d).length > firstLine.split(best).length ? d : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** .xlsx или .csv → таблица строк; иначе SpreadsheetError с пояснением. */
export async function readSpreadsheet(file: {
  name: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
}): Promise<string[][]> {
  const name = file.name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".xlsx")) return readXlsx(bytes);
  if (name.endsWith(".csv")) {
    // Excel в Windows сохраняет CSV в cp1251 — пробуем, если UTF-8 не подошёл
    const utf8 = new TextDecoder("utf-8").decode(bytes);
    const text = utf8.includes("�")
      ? new TextDecoder("windows-1251").decode(bytes)
      : utf8;
    return parseCsv(text);
  }
  if (name.endsWith(".xls"))
    throw new SpreadsheetError(
      tr("errors.xlsx.staryy_format_xls_ne_podderzhivaetsya"),
    );
  throw new SpreadsheetError(tr("errors.xlsx.zagruzite_fayl_xlsx_ili_csv"));
}
