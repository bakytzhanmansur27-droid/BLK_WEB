/**
 * Текст из файла материала — для demo-движка и предпросмотра источника в
 * «Создать с ИИ». Только в браузере.
 *
 * При подключении Gemini PDF/DOCX можно будет отдавать модели напрямую
 * (файл целиком — модель сама прочитает и сканы), и этот модуль останется
 * только для demo-движка и предпросмотра.
 */

import { MAX_SOURCE_CHARS } from "./test-generator";
import { docxText } from "./docx-text";

export class ExtractTextError extends Error {}

export const SCAN_PDF_ERROR =
  "Похоже, это скан без текста. Вставьте текст вручную";

/** Расширения, из которых умеем достать текст. */
export const EXTRACTABLE = [".pdf", ".docx", ".txt", ".md"] as const;

export function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

export function canExtractText(name: string) {
  return (EXTRACTABLE as readonly string[]).includes(extensionOf(name));
}

/** Пустые строки схлопываются, абзацы сохраняются (по ним режутся факты). */
function tidy(text: string) {
  return text
    .replace(/\r/g, "")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_SOURCE_CHARS);
}

async function docxXml(bytes: Uint8Array) {
  const text = await docxText(bytes).catch(() => null);
  if (text === null) throw new ExtractTextError("Файл .docx повреждён");
  return text;
}

async function pdfText(bytes: Uint8Array) {
  // ~1 МБ — грузится только здесь, по требованию
  // legacy — та же версия, но без самых новых API (Uint8Array.toHex и т.п.):
  // основная сборка pdfjs 6 не работает в Safari/iPad постарше
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!pdfjs.GlobalWorkerOptions.workerPort)
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(
      new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url),
      { type: "module" },
    );
  // XFA-формы не нужны для текста — меньше кода разбора чужого файла
  const task = pdfjs.getDocument({ data: bytes, enableXfa: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    void task.destroy();
    if (e instanceof Error && e.name === "PasswordException")
      throw new ExtractTextError(
        "PDF защищён паролем — вставьте текст вручную",
      );
    throw new ExtractTextError("Не удалось открыть PDF — файл повреждён?");
  }
  try {
    const pages: string[] = [];
    let length = 0;
    for (let n = 1; n <= doc.numPages && length < MAX_SOURCE_CHARS; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      const page = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("");
      pages.push(page);
      length += page.length;
    }
    return pages.join("\n\n");
  } finally {
    void task.destroy();
  }
}

/** Текст файла. Пустой результат PDF — скан без текстового слоя. */
export async function extractText(file: Blob, name: string): Promise<string> {
  const ext = extensionOf(name);
  if (ext === ".txt" || ext === ".md") return tidy(await file.text());
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === ".docx") {
    const text = tidy(await docxXml(bytes));
    if (!text) throw new ExtractTextError("В документе нет текста");
    return text;
  }
  if (ext === ".pdf") {
    const text = tidy(await pdfText(bytes));
    // Пара символов на страницу — колонтитулы скана, не текст
    if (text.replace(/\s/g, "").length < 40)
      throw new ExtractTextError(SCAN_PDF_ERROR);
    return text;
  }
  throw new ExtractTextError(
    "Из этого файла текст не достать — нужен PDF, DOCX или TXT",
  );
}
