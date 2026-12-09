import {
  almatyDate,
  BRAND,
  institution,
  passScore,
  formatDateTime,
} from "@/lib/data";
import { buildWorkbook, XLSX_MIME } from "@/lib/xlsx";
import { type ReportCell, type ReportTable } from "./reports-data";
import { tr, locale } from "@/lib/i18n";

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Часть имени файла: без символов, запрещённых в Windows, пробелы → «_». */
export const filePart = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 60);

/** «Ведомость_SE-2402_Философия_2026-10-09» — дата по времени вуза. */
export function reportFileName(report: ReportTable) {
  return [...report.fileParts, almatyDate(new Date().toISOString())]
    .map(filePart)
    .filter(Boolean)
    .join("_");
}

/**
 * Настоящий .xlsx: шапка (учреждение, название, группа, дисциплина, период,
 * дата выгрузки), закреплённая строка заголовков, итоги внизу, баллы ниже
 * проходного — красным.
 */
export function reportWorkbook(report: ReportTable) {
  const name = institution().name.trim();
  return buildWorkbook([
    {
      name: report.fileParts[0].replace(/_/g, " "),
      preamble: [
        ...(name ? [{ text: name }] : []),
        { text: report.title, title: true },
        ...report.meta.map((text) => ({ text })),
        {
          text: tr("common.teacher_report_export.data_vygruzki", {
            formatDateTime: formatDateTime(new Date().toISOString()),
          }),
        },
      ],
      header: report.head,
      rows: report.rows,
      footer: report.footer,
      danger: { columns: report.scoreColumns, below: passScore() },
      warn: report.warnCells,
    },
  ]);
}

/** Скачать отчет в .xlsx; возвращает имя файла. */
export function exportExcel(report: ReportTable) {
  const filename = `${reportFileName(report)}.xlsx`;
  const bytes = reportWorkbook(report);
  download(
    new Blob([bytes.buffer as ArrayBuffer], { type: XLSX_MIME }),
    filename,
  );
  return filename;
}

/** Данные людей и названия — только как текст (в том числе в атрибутах). */
export function escapeHtml(value: ReportCell) {
  return String(value ?? "—")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Печатная версия отчета в скрытом iframe → системный диалог печати,
 * где выбирается «Сохранить как PDF». Без сторонних библиотек и шрифтов.
 */
export function exportPdf(
  report: ReportTable,
  filename: string,
  teacherName: string,
) {
  const generated = formatDateTime(new Date().toISOString());
  const html = `<!doctype html><html lang="${locale()}"><head><meta charset="utf-8"><title>${escapeHtml(filename)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12px; }
  .brand { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  .brand i { display: inline-block; width: .2em; height: .2em; margin: 0 .25em 0 .07em; border-radius: 50%; background: ${BRAND.deep}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .brand i.dot { margin: 0 .06em; }
  h1 { font-size: 18px; margin: 18px 0 4px; }
  .sub { color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; }
  th { background: #f4eef0; font-weight: 600; }
  tbody tr:nth-child(even) td { background: #fafafa; }
  tfoot td { font-weight: 600; background: #f7f7f7; }
  .foot { margin-top: 24px; color: #666; display: flex; justify-content: space-between; }
</style></head><body>
<div class="brand">BLK<i></i>Blvck<i class="dot"></i>App</div>
<h1>${escapeHtml(report.title)}</h1>
<div class="sub">${escapeHtml(report.meta.join(" · "))}</div>
<table><thead><tr>${report.head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
<tbody>${report.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody>
<tfoot>${report.footer.map((r) => `<tr>${report.head.map((_, i) => `<td>${r[i] === null || r[i] === undefined ? "" : escapeHtml(r[i])}</td>`).join("")}</tr>`).join("")}</tfoot></table>
<div class="foot"><span>${tr("common.teacher_report_export.teacher_label", { value: escapeHtml(teacherName) })}</span><span>${tr("common.teacher_report_export.generated", { value: escapeHtml(generated) })}</span></div>
</body></html>`;
  printHtml(html);
}

/**
 * Документ в скрытом iframe → системный диалог печати («Сохранить как PDF»;
 * имя файла — <title>). Картинки (логотип) дожидаемся, но не дольше 3 с.
 */
export function printHtml(html: string) {
  const iframe = document.createElement("iframe");
  iframe.style.cssText =
    "position:fixed;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  win.onafterprint = () => iframe.remove();
  // Страховка, если onafterprint не сработает (часть браузеров)
  setTimeout(() => iframe.isConnected && iframe.remove(), 60_000);
  let printed = false;
  const print = () => {
    if (printed) return;
    printed = true;
    win.focus();
    win.print();
  };
  const loading = [...doc.images].filter((img) => !img.complete);
  if (!loading.length) return print();
  let left = loading.length;
  setTimeout(print, 3000);
  for (const img of loading)
    for (const event of ["load", "error"])
      img.addEventListener(event, () => --left === 0 && print(), {
        once: true,
      });
}
