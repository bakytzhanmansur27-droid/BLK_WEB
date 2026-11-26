import { unescapeXml, unzip } from "@/lib/xlsx";

/**
 * Текст .docx (word/document.xml), абзацы — строками. Общий для браузера
 * (extract-text.ts — «Создать с ИИ») и сервера (вложения Blink). null —
 * не ZIP или в архиве нет word/document.xml, то есть это не документ Word.
 * maxXmlBytes — потолок распакованного XML: дальше распаковка не идёт
 * (ZipTooLargeError из lib/xlsx.ts) — чужой файл не раздует память сервера.
 */
export async function docxText(
  bytes: Uint8Array,
  maxXmlBytes?: number,
): Promise<string | null> {
  let get: ((max?: number) => Promise<Uint8Array>) | undefined;
  try {
    const files = await unzip(bytes);
    // Некоторые архиваторы Windows пишут «\» вместо «/»
    get = files.get("word/document.xml") ?? files.get("word\\document.xml");
  } catch {
    return null;
  }
  if (!get) return null;
  const xml = new TextDecoder().decode(await get(maxXmlBytes));
  return xml
    .split(/<\/w:p>/)
    .map((p) =>
      [...p.matchAll(/<w:(t|tab|br)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)/g)]
        .map((m) => (m[1] === "t" ? unescapeXml(m[2] ?? "") : " "))
        .join(""),
    )
    .join("\n");
}
