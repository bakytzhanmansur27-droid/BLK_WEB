import { unescapeXml, unzip } from "@/lib/xlsx";

/** Маркер пропущенного объекта (картинка, формула, рисунок) — с `media`. */
export const DOCX_MEDIA = "";
/** Начало и конец таблицы — с `media`. */
export const DOCX_TABLE_START = "";
export const DOCX_TABLE_END = "";

/**
 * Текст .docx (word/document.xml), абзацы и мягкие переносы (`<w:br/>`) —
 * строками. Общий для браузера (extract-text.ts — «Создать с ИИ», импорт
 * банка вопросов) и сервера (вложения Blink). null — не ZIP или в архиве нет
 * word/document.xml, то есть это не документ Word.
 * maxXmlBytes — потолок распакованного XML: дальше распаковка не идёт
 * (ZipTooLargeError из lib/xlsx.ts) — чужой файл не раздует память сервера.
 * media — отметить картинки (DOCX_MEDIA) и границы таблиц
 * (DOCX_TABLE_START / END): импорт банка сообщает, где что-то пропущено.
 */
export async function docxText(
  bytes: Uint8Array,
  maxXmlBytes?: number,
  options: { media?: boolean } = {},
): Promise<string | null> {
  let get: ((max?: number) => Promise<Uint8Array>) | undefined;
  try {
    const files = await unzip(bytes);
    // Некоторые архиваторы Windows пишут «\» вместо «/»
    get = files.get("word/document.xml") ?? files.get("word\document.xml");
  } catch {
    return null;
  }
  if (!get) return null;
  let xml = new TextDecoder().decode(await get(maxXmlBytes));
  if (options.media)
    xml = xml
      .replace(/<w:tbl>/g, `<w:t>${DOCX_TABLE_START}</w:t>`)
      .replace(/<\/w:tbl>/g, `<w:t>${DOCX_TABLE_END}</w:t>`)
      // Картинка, старая картинка VML, OLE-объект — один маркер
      .replace(
        /<w:drawing\b[\s\S]*?<\/w:drawing>|<w:pict\b[\s\S]*?<\/w:pict>|<w:object\b[\s\S]*?<\/w:object>/g,
        `<w:t>${DOCX_MEDIA}</w:t>`,
      )
      // Формула Word — её текст, как набран
      .replace(/<m:t\b[^>]*>([\s\S]*?)<\/m:t>/g, "<w:t>$1</w:t>");
  return xml
    .split(/<\/w:p>/)
    .map((p) =>
      [...p.matchAll(/<w:(t|tab|br|cr)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)/g)]
        .map((m) =>
          m[1] === "t" ? unescapeXml(m[2] ?? "") : m[1] === "tab" ? " " : "\n",
        )
        .join(""),
    )
    .join("\n");
}
