/**
 * Шрифт TrueType только с нужными глифами — для PDF справки.
 *
 * Подмножество шрифта средствами pdf-lib (subset: true, @pdf-lib/fontkit
 * 1.1.1) теряет часть глифов: в pdf.js и Chrome пропадают буквы. Полный PT
 * Sans — ~280 КБ на начертание в каждой справке. Поэтому шрифт «прореживаем»
 * сами: номера глифов и все таблицы (cmap, hmtx, GPOS…) остаются как есть,
 * у ненужных глифов в glyf просто нет контуров. Такой файл встраивается
 * целиком (subset: false) и одинаково читается везде.
 *
 * Выбрасываются hdmx (необязательные ширины для экрана), DSIG (подпись шрифта
 * после правки недействительна) и GSUB (замены вроде лигатур вели бы на
 * глифы, которых нет).
 */
import fontkit from "@pdf-lib/fontkit";

const DROP = new Set(["hdmx", "DSIG", "GSUB"]);

type Table = { tag: string; data: Uint8Array };

function readTables(font: Uint8Array): Table[] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const count = view.getUint16(4);
  const tables: Table[] = [];
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...font.subarray(at, at + 4));
    const offset = view.getUint32(at + 8);
    const length = view.getUint32(at + 12);
    tables.push({ tag, data: font.subarray(offset, offset + length) });
  }
  return tables;
}

function checksum(data: Uint8Array) {
  const padded = new Uint8Array((data.length + 3) & ~3);
  padded.set(data);
  const view = new DataView(padded.buffer);
  let sum = 0;
  for (let i = 0; i < padded.length; i += 4)
    sum = (sum + view.getUint32(i)) >>> 0;
  return sum;
}

/** Компоненты составного глифа (Ё = Е + ¨ и т. п.). */
function components(glyph: Uint8Array): number[] {
  if (glyph.length < 10) return [];
  const view = new DataView(glyph.buffer, glyph.byteOffset, glyph.byteLength);
  if (view.getInt16(0) >= 0) return [];
  const out: number[] = [];
  let at = 10;
  for (;;) {
    const flags = view.getUint16(at);
    out.push(view.getUint16(at + 2));
    at += 4 + (flags & 0x0001 ? 4 : 2);
    if (flags & 0x0008) at += 2;
    else if (flags & 0x0040) at += 4;
    else if (flags & 0x0080) at += 8;
    if (!(flags & 0x0020)) break;
  }
  return out;
}

/** TrueType-шрифт, в котором есть контуры только у глифов символов text. */
export function pruneFont(font: Uint8Array, text: string): Uint8Array {
  const tables = readTables(font);
  const get = (tag: string) => tables.find((t) => t.tag === tag)?.data;
  const head = get("head");
  const loca = get("loca");
  const glyf = get("glyf");
  const maxp = get("maxp");
  if (!head || !loca || !glyf || !maxp) return font;
  const headView = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const longLoca = headView.getInt16(50) === 1;
  const numGlyphs = new DataView(
    maxp.buffer,
    maxp.byteOffset,
    maxp.byteLength,
  ).getUint16(4);
  const locaView = new DataView(loca.buffer, loca.byteOffset, loca.byteLength);
  const offset = (i: number) =>
    longLoca ? locaView.getUint32(i * 4) : locaView.getUint16(i * 2) * 2;
  const glyphData = (i: number) => glyf.subarray(offset(i), offset(i + 1));

  // Какие глифы нужны: .notdef, символы текста и их компоненты
  const parsed = fontkit.create(font as unknown as Buffer);
  const keep = new Set<number>([0]);
  for (const ch of new Set([...text, " ", " "])) {
    const id = parsed.glyphForCodePoint(ch.codePointAt(0)!).id;
    if (id > 0) keep.add(id);
  }
  const queue = [...keep];
  while (queue.length) {
    for (const c of components(glyphData(queue.pop()!)))
      if (c < numGlyphs && !keep.has(c)) {
        keep.add(c);
        queue.push(c);
      }
  }

  // Новые glyf и loca: номера глифов те же, у ненужных — пусто
  const parts: Uint8Array[] = [];
  const offsets: number[] = [0];
  let size = 0;
  for (let i = 0; i < numGlyphs; i++) {
    if (keep.has(i)) {
      const data = glyphData(i);
      const padded = new Uint8Array((data.length + 3) & ~3);
      padded.set(data);
      parts.push(padded);
      size += padded.length;
    }
    offsets.push(size);
  }
  const newGlyf = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    newGlyf.set(p, at);
    at += p.length;
  }
  const newLoca = new Uint8Array((numGlyphs + 1) * (longLoca ? 4 : 2));
  const newLocaView = new DataView(newLoca.buffer);
  offsets.forEach((o, i) =>
    longLoca
      ? newLocaView.setUint32(i * 4, o)
      : newLocaView.setUint16(i * 2, o / 2),
  );

  // Сборка: таблицы по алфавиту, выравнивание 4, контрольные суммы
  const newHead = head.slice();
  new DataView(newHead.buffer).setUint32(8, 0); // checkSumAdjustment
  const out = tables
    .filter((t) => !DROP.has(t.tag))
    .map((t) => ({
      tag: t.tag,
      data:
        t.tag === "glyf"
          ? newGlyf
          : t.tag === "loca"
            ? newLoca
            : t.tag === "head"
              ? newHead
              : t.data,
    }))
    .sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const dirSize = 12 + out.length * 16;
  const total = out.reduce((n, t) => n + ((t.data.length + 3) & ~3), dirSize);
  const file = new Uint8Array(total);
  const view = new DataView(file.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, out.length);
  const pow = 2 ** Math.floor(Math.log2(out.length));
  view.setUint16(6, pow * 16);
  view.setUint16(8, Math.log2(pow));
  view.setUint16(10, out.length * 16 - pow * 16);
  let pos = dirSize;
  let headPos = 0;
  out.forEach((t, i) => {
    const rec = 12 + i * 16;
    for (let k = 0; k < 4; k++) view.setUint8(rec + k, t.tag.charCodeAt(k));
    view.setUint32(rec + 4, checksum(t.data));
    view.setUint32(rec + 8, pos);
    view.setUint32(rec + 12, t.data.length);
    file.set(t.data, pos);
    if (t.tag === "head") headPos = pos;
    pos += (t.data.length + 3) & ~3;
  });
  view.setUint32(headPos + 8, (0xb1b0afba - checksum(file)) >>> 0);
  return file;
}
